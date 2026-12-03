import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getStorageToken } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap/configure-app';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { DevicesService } from '../src/modules/devices/application/devices.service';
import {
  deriveCarKey,
  REPLY_SIGNATURE_HEADER,
  signCarReply,
} from '../src/modules/devices/domain/device-signature';
import { DeviceSecretCipher } from '../src/modules/devices/infrastructure/device-secret.cipher';
import { PasswordHasher } from '../src/modules/security/application/password-hasher';
import { deviceRequest, type TestUnit } from './utils/device-signing';

/**
 * The robot car through the backend, against PostgreSQL: which key each
 * route accepts (unit secret vs derived car key), the command round trip
 * from the dashboard to the car, its audit trail, the driver's view and the
 * database invariants of the hardening migration.
 */
const API = '/api/v1';
const PASSWORD = 'Vehicle-Driver-Passphrase-1';

interface Envelope<T> {
  data: T | null;
  error: { code: string } | null;
}
const dataOf = <T>(res: { body: unknown }) => (res.body as Envelope<T>).data!;

const report = (state: string, ack?: string) => ({
  state,
  speed: 0,
  steer: 90,
  front: 2000,
  right: 400,
  rear: 2000,
  link: true,
  faults: 0,
  firmware: '1.1.0',
  ...(ack ? { ack } : {}),
});

