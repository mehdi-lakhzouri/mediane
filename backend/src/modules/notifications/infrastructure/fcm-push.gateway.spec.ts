import type { Messaging } from 'firebase-admin/messaging';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import { composeNotification } from '../domain/notification-catalog';
import type { PushTarget } from '../domain/push-gateway';
import { pushMessageFor } from '../domain/push-message';
import {
  classifyFcmError,
  errorCodeOf,
  FcmPushGateway,
  toFcmMessage,
} from './fcm-push.gateway';

const REFERENCE = '01890a5d-ac96-774b-bcce-b302099a8057';
const token = (n: number): PushTarget => ({
  installationId: `inst-${n}`,
  kind: 'REGISTRATION_TOKEN',
  identifier: `fake-registration-token-${n}-${'x'.repeat(40)}`,
});

describe('push payload privacy', () => {
  // Every message the catalog can produce, with names and ids that must not leak.
  const messages = [
    composeNotification({
      type: 'FAMILY_MEMBER_NEEDS_HELP',
      memberName: 'Karim Test',
    }),
    composeNotification({
      type: 'OWN_ALERT_ESCALATED',
      incidentId: 'incident-1234',
    }),
    composeNotification({
      type: 'FAMILY_CAR_PULLING_OVER',
      memberName: 'Karim Test',
    }),
    composeNotification({ type: 'NEW_SIGN_IN', deviceLabel: 'Pixel 8' }),
    composeNotification({
      type: 'ANNOUNCEMENT',
      title: 'Hello',
      body: 'Private text',
    }),
  ];

  it.each(messages)(
    'carries only the generic preview and opaque reference ($type)',
    (composed) => {
      const fcm = toFcmMessage(
        token(1),
        pushMessageFor({
          id: REFERENCE,
          category: composed.category,
          critical: composed.critical,
        }),
      );
      const text = JSON.stringify({ ...fcm, token: undefined });
      for (const forbidden of [
        'Karim',
        'incident-1234',
        'Pixel',
        'Private text',
        '/incidents',
        '/family',
      ]) {
        expect(text).not.toContain(forbidden);
      }
      expect(fcm.notification?.title).toBe('Mediane');
      expect(Object.keys(fcm.data ?? {}).sort()).toEqual([
        'reference',
        'type',
        'v',
      ]);
      expect(fcm.data).toMatchObject({
        v: '1',
        reference: REFERENCE,
        type: `${composed.category}_UPDATE`,
      });
    },
  );

  it('marks emergencies high priority on their own channel, de-duplicated by tag', () => {
    const fcm = toFcmMessage(
      token(1),
      pushMessageFor({ id: REFERENCE, category: 'SAFETY', critical: true }),
    );
    expect(fcm.android).toMatchObject({
      priority: 'high',
      ttl: 86_400_000,
      notification: {
        channelId: 'mediane_critical',
        tag: REFERENCE,
        visibility: 'private',
      },
    });
    const normal = toFcmMessage(
      token(1),
      pushMessageFor({ id: REFERENCE, category: 'FAMILY', critical: false }),
    );
    expect(normal.android).toMatchObject({
      priority: 'normal',
      notification: { channelId: 'mediane_general' },
    });
  });

  it('addresses installation ids through `fid` and tokens through `token`', () => {
    const message = pushMessageFor({
      id: REFERENCE,
      category: 'ACCOUNT',
      critical: false,
    });
    expect(
      toFcmMessage(
        { installationId: 'i', kind: 'INSTALLATION_ID', identifier: 'fid-1' },
        message,
      ),
    ).toMatchObject({ fid: 'fid-1' });
    expect(
      toFcmMessage(
        {
          installationId: 'i',
          kind: 'REGISTRATION_TOKEN',
          identifier: 'tok-1',
        },
        message,
      ),
    ).toMatchObject({ token: 'tok-1' });
  });
});

describe('FCM error classification', () => {
  it.each([
    ['messaging/registration-token-not-registered', 'invalid_identifier'],
    ['messaging/installation-id-not-registered', 'invalid_identifier'],
    ['messaging/invalid-registration-token', 'invalid_identifier'],
    ['messaging/mismatched-credential', 'invalid_identifier'],
    ['messaging/server-unavailable', 'transient'],
    ['messaging/internal-error', 'transient'],
    ['messaging/message-rate-exceeded', 'transient'],
    ['app/network-error', 'transient'],
    ['messaging/invalid-argument', 'failed'],
    ['app/invalid-credential', 'failed'],
    [null, 'failed'],
  ])('%s -> %s', (code, outcome) => {
    expect(classifyFcmError(code)).toBe(outcome);
  });

  it('keeps only well-formed provider codes', () => {
    expect(errorCodeOf({ code: 'messaging/internal-error' })).toBe(
      'messaging/internal-error',
    );
    expect(errorCodeOf({ code: 'token AAAA leaked in a message' })).toBe(
      'unknown',
    );
    expect(errorCodeOf(new Error('boom'))).toBe('unknown');
  });
});

describe('FcmPushGateway', () => {
  const message = pushMessageFor({
    id: REFERENCE,
    category: 'SAFETY',
    critical: false,
  });

  function gateway(sendEach: jest.Mock) {
    return new FcmPushGateway(
      { projectId: 'demo-project', credentialsConfigured: true },
      new AppMetrics(),
      { sendEach } as unknown as Messaging,
    );
  }

  it('maps each response to the target in order', async () => {
    const sendEach = jest.fn().mockResolvedValue({
      successCount: 1,
      failureCount: 2,
      responses: [
        { success: true, messageId: 'm1' },
        {
          success: false,
          error: { code: 'messaging/registration-token-not-registered' },
        },
        { success: false, error: { code: 'messaging/server-unavailable' } },
      ],
    });
    const result = await gateway(sendEach).send(
      [token(1), token(2), token(3)],
      message,
    );
    expect(result.outcomes).toEqual([
      'accepted',
      'invalid_identifier',
      'transient',
    ]);
    expect(sendEach).toHaveBeenCalledTimes(1);
  });

  it('never throws when the whole request fails (network, credentials)', async () => {
    const network = jest
      .fn()
      .mockRejectedValue(
        Object.assign(new Error('socket'), { code: 'app/network-error' }),
      );
    expect((await gateway(network).send([token(1)], message)).outcomes).toEqual(
      ['transient'],
    );

    const credentials = jest
      .fn()
      .mockRejectedValue(
        Object.assign(new Error('bad key'), { code: 'app/invalid-credential' }),
      );
    expect(
      (await gateway(credentials).send([token(1)], message)).outcomes,
    ).toEqual(['failed']);
  });

  it('splits more than 500 targets into several requests', async () => {
    const sendEach = jest.fn().mockImplementation((batch: unknown[]) =>
      Promise.resolve({
        successCount: batch.length,
        failureCount: 0,
        responses: batch.map(() => ({ success: true })),
      }),
    );
    const targets = Array.from({ length: 501 }, (_, i) => token(i));
    const result = await gateway(sendEach).send(targets, message);
    expect(sendEach).toHaveBeenCalledTimes(2);
    expect(result.outcomes).toHaveLength(501);
  });
});
