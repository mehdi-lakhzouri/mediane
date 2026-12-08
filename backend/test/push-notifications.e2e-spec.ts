// Must stay first: the security log path is read when AppModule loads.
import { SECURITY_LOG_FILE } from './utils/security-log-env';
import { readFileSync } from 'node:fs';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getStorageToken } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { UnitOfWork } from '../src/common/application/unit-of-work';
import { configureApp } from '../src/bootstrap/configure-app';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { MailSender } from '../src/modules/mail/application/mail-sender';
import { NotificationRetentionJob } from '../src/modules/notifications/application/notification-retention.job';
import { NotificationsService } from '../src/modules/notifications/application/notifications.service';
import { PushDispatcher } from '../src/modules/notifications/application/push-dispatcher';
import {
  type PushMessage,
  PushGateway,
  type PushSendOutcome,
  type PushTarget,
} from '../src/modules/notifications/domain/push-gateway';
import { PasswordHasher } from '../src/modules/security/application/password-hasher';

/**
 * Push notifications end to end, through the real HTTP stack, guards,
 * transactions and database. Only Firebase is replaced: a recording gateway
 * stands in for FCM, so no message ever leaves the machine and every
 * address below is fake.
 */
const API = '/api/v1';
const PASSWORD = 'Push-Driver-Passphrase-1';
const ADMIN_PASSWORD = 'Push-Admin-Passphrase-2';

interface Envelope<T> {
  data: T | null;
  error: { code: string } | null;
}
const dataOf = <T>(res: { body: unknown }) => (res.body as Envelope<T>).data!;
const codeOf = (res: { body: unknown }) =>
  (res.body as Envelope<unknown>).error?.code;

/** A syntactically valid, fake FCM registration token. */
const fakeToken = (label: string) =>
  `fake-e2e-token:${label}-${'A1b2C3d4'.repeat(16)}`;

class RecordingPushGateway extends PushGateway {
  readonly enabled = true;
  sent: Array<{ identifiers: string[]; message: PushMessage }> = [];
  /** Outcome per identifier; absent = accepted. */
  answers = new Map<string, PushSendOutcome>();
  failAll: PushSendOutcome | null = null;

  send(targets: readonly PushTarget[], message: PushMessage) {
    this.sent.push({ identifiers: targets.map((t) => t.identifier), message });
    const outcomes = targets.map(
      (t) => this.failAll ?? this.answers.get(t.identifier) ?? 'accepted',
    );
    return Promise.resolve({
      outcomes,
      errorCodes: outcomes.map((o) =>
        o === 'accepted' ? null : 'messaging/registration-token-not-registered',
      ),
    });
  }

  reset() {
    this.sent = [];
    this.answers.clear();
    this.failAll = null;
  }

  /** Identifiers that received at least one message. */
  reached(): string[] {
    return [...new Set(this.sent.flatMap((s) => s.identifiers))].sort();
  }
}