describe('Vehicle (e2e)', () => {
  let app: NestExpressApplication;
  let server: App;
  let prisma: PrismaService;
  const stamp = Date.now();
  let driver: { id: string; token: string };
  let deviceId: string;
  let unit: TestUnit;
  /** The unit's identity signed with the derived car key. */
  let car: TestUnit;
  /** Another driver, for the reassignment. */
  let other: { id: string; token: string };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getStorageToken())
      .useValue({
        increment: () =>
          Promise.resolve({
            totalHits: 1,
            timeToExpire: 60,
            isBlocked: false,
            timeToBlockExpire: 0,
          }),
      })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(app);
    await app.init();
    server = app.getHttpServer();
    prisma = app.get(PrismaService);

    const user = await prisma.user.create({
      data: {
        email: `vehicle-driver-${stamp}@cabinguard.test`,
        passwordHash: await app.get(PasswordHasher).hash(PASSWORD),
        role: 'DRIVER',
        status: 'ACTIVE',
        firstName: 'Rania',
        lastName: 'Driver',
        emailVerifiedAt: new Date(),
        profileCompletedAt: new Date(),
      },
    });
    const login = await request(server)
      .post(`${API}/auth/mobile/login`)
      .send({ email: user.email, password: PASSWORD })
      .expect(200);
    driver = {
      id: user.id,
      token: dataOf<{ accessToken: string }>(login).accessToken,
    };

    // Registered and paired directly: the admin flow is covered by safety e2e.
    const secret = randomBytes(32);
    const serialNumber = `CG-CAR-${stamp}`;
    deviceId = (
      await prisma.vehicleDevice.create({
        data: { serialNumber, label: 'Car e2e', secretEnc: '' },
        select: { id: true },
      })
    ).id;
    await prisma.vehicleDevice.update({
      where: { id: deviceId },
      data: {
        secretEnc: app.get(DeviceSecretCipher).encrypt(secret, deviceId),
        pairedUserId: driver.id,
        pairedAt: new Date(Date.now() - 60_000),
      },
    });
    unit = { serialNumber, secret: secret.toString('base64url') };
    car = { serialNumber, secret: deriveCarKey(secret).toString('base64url') };

    const second = await prisma.user.create({
      data: {
        email: `vehicle-driver-2-${stamp}@cabinguard.test`,
        passwordHash: await app.get(PasswordHasher).hash(PASSWORD),
        role: 'DRIVER',
        status: 'ACTIVE',
        firstName: 'Amira',
        lastName: 'Second',
        emailVerifiedAt: new Date(),
        profileCompletedAt: new Date(),
      },
    });
    const secondLogin = await request(server)
      .post(`${API}/auth/mobile/login`)
      .send({ email: second.email, password: PASSWORD })
      .expect(200);
    other = {
      id: second.id,
      token: dataOf<{ accessToken: string }>(secondLogin).accessToken,
    };
  });

  afterAll(async () => {
    await prisma.vehicleDevice.deleteMany({ where: { id: deviceId } });
    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          { targetId: deviceId },
          { targetId: driver.id },
          { targetId: other.id },
        ],
      },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [driver.id, other.id] } },
    });
    await app.close();
  });

  const mobile = (path: string, token = driver.token) =>
    request(server)
      .get(`${API}${path}`)
      .set('Authorization', `Bearer ${token}`);

  interface CarSetupView {
    paired: boolean;
    setup: string;
    unit: { serialNumber: string; label: string } | null;
    connectedAt: string | null;
  }
  const setupOf = async (token = driver.token) =>
    dataOf<CarSetupView>(await mobile('/mobile/car', token).expect(200));
  const typesOf = async (userId: string) =>
    (
      await prisma.userNotification.findMany({
        where: { userId },
        select: { type: true },
        orderBy: { createdAt: 'asc' },
      })
    ).map((n) => n.type);

  it("completes the driver's setup on the car's first signed status", async () => {
    expect(await setupOf()).toEqual(
      expect.objectContaining({
        paired: true,
        setup: 'NETWORK_PENDING',
        unit: { serialNumber: unit.serialNumber, label: 'Car e2e' },
        connectedAt: null,
      }),
    );
    const home = await mobile('/mobile/dashboard').expect(200);
    expect(
      dataOf<{ monitoring: { device: unknown } }>(home).monitoring.device,
    ).toMatchObject({
      paired: true,
      setup: 'NETWORK_PENDING',
      serialNumber: unit.serialNumber,
    });

    for (let i = 0; i < 2; i++) {
      await deviceRequest(
        server,
        car,
        `${API}/device/car/status`,
        report('IDLE'),
      ).expect(200);
    }

    const after = await setupOf();
    expect(after.setup).toBe('CONNECTED');
    expect(after.connectedAt).not.toBeNull();
    // Once, not on every report.
    const audit = await prisma.auditLog.findMany({
      where: { targetId: deviceId, action: 'DEVICE_CONNECTED' },
      select: { actorType: true, metadata: true },
    });
    expect(audit).toEqual([
      { actorType: 'DEVICE', metadata: { userId: driver.id } },
    ]);
    expect(await typesOf(driver.id)).toEqual(['CAR_CONNECTED']);
  });

  it('starts the setup over when the unit moves to another driver', async () => {
    const devices = app.get(DevicesService);
    const moved = await devices.pair(deviceId, other.id, { adminId: null });
    expect(moved).toMatchObject({
      pairedUserId: other.id,
      setup: 'NETWORK_PENDING',
      connectedAt: null,
    });
    expect(await typesOf(driver.id)).toEqual([
      'CAR_CONNECTED',
      'CABIN_UNIT_UNASSIGNED',
    ]);
    expect(await typesOf(other.id)).toEqual(['CABIN_UNIT_ASSIGNED']);
    expect(await setupOf()).toMatchObject({
      paired: false,
      setup: 'UNASSIGNED',
      unit: null,
    });
    expect(await setupOf(other.token)).toMatchObject({
      setup: 'NETWORK_PENDING',
      unit: { serialNumber: unit.serialNumber },
    });

    // Back to the first driver for the next tests: a new setup for them too.
    await devices.pair(deviceId, driver.id, { adminId: null });
    expect((await setupOf()).setup).toBe('NETWORK_PENDING');
  });

  it('accepts each key only on its own routes', async () => {
    // The unit's secret cannot impersonate the car...
    await deviceRequest(
      server,
      unit,
      `${API}/device/car/status`,
      report('IDLE'),
    ).expect(401);
    // ...and the car's key can neither queue commands, read the dashboard
    // view nor reach any other device route (medical events, heartbeat).
    await deviceRequest(server, car, `${API}/device/car/commands`, {
      kind: 'EMERGENCY',
    }).expect(401);
    await deviceRequest(server, car, `${API}/device/car`, undefined, {
      method: 'GET',
    }).expect(401);
    await deviceRequest(server, car, `${API}/device/heartbeat`).expect(401);

    const ok = await deviceRequest(
      server,
      car,
      `${API}/device/car/status`,
      report('IDLE'),
    ).expect(200);
    expect(dataOf<{ command: unknown }>(ok)).toEqual({ command: null });
  });

  it('carries an emergency from the dashboard to the car, audited', async () => {
    const queued = await deviceRequest(
      server,
      unit,
      `${API}/device/car/commands`,
      { kind: 'EMERGENCY', cause: 'Cardiac' },
    ).expect(200);
    const command = dataOf<{ id: string; kind: string }>(queued);

    const collected = await deviceRequest(
      server,
      car,
      `${API}/device/car/status`,
      report('IDLE'),
    ).expect(200);
    expect(dataOf<{ command: unknown }>(collected).command).toEqual({
      id: command.id,
      kind: 'EMERGENCY',
    });

    const confirmed = await deviceRequest(
      server,
      car,
      `${API}/device/car/status`,
      report('WARN', command.id),
    ).expect(200);
    expect(dataOf<{ command: unknown }>(confirmed).command).toBeNull();

    const audit = await prisma.auditLog.findMany({
      where: { targetId: deviceId, action: { startsWith: 'CAR_' } },
      orderBy: { createdAt: 'asc' },
      select: { action: true, actorType: true, metadata: true },
    });
    expect(audit.map((a) => a.action)).toEqual([
      'CAR_COMMAND_QUEUED',
      'CAR_COMMAND_DELIVERED',
      'CAR_PULL_OVER_REPORTED',
    ]);
    expect(audit[0]).toMatchObject({
      actorType: 'DEVICE',
      metadata: { commandId: command.id, kind: 'EMERGENCY', cause: 'Cardiac' },
    });

    const view = await mobile('/mobile/car').expect(200);
    expect(
      dataOf<{ paired: boolean; status: { state: string } }>(view),
    ).toMatchObject({ paired: true, status: { state: 'WARN' } });
  });

  it("hides the car's history from before the driver's pairing", async () => {
    await prisma.vehicleDevice.update({
      where: { id: deviceId },
      data: { pairedAt: new Date() },
    });
    const view = await mobile('/mobile/car').expect(200);
    expect(dataOf<{ timeline: unknown[] }>(view).timeline).toEqual([]);
  });

  it('signs every reply to the car with the key and nonce of its report', async () => {
    const carKey = Buffer.from(car.secret, 'base64url');
    const idle = randomBytes(16).toString('base64url');
    const quiet = await deviceRequest(
      server,
      car,
      `${API}/device/car/status`,
      report('IDLE'),
      { nonce: idle },
    ).expect(200);
    expect(quiet.headers[REPLY_SIGNATURE_HEADER]).toBe(
      signCarReply(carKey, idle, null),
    );

    const queued = await deviceRequest(
      server,
      unit,
      `${API}/device/car/commands`,
      { kind: 'RESET' },
    ).expect(200);
    const command = dataOf<{ id: string; kind: string }>(queued);
    const nonce = randomBytes(16).toString('base64url');
    const collected = await deviceRequest(
      server,
      car,
      `${API}/device/car/status`,
      report('IDLE'),
      { nonce },
    ).expect(200);
    const signature = collected.headers[REPLY_SIGNATURE_HEADER];
    expect(signature).toBe(
      signCarReply(carKey, nonce, { id: command.id, kind: 'RESET' }),
    );
    // Bound to this report: the same reply under another nonce is refused.
    expect(signature).not.toBe(
      signCarReply(carKey, idle, { id: command.id, kind: 'RESET' }),
    );

    await deviceRequest(
      server,
      car,
      `${API}/device/car/status`,
      report('IDLE', command.id),
    ).expect(200);
  });

  it('keeps at most one pending command per car in the database', async () => {
    const pending = {
      deviceId,
      kind: 'RESET' as const,
      expiresAt: new Date(Date.now() + 30_000),
    };
    await prisma.carCommand.create({ data: pending });
    await expect(prisma.carCommand.create({ data: pending })).rejects.toThrow();
    await expect(
      prisma.carCommand.create({
        data: { ...pending, status: 'DELIVERED' },
      }),
    ).rejects.toThrow();
  });
});
