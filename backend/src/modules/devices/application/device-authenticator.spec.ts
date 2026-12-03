import type { SafetyConfig } from '../../../config';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import {
  DeviceCredential,
  type DeviceCredentials,
  DeviceStatus,
} from '../domain/device';
import { DeviceAuthenticationError } from '../domain/device.errors';
import type { DeviceRepository } from '../domain/device.repository';
import {
  deriveCarKey,
  DeviceHeaders,
  signRequest,
} from '../domain/device-signature';
import { DeviceSecretCipher } from '../infrastructure/device-secret.cipher';
import {
  DeviceAuthenticator,
  type IncomingDeviceRequest,
} from './device-authenticator';

const config = {
  deviceEncryptionKey: Buffer.alloc(32, 3),
  signatureWindowSeconds: 300,
} as SafetyConfig;
const cipher = new DeviceSecretCipher(config);
const secret = Buffer.alloc(32, 5);
const now = new Date(1_790_000_000_000);
const PATH = '/api/v1/device/events';

function credentials(
  overrides: Partial<DeviceCredentials> = {},
): DeviceCredentials {
  const id = '0192a5c4-0000-7000-8000-0000000000aa';
  return {
    id,
    serialNumber: 'CG-UNIT-1',
    status: DeviceStatus.ACTIVE,
    pairedUserId: '0192a5c4-0000-7000-8000-0000000000bb',
    secretEnc: cipher.encrypt(secret, id),
    ...overrides,
  };
}

function signed(
  overrides: {
    body?: string;
    timestamp?: string;
    nonce?: string;
    key?: Buffer;
    serial?: string;
  } = {},
): IncomingDeviceRequest {
  const body = Buffer.from(overrides.body ?? '{"type":"STROKE"}');
  const timestamp = overrides.timestamp ?? String(now.getTime() / 1000);
  const nonce = overrides.nonce ?? 'nonce-abcdefghijkl';
  const headers: Record<string, string> = {
    [DeviceHeaders.SERIAL]: overrides.serial ?? 'CG-UNIT-1',
    [DeviceHeaders.TIMESTAMP]: timestamp,
    [DeviceHeaders.NONCE]: nonce,
    [DeviceHeaders.SIGNATURE]: signRequest(overrides.key ?? secret, {
      method: 'POST',
      path: PATH,
      timestamp,
      nonce,
      body,
    }),
  };
  return {
    method: 'POST',
    path: PATH,
    header: (name) => headers[name],
    rawBody: body,
  };
}

describe('DeviceAuthenticator', () => {
  let stored: DeviceCredentials | null;
  let seen: Set<string>;
  let authenticator: DeviceAuthenticator;
  let metrics: AppMetrics;

  async function failures(reason: string): Promise<number> {
    const metric = await metrics.deviceAuthFailures.get();
    return metric.values.find((v) => v.labels.reason === reason)?.value ?? 0;
  }

  beforeEach(() => {
    stored = credentials();
    seen = new Set();
    const repository = {
      findCredentials: (serial: string) =>
        Promise.resolve(stored?.serialNumber === serial ? stored : null),
      consumeNonce: (_id: string, nonce: string) => {
        if (seen.has(nonce)) return Promise.resolve(false);
        seen.add(nonce);
        return Promise.resolve(true);
      },
    } as unknown as DeviceRepository;
    metrics = new AppMetrics();
    authenticator = new DeviceAuthenticator(
      repository,
      cipher,
      config,
      metrics,
    );
  });

  it('identifies a correctly signed request', async () => {
    await expect(authenticator.authenticate(signed(), now)).resolves.toEqual({
      id: stored!.id,
      serialNumber: 'CG-UNIT-1',
      pairedUserId: stored!.pairedUserId,
    });
  });

  it('rejects a replayed nonce and counts it as a replay', async () => {
    await authenticator.authenticate(signed(), now);
    await expect(authenticator.authenticate(signed(), now)).rejects.toThrow(
      DeviceAuthenticationError,
    );
    expect(await failures('nonce_replayed')).toBe(1);
  });

  it('does not burn the nonce of a forged request', async () => {
    await expect(
      authenticator.authenticate(signed({ key: Buffer.alloc(32, 6) }), now),
    ).rejects.toThrow(DeviceAuthenticationError);
    await expect(
      authenticator.authenticate(signed(), now),
    ).resolves.toBeTruthy();
  });

  describe('car credential', () => {
    const carKey = deriveCarKey(secret);
    const asCar = (request: IncomingDeviceRequest): IncomingDeviceRequest => ({
      ...request,
      credential: DeviceCredential.CAR,
    });

    it('accepts the derived car key on a car route', async () => {
      await expect(
        authenticator.authenticate(asCar(signed({ key: carKey })), now),
      ).resolves.toMatchObject({ id: stored!.id });
    });

    it('refuses the car key on a unit route', async () => {
      await expect(
        authenticator.authenticate(signed({ key: carKey }), now),
      ).rejects.toThrow(DeviceAuthenticationError);
      expect(await failures('invalid_signature')).toBe(1);
    });

    it("refuses the unit's own secret on a car route", async () => {
      await expect(
        authenticator.authenticate(asCar(signed()), now),
      ).rejects.toThrow(DeviceAuthenticationError);
    });

    it('matches the derivation of the provisioning script', () => {
      // Same vector as AI module/dashboard_ai_models/tests/test_provision_car.py.
      expect(carKey.toString('base64url')).toBe(
        'YoJ-HEA4RhHwcp67cWm1l9kmPWlBaZBW7WZHDQoz2o4',
      );
    });

    it('is not the unit secret and changes when the secret rotates', () => {
      expect(carKey.equals(secret)).toBe(false);
      expect(carKey).toHaveLength(32);
      expect(deriveCarKey(Buffer.alloc(32, 9)).equals(carKey)).toBe(false);
    });
  });

  it.each([
    [
      'a stale timestamp',
      { timestamp: String(now.getTime() / 1000 - 301) },
      'stale_timestamp',
    ],
    ['a short nonce', { nonce: 'short' }, 'malformed'],
    ['an unknown serial', { serial: 'CG-UNKNOWN' }, 'unknown_device'],
    ['a wrong key', { key: Buffer.alloc(32, 6) }, 'invalid_signature'],
  ])('rejects %s and counts why', async (_case, overrides, reason) => {
    await expect(
      authenticator.authenticate(signed(overrides), now),
    ).rejects.toThrow(DeviceAuthenticationError);
    expect(await failures(reason)).toBe(1);
  });

  it('gives callers the same error whatever the reason', async () => {
    const errors = await Promise.all(
      [
        signed({ nonce: 'short' }),
        signed({ serial: 'CG-UNKNOWN' }),
        signed({ key: Buffer.alloc(32, 6) }),
      ].map((request) =>
        authenticator.authenticate(request, now).catch((e: unknown) => e),
      ),
    );
    for (const error of errors) {
      expect(error).toBeInstanceOf(DeviceAuthenticationError);
      expect((error as DeviceAuthenticationError).code).toBe(
        'DEVICE_AUTH_FAILED',
      );
    }
  });

  it('rejects a body changed after signing', async () => {
    const request = signed();
    await expect(
      authenticator.authenticate(
        { ...request, rawBody: Buffer.from('{"type":"DROWSINESS"}') },
        now,
      ),
    ).rejects.toThrow(DeviceAuthenticationError);
  });

  it('rejects a revoked unit even with a valid signature', async () => {
    stored = credentials({ status: DeviceStatus.REVOKED });
    await expect(authenticator.authenticate(signed(), now)).rejects.toThrow(
      DeviceAuthenticationError,
    );
  });
});