describe('Push notifications (e2e)', () => {
  let app: NestExpressApplication;
  let server: App;
  let prisma: PrismaService;
  let notifications: NotificationsService;
  let dispatcher: PushDispatcher;
  const gateway = new RecordingPushGateway();
  const stamp = Date.now();
  const createdIds: string[] = [];
  const emails: Record<string, string> = {};
  const ids: Record<string, string> = {};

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
      .useValue({
        sendInvitation: () => Promise.resolve(),
        sendInvitationResend: () => Promise.resolve(),
        sendPasswordReset: () => Promise.resolve(),
        sendFamilyIncidentAlert: () => Promise.resolve(),
        sendFamilyAllClear: () => Promise.resolve(),
      })
      .overrideProvider(PushGateway)
      .useValue(gateway)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(app);
    await app.init();
    server = app.getHttpServer();
    prisma = app.get(PrismaService);
    notifications = app.get(NotificationsService);
    dispatcher = app.get(PushDispatcher);
    dispatcher.retryDelaysMs = [0, 0];

    const hash = await app.get(PasswordHasher).hash(PASSWORD);
    for (const name of ['amira', 'bilel', 'chokri']) {
      emails[name] = `push-${name}-${stamp}@cabinguard.test`;
      const user = await prisma.user.create({
        data: {
          email: emails[name],
          passwordHash: hash,
          role: 'DRIVER',
          status: 'ACTIVE',
          firstName: name[0].toUpperCase() + name.slice(1),
          lastName: 'Driver',
          emailVerifiedAt: new Date(),
          profileCompletedAt: new Date(),
        },
      });
      ids[name] = user.id;
      createdIds.push(user.id);
    }
    const admin = await prisma.user.create({
      data: {
        email: `push-admin-${stamp}@cabinguard.test`,
        passwordHash: await app.get(PasswordHasher).hash(ADMIN_PASSWORD),
        role: 'ADMIN',
        status: 'ACTIVE',
        firstName: 'Push',
        lastName: 'Admin',
        emailVerifiedAt: new Date(),
      },
    });
    ids.admin = admin.id;
    createdIds.push(admin.id);
  });

  beforeEach(() => gateway.reset());

  afterAll(async () => {
    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          { targetId: { in: createdIds } },
          { actorUserId: { in: createdIds } },
        ],
      },
    });
    // Sessions and installations go with their users (cascade).
    await prisma.user.deleteMany({ where: { id: { in: createdIds } } });
    await app.close();
  });

  // --- helpers ---------------------------------------------------------------

  async function login(
    name: string,
  ): Promise<{ access: string; refresh: string }> {
    const res = await request(server)
      .post(`${API}/auth/mobile/login`)
      .set('User-Agent', 'Mediane/1.3.0 (Android 15; Pixel 8)')
      .send({ email: emails[name], password: PASSWORD })
      .expect(200);
    const session = dataOf<{ accessToken: string; refreshToken: string }>(res);
    return { access: session.accessToken, refresh: session.refreshToken };
  }

  const as = (token: string, method: 'get' | 'put' | 'delete', path: string) =>
    request(server)
      [method](`${API}${path}`)
      .set('Authorization', `Bearer ${token}`);

  const register = (token: string, identifier: string) =>
    as(token, 'put', '/push/installations/current').send({
      identifier,
      identifierKind: 'REGISTRATION_TOKEN',
      platform: 'ANDROID',
      appVersion: '1.3.0+4',
    });

  /**
   * Waits for pushes already in flight (a sign-in tells the account's other
   * phones) and forgets them, so assertions see only what follows.
   */
  async function settle() {
    await dispatcher.whenIdle();
    gateway.sent = [];
  }

  async function notifyAndWait(userId: string) {
    await settle();
    await notifications.notify(userId, {
      type: 'FAMILY_MEMBER_NEEDS_HELP',
      memberName: 'Sensitive Name',
    });
    await dispatcher.whenIdle();
  }

  const installationsOf = (userId: string) =>
    prisma.pushInstallation.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });

  const auditActions = async (userId: string) =>
    (
      await prisma.auditLog.findMany({
        where: { actorUserId: userId, action: { startsWith: 'PUSH_' } },
        orderBy: { createdAt: 'asc' },
      })
    ).map((a) => a.action);

  const securityEvents = () =>
    readFileSync(SECURITY_LOG_FILE, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(
        (line) =>
          JSON.parse(line) as {
            event: { action: string };
            actor?: { id?: string };
          },
      );

  // --- registration ----------------------------------------------------------

  describe('registration', () => {
    it('refuses a caller without a valid session', async () => {
      await request(server)
        .put(`${API}/push/installations/current`)
        .set('Authorization', 'Bearer not-a-valid-access-token')
        .send({
          identifier: fakeToken('anon'),
          identifierKind: 'REGISTRATION_TOKEN',
          platform: 'ANDROID',
        })
        .expect(401);
    });

    it('validates the body', async () => {
      const { access } = await login('chokri');
      for (const body of [
        {
          identifier: 'short',
          identifierKind: 'REGISTRATION_TOKEN',
          platform: 'ANDROID',
        },
        {
          identifier: fakeToken('x'),
          identifierKind: 'SOMETHING',
          platform: 'ANDROID',
        },
        {
          identifier: fakeToken('x'),
          identifierKind: 'REGISTRATION_TOKEN',
          platform: 'IOS',
        },
        {
          identifier: `${fakeToken('x')} <script>`,
          identifierKind: 'REGISTRATION_TOKEN',
          platform: 'ANDROID',
        },
        {
          identifier: 'a'.repeat(600),
          identifierKind: 'REGISTRATION_TOKEN',
          platform: 'ANDROID',
        },
      ]) {
        await as(access, 'put', '/push/installations/current')
          .send(body)
          .expect(400);
      }
    });

    it('stores the address encrypted, bound to the session, and is idempotent', async () => {
      const { access } = await login('amira');
      const identifier = fakeToken('amira-phone');

      const first = dataOf<{
        installationId: string;
        outcome: string;
        pushEnabled: boolean;
      }>(await register(access, identifier).expect(200));
      expect(first).toMatchObject({ outcome: 'created', pushEnabled: true });
      const again = dataOf<{ installationId: string; outcome: string }>(
        await register(access, identifier).expect(200),
      );
      expect(again).toEqual({
        installationId: first.installationId,
        outcome: 'refreshed',
        pushEnabled: true,
      });

      const [row] = await installationsOf(ids.amira);
      expect(row.status).toBe('ACTIVE');
      expect(row.identifierCiphertext).not.toContain('amira-phone');
      expect(row.identifierHash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(row)).not.toContain(identifier);
      // One audit entry for the creation, none for the refresh.
      expect(await auditActions(ids.amira)).toEqual([
        'PUSH_INSTALLATION_REGISTERED',
      ]);
    });

    it('never returns the address in any response', async () => {
      const { access } = await login('amira');
      const res = await register(access, fakeToken('amira-echo')).expect(200);
      expect(JSON.stringify(res.body)).not.toContain('amira-echo');
    });
  });

  // --- delivery ---------------------------------------------------------------

  describe('delivery', () => {
    it('reaches every signed-in phone of the recipient, and nobody else', async () => {
      const phone = await login('bilel');
      const tablet = await login('bilel');
      const other = await login('chokri');
      await register(phone.access, fakeToken('bilel-phone')).expect(200);
      await register(tablet.access, fakeToken('bilel-tablet')).expect(200);
      await register(other.access, fakeToken('chokri-phone')).expect(200);

      await notifyAndWait(ids.bilel);

      expect(gateway.reached()).toEqual(
        [fakeToken('bilel-phone'), fakeToken('bilel-tablet')].sort(),
      );
    });

    it('sends only a generic message and an opaque reference the owner can open', async () => {
      const { access } = await login('chokri');
      await register(access, fakeToken('chokri-ref')).expect(200);

      await notifyAndWait(ids.chokri);

      const { message } = gateway.sent.find((s) =>
        s.identifiers.includes(fakeToken('chokri-ref')),
      )!;
      expect(message).toEqual({
        title: 'Mediane',
        body: 'You have a new safety alert.',
        data: { v: '1', type: 'SAFETY_UPDATE', reference: expect.any(String) },
        critical: true,
      });
      expect(JSON.stringify(message)).not.toContain('Sensitive Name');

      // The app opens the reference through the API, as the owner.
      const opened = dataOf<{ id: string; title: string; link: string }>(
        await as(
          access,
          'get',
          `/notifications/${message.data.reference}`,
        ).expect(200),
      );
      expect(opened).toMatchObject({
        id: message.data.reference,
        title: 'Sensitive Name may need help',
        link: '/family',
      });
    });

    it('answers 404 to another account opening the reference, and tells the SIEM', async () => {
      const owner = await login('chokri');
      await register(owner.access, fakeToken('chokri-foreign')).expect(200);
      await notifyAndWait(ids.chokri);
      const reference = gateway.sent.at(-1)!.message.data.reference;

      const intruder = await login('amira');
      const res = await as(
        intruder.access,
        'get',
        `/notifications/${reference}`,
      ).expect(404);
      expect(codeOf(res)).toBe('NOTIFICATION_NOT_FOUND');
      expect(
        securityEvents().some(
          (e) =>
            e.event.action === 'push.reference_denied' &&
            e.actor?.id === ids.amira,
        ),
      ).toBe(true);
    });

    it('also delivers notifications raised by an HTTP use case (announcement)', async () => {
      const { access } = await login('amira');
      await register(access, fakeToken('amira-announce')).expect(200);
      await settle();
      await notifications.announce(
        { title: 'Maintenance', body: 'Tonight' },
        {
          adminId: ids.admin,
          client: { requestId: 'e2e', ipAddress: null, userAgent: null },
        },
      );
      await dispatcher.whenIdle();
      const message = gateway.sent.find((s) =>
        s.identifiers.includes(fakeToken('amira-announce')),
      )!.message;
      expect(message.data.type).toBe('ACCOUNT_UPDATE');
      expect(JSON.stringify(message)).not.toContain('Tonight');
    });
  });

  // --- lifecycle --------------------------------------------------------------

  describe('lifecycle', () => {
    it('replaces the address of a session when FCM refreshes it', async () => {
      const { access } = await login('chokri');
      await register(access, fakeToken('chokri-old')).expect(200);
      await register(access, fakeToken('chokri-new')).expect(200);

      await notifyAndWait(ids.chokri);

      expect(gateway.reached()).toContain(fakeToken('chokri-new'));
      expect(gateway.reached()).not.toContain(fakeToken('chokri-old'));
      const old = (await installationsOf(ids.chokri)).find(
        (r) => r.revokedReason === 'REPLACED',
      );
      expect(old?.status).toBe('REVOKED');
    });

    it('stops pushes at sign-out (DELETE) and is idempotent', async () => {
      const { access } = await login('bilel');
      await register(access, fakeToken('bilel-signout')).expect(200);
      await as(access, 'delete', '/push/installations/current').expect(200);
      await as(access, 'delete', '/push/installations/current').expect(200);

      await notifyAndWait(ids.bilel);
      expect(gateway.reached()).not.toContain(fakeToken('bilel-signout'));
    });

    it('stops pushes when the session is revoked, even without DELETE', async () => {
      const { access, refresh } = await login('bilel');
      await register(access, fakeToken('bilel-logout')).expect(200);
      await request(server)
        .post(`${API}/auth/mobile/logout`)
        .send({ refreshToken: refresh })
        .expect(200);

      await notifyAndWait(ids.bilel);
      expect(gateway.reached()).not.toContain(fakeToken('bilel-logout'));

      // Housekeeping then withdraws it for good.
      await app.get(NotificationRetentionJob).purgePushInstallations();
      const rows = await installationsOf(ids.bilel);
      const row = rows.find(
        (r) => r.status === 'REVOKED' && r.revokedReason === 'SESSION_ENDED',
      );
      expect(row).toBeDefined();
    });

    it('moves a shared phone to the account that signed in last', async () => {
      const shared = fakeToken('shared-phone');
      const first = await login('amira');
      await register(first.access, shared).expect(200);

      // Account switch without a clean sign-out: same FCM address, new account.
      const second = await login('chokri');
      const res = dataOf<{ outcome: string }>(
        await register(second.access, shared).expect(200),
      );
      expect(res.outcome).toBe('reassigned');

      await notifyAndWait(ids.amira);
      expect(gateway.reached()).not.toContain(shared);
      gateway.reset();
      await notifyAndWait(ids.chokri);
      expect(gateway.reached()).toContain(shared);

      expect(await auditActions(ids.chokri)).toContain(
        'PUSH_INSTALLATION_REASSIGNED',
      );
    });

    it('marks addresses FCM rejects as invalid and stops using them', async () => {
      const { access } = await login('amira');
      const dead = fakeToken('amira-uninstalled');
      await register(access, dead).expect(200);
      gateway.answers.set(dead, 'invalid_identifier');

      await notifyAndWait(ids.amira);
      expect(gateway.reached()).toContain(dead);
      const row = (await installationsOf(ids.amira)).find(
        (r) => r.status === 'INVALID',
      );
      expect(row?.revokedReason).toBe('PROVIDER_REJECTED');

      gateway.reset();
      await notifyAndWait(ids.amira);
      expect(gateway.reached()).not.toContain(dead);
    });

    it('stops pushes for a suspended account', async () => {
      const { access } = await login('chokri');
      await register(access, fakeToken('chokri-suspended')).expect(200);
      await prisma.user.update({
        where: { id: ids.chokri },
        data: { suspendedAt: new Date() },
      });
      try {
        await notifyAndWait(ids.chokri);
        expect(gateway.reached()).not.toContain(fakeToken('chokri-suspended'));
      } finally {
        await prisma.user.update({
          where: { id: ids.chokri },
          data: { suspendedAt: null },
        });
      }
    });

    it('refuses an account cycling through addresses, and reports it', async () => {
      const { access } = await login('bilel');
      // Count what bilel already registered today, then go past the bound.
      for (let i = 0; i < 12; i++) {
        const res = await register(access, fakeToken(`bilel-cycle-${i}`));
        if (res.status === 422) {
          expect(codeOf(res)).toBe('PUSH_REGISTRATION_LIMIT');
          expect(
            securityEvents().some(
              (e) =>
                e.event.action === 'push.registration_limited' &&
                e.actor?.id === ids.bilel,
            ),
          ).toBe(true);
          // An address it already holds can still be confirmed.
          await register(access, fakeToken(`bilel-cycle-${i - 1}`)).expect(200);
          return;
        }
        expect(res.status).toBe(200);
      }
      throw new Error('The registration limit was never reached');
    });
  });

  // --- resilience -------------------------------------------------------------

  describe('resilience', () => {
    it('keeps the notification when FCM fails, and the caller never sees the failure', async () => {
      const { access } = await login('amira');
      await register(access, fakeToken('amira-outage')).expect(200);
      gateway.failAll = 'transient';
      const before = await prisma.userNotification.count({
        where: { userId: ids.amira },
      });

      await notifyAndWait(ids.amira);

      expect(
        await prisma.userNotification.count({ where: { userId: ids.amira } }),
      ).toBe(before + 1);
      // First try plus two retries, then given up.
      expect(
        gateway.sent.filter((s) =>
          s.identifiers.includes(fakeToken('amira-outage')),
        ),
      ).toHaveLength(3);
      // Still active: an outage is not the phone's fault.
      const row = (await installationsOf(ids.amira)).find(
        (r) => r.status === 'ACTIVE',
      );
      expect(row).toBeDefined();
    });

    it('sends nothing when the change that raised the notification rolls back', async () => {
      const { access } = await login('amira');
      await register(access, fakeToken('amira-rollback')).expect(200);
      await settle();
      const uow = app.get(UnitOfWork);
      await expect(
        uow.run(async () => {
          await notifications.notify(ids.amira, { type: 'PASSWORD_CHANGED' });
          throw new Error('business change failed');
        }),
      ).rejects.toThrow('business change failed');
      await dispatcher.whenIdle();
      expect(gateway.sent).toHaveLength(0);
    });
  });
});
