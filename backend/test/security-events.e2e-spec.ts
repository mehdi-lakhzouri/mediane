import { SECURITY_LOG_DIR, SECURITY_LOG_FILE } from './utils/security-log-env';
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getStorageToken } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap/configure-app';
import type { SecurityEventRecord } from '../src/infrastructure/security-events/security-event';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { DevicesService } from '../src/modules/devices/application/devices.service';
import { MailSender } from '../src/modules/mail/application/mail-sender';
import { PasswordHasher } from '../src/modules/security/application/password-hasher';
import { deviceRequest, type TestUnit } from './utils/device-signing';

/**
 * The SIEM security log end to end: real HTTP requests, real transactions,
 * the real file. Checks which events are written, that nothing is written
 * before the commit or twice, and that no sensitive value reaches the file.
 */
const API = '/api/v1';
const PASSWORD = 'Siem-Driver-Passphrase-1';
const WRONG_PASSWORD = 'not-the-password';

const UUID = /^[0-9a-f-]{36}$/;

describe('Security events (e2e)', () => {
  let app: NestExpressApplication;
  let server: App;
  let prisma: PrismaService;
  const stamp = Date.now();
  const email = `siem-driver-${stamp}@cabinguard.test`;
  let driverId: string;
  let driverToken: string;
  let unit: TestUnit & { id: string };
  /** Values that must never appear in the security log. */
  const secrets: string[] = [email, PASSWORD];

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
      .overrideProvider(MailSender)
      .useValue({})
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
        email,
        passwordHash: await app.get(PasswordHasher).hash(PASSWORD),
        role: 'DRIVER',
        status: 'ACTIVE',
        firstName: 'Siemtest',
        lastName: 'Driver',
        emailVerifiedAt: new Date(),
        profileCompletedAt: new Date(),
      },
    });
    driverId = user.id;
    secrets.push('Siemtest');

    const registered = await app
      .get(DevicesService)
      .register(
        { serialNumber: `CG-SIEM-${stamp}`, label: 'SIEM bench' },
        { adminId: null },
      );
    unit = {
      id: registered.device.id,
      serialNumber: registered.device.serialNumber,
      secret: registered.secret,
    };
    secrets.push(unit.serialNumber, unit.secret, 'SIEM bench');
  });

  afterAll(async () => {
    await prisma.vehicleDevice.deleteMany({ where: { id: unit.id } });
    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          { targetId: { in: [driverId, unit.id] } },
          { actorUserId: driverId },
        ],
      },
    });
    await prisma.user.deleteMany({ where: { id: driverId } });
    await app.close();
    rmSync(SECURITY_LOG_DIR, { recursive: true, force: true });
  });

  const records = (): SecurityEventRecord[] =>
    existsSync(SECURITY_LOG_FILE)
      ? readFileSync(SECURITY_LOG_FILE, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line) as SecurityEventRecord)
      : [];
  const actions = () => records().map((r) => r.event.action);
  /** Runs `act` and returns the records it appended. */
  const appended = async (act: () => Promise<unknown>) => {
    const before = records().length;
    await act();
    return records().slice(before);
  };

  it('reopens the file on SIGHUP and keeps serving (SIGHUP is not a shutdown)', async () => {
    // logrotate without SIGHUP is covered by the unit tests; this is the
    // manual reopen the runbook documents (docker kill --signal=HUP).
    renameSync(SECURITY_LOG_FILE, `${SECURITY_LOG_FILE}.1`);
    (process.emit as (event: string) => boolean)('SIGHUP');
    await request(server).get(`${API}/health`).expect(200);
    await request(server)
      .post(`${API}/auth/mobile/login`)
      .send({ email, password: WRONG_PASSWORD });
    expect(existsSync(SECURITY_LOG_FILE)).toBe(true);
    expect(actions()).toHaveLength(1);
    secrets.push(WRONG_PASSWORD);
  });

  it('writes a failed sign-in once, without the e-mail or the password', async () => {
    const events = await appended(() =>
      request(server)
        .post(`${API}/auth/mobile/login`)
        .send({ email, password: WRONG_PASSWORD })
        .expect(401),
    );
    expect(events).toEqual([
      expect.objectContaining({
        schema: 'mediane.security/1',
        event: expect.objectContaining({
          action: 'security.login_failed',
          outcome: 'failure',
          reason: expect.stringMatching(/^[a-z_]+$/),
        }),
        request_id: expect.any(String),
        source: { ip: expect.any(String) },
      }),
    ]);
    secrets.push(WRONG_PASSWORD);
  });

  it('writes a successful sign-in with the opaque user id', async () => {
    let token = '';
    const events = await appended(async () => {
      const res = await request(server)
        .post(`${API}/auth/mobile/login`)
        .send({ email, password: PASSWORD })
        .expect(200);
      token = (
        res.body as { data: { accessToken: string; refreshToken: string } }
      ).data.accessToken;
      secrets.push(
        (res.body as { data: { refreshToken: string } }).data.refreshToken,
      );
    });
    driverToken = token;
    secrets.push(token);
    expect(events).toEqual([
      expect.objectContaining({
        event: expect.objectContaining({
          action: 'security.login_succeeded',
          outcome: 'success',
        }),
        actor: { type: 'USER', id: driverId },
        channel: 'mobile',
      }),
    ]);
  });

  it('writes a 403 with the route template and the actor', async () => {
    const events = await appended(() =>
      request(server)
        .get(`${API}/admin/users/${driverId}`)
        .set('Authorization', `Bearer ${driverToken}`)
        .expect(403),
    );
    expect(events).toEqual([
      expect.objectContaining({
        event: expect.objectContaining({ action: 'http.access_denied' }),
        actor: { type: 'USER', id: driverId },
        http: {
          method: 'GET',
          route: `${API}/admin/users/:userId`,
          status: 403,
        },
      }),
    ]);
  });

  it('writes nothing for an accepted device request, then flags its replay', async () => {
    const nonce = 'siem-nonce-0123456789abcdef';
    secrets.push(nonce);
    const timestamp = Math.floor(Date.now() / 1000);
    const accepted = await appended(() =>
      deviceRequest(
        server,
        unit,
        `${API}/device/heartbeat`,
        { firmwareVersion: '1.2.0' },
        { nonce, timestamp },
      ).expect(200),
    );
    expect(accepted.filter((r) => r.event.action.startsWith('iot.'))).toEqual(
      [],
    );

    const replay = await appended(() =>
      deviceRequest(
        server,
        unit,
        `${API}/device/heartbeat`,
        { firmwareVersion: '1.2.0' },
        { nonce, timestamp },
      ).expect(401),
    );
    expect(replay).toEqual([
      expect.objectContaining({
        event: expect.objectContaining({
          action: 'iot.replay_detected',
          severity: 'high',
          reason: 'nonce_replayed',
        }),
        device: { id: unit.id, credential: 'UNIT' },
        http: expect.objectContaining({ route: `${API}/device/heartbeat` }),
      }),
    ]);
  });

  it('flags a forged signature as auth_failed, once', async () => {
    const forged = await appended(() =>
      deviceRequest(
        server,
        unit,
        `${API}/device/heartbeat`,
        { firmwareVersion: '1.2.0' },
        { secret: Buffer.alloc(32, 7).toString('base64url') },
      ).expect(401),
    );
    expect(forged).toHaveLength(1);
    expect(forged[0].event).toMatchObject({
      action: 'iot.auth_failed',
      reason: 'invalid_signature',
    });
  });

  it('writes a medical data read with its row count, never the rows', async () => {
    const events = await appended(() =>
      request(server)
        .get(`${API}/safety/incidents?page=1&pageSize=5`)
        .set('Authorization', `Bearer ${driverToken}`)
        .expect(200),
    );
    expect(events).toEqual([
      expect.objectContaining({
        event: expect.objectContaining({
          action: 'privacy.medical_data_read',
          category: 'privacy',
          outcome: 'success',
        }),
        actor: { type: 'USER', id: driverId },
        data: { category: 'incident', scope: 'self', count: 0 },
        http: { method: 'GET', route: `${API}/safety/incidents` },
      }),
    ]);
  });

  it("writes an attempt on a record that is not the caller's, once", async () => {
    const foreignId = '0192a5c4-0000-7000-8000-00000000dead';
    const events = await appended(() =>
      request(server)
        .get(`${API}/safety/incidents/${foreignId}`)
        .set('Authorization', `Bearer ${driverToken}`)
        .expect(404),
    );
    expect(events).toEqual([
      expect.objectContaining({
        event: expect.objectContaining({
          action: 'privacy.medical_data_read',
          outcome: 'failure',
          severity: 'low',
          reason: expect.stringMatching(/not_found$/),
        }),
        target: { type: 'INCIDENT', id: foreignId },
        http: {
          method: 'GET',
          route: `${API}/safety/incidents/:incidentId`,
          status: 404,
        },
      }),
    ]);
  });

  it('takes the client address from the hop Caddy adds, not a spoofed one', async () => {
    const events = await appended(() =>
      request(server)
        .get(`${API}/admin/users`)
        .set('Authorization', `Bearer ${driverToken}`)
        // A client-supplied entry first, then the one the proxy appends.
        .set('X-Forwarded-For', '198.51.100.66, 203.0.113.50')
        .expect(403),
    );
    expect(events).toHaveLength(1);
    expect(events[0].source).toEqual({ ip: '203.0.113.50' });
    expect(JSON.stringify(events)).not.toContain('198.51.100.66');
  });

  it('never writes a sensitive value, and only whitelisted keys', () => {
    const raw = readFileSync(SECURITY_LOG_FILE, 'utf8');
    for (const secret of secrets) expect(raw).not.toContain(secret);
    expect(raw).not.toMatch(/@cabinguard\.test/);
    expect(raw).not.toMatch(/Bearer /);
    // No key that could carry a credential, a payload or a location.
    expect(raw).not.toMatch(
      /"(?:password|token|nonce|signature|secret|email|payload|lat|lng|latitude|longitude|location)\w*"\s*:/i,
    );

    const allowed = new Set([
      'schema',
      '@timestamp',
      'service',
      'event',
      'request_id',
      'source',
      'actor',
      'target',
      'device',
      'http',
      'channel',
      'data',
    ]);
    for (const record of records()) {
      for (const key of Object.keys(record)) expect(allowed).toContain(key);
      for (const id of [
        record.actor?.id,
        record.target?.id,
        record.device?.id,
      ]) {
        if (id) expect(id).toMatch(UUID);
      }
    }
    expect(actions()).toEqual(
      expect.arrayContaining([
        'security.login_failed',
        'security.login_succeeded',
        'http.access_denied',
        'iot.replay_detected',
        'iot.auth_failed',
      ]),
    );
  });
});
