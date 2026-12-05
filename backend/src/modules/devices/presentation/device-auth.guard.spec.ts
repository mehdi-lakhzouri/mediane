import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerException } from '@nestjs/throttler';
import type { AppConfig } from '../../../config';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import { isSecurityEventReported } from '../../../infrastructure/security-events/request-security-event';
import { SecurityLogger } from '../../../infrastructure/security-events/security-logger';
import { MemorySecurityEventSink } from '../../../infrastructure/security-events/testing';
import type { DeviceAuthenticator } from '../application/device-authenticator';
import { DeviceRateLimiter } from '../application/device-rate-limiter';
import type { AuthenticatedDevice } from '../domain/device';
import {
  DeviceAuthenticationError,
  DeviceTransportError,
} from '../domain/device.errors';
import { DeviceAuthGuard } from './device-auth.guard';

const DEVICE: AuthenticatedDevice = {
  id: '0192a5c4-0000-7000-8000-0000000000aa',
  serialNumber: 'CG-UNIT-1',
  pairedUserId: null,
};

function setup(
  options: {
    production?: boolean;
    authFails?: boolean;
    failure?: DeviceAuthenticationError;
  } = {},
) {
  const authenticate = jest.fn(() =>
    options.failure || options.authFails
      ? Promise.reject(options.failure ?? new DeviceAuthenticationError())
      : Promise.resolve(DEVICE),
  );
  const metrics = new AppMetrics();
  const sink = new MemorySecurityEventSink();
  const limiter = new DeviceRateLimiter();
  const guard = new DeviceAuthGuard(
    {
      verify: async (...args: unknown[]) => ({
        device: await authenticate(...(args as [])),
        key: Buffer.alloc(32),
        nonce: 'n',
      }),
    } as unknown as DeviceAuthenticator,
    limiter,
    new Reflector(),
    metrics,
    { isProduction: options.production ?? true } as AppConfig,
    new SecurityLogger(sink, metrics),
  );
  return { guard, authenticate, limiter, metrics, sink };
}

function context(secure: boolean, ip = '203.0.113.9') {
  const headers: Record<string, string> = {};
  const req = {
    secure,
    ip,
    method: 'POST',
    originalUrl: '/api/v1/device/heartbeat?serial=CG-UNIT-1',
    baseUrl: '',
    route: { path: '/api/v1/device/heartbeat' },
    id: 'req-guard-0001',
    headers: {},
    get: () => undefined,
  };
  const res = { setHeader: (k: string, v: string) => (headers[k] = v) };
  const ctx = {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    getHandler: () => () => undefined,
    getClass: () => class {},
  } as unknown as ExecutionContext;
  return { ctx, headers, req };
}

describe('DeviceAuthGuard', () => {
  it('refuses plain HTTP in production before reading the signature', async () => {
    const { guard, authenticate } = setup();
    await expect(guard.canActivate(context(false).ctx)).rejects.toBeInstanceOf(
      DeviceTransportError,
    );
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('accepts HTTPS in production and plain HTTP in development', async () => {
    await expect(setup().guard.canActivate(context(true).ctx)).resolves.toBe(
      true,
    );
    await expect(
      setup({ production: false }).guard.canActivate(context(false).ctx),
    ).resolves.toBe(true);
  });

  it('shuts out an address that keeps failing, without checking more signatures', async () => {
    const { guard, authenticate } = setup({ authFails: true });
    for (let i = 0; i < 21; i++) {
      await expect(guard.canActivate(context(true).ctx)).rejects.toBeInstanceOf(
        DeviceAuthenticationError,
      );
    }
    const { ctx, headers } = context(true);
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(
      ThrottlerException,
    );
    expect(headers['Retry-After']).toBe('900');
    expect(authenticate).toHaveBeenCalledTimes(21);
  });

  it('applies the per-device quota after authentication', async () => {
    const { guard } = setup();
    for (let i = 0; i < 240; i++) {
      await guard.canActivate(context(true, `10.0.0.${i % 200}`).ctx);
    }
    const { ctx, headers } = context(true, '10.0.0.250');
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(
      ThrottlerException,
    );
    expect(Number(headers['Retry-After'])).toBeGreaterThan(0);
  });

  describe('security events', () => {
    it('reports plain HTTP once, with the route template only', async () => {
      const { guard, sink } = setup();
      const { ctx, req } = context(false);
      await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(
        DeviceTransportError,
      );
      expect(sink.records).toEqual([
        expect.objectContaining({
          event: expect.objectContaining({
            action: 'iot.insecure_transport',
            outcome: 'failure',
          }),
          request_id: 'req-guard-0001',
          source: { ip: '203.0.113.9' },
          actor: { type: 'ANONYMOUS' },
          http: {
            method: 'POST',
            route: '/api/v1/device/heartbeat',
            status: 403,
          },
        }),
      ]);
      expect(sink.lines[0]).not.toContain('serial=');
      expect(isSecurityEventReported(req as never)).toBe(true);
    });

    it('reports a replayed nonce as replay_detected, with the unit id', async () => {
      const { guard, sink } = setup({
        failure: new DeviceAuthenticationError('nonce_replayed', DEVICE.id),
      });
      await expect(guard.canActivate(context(true).ctx)).rejects.toBeInstanceOf(
        DeviceAuthenticationError,
      );
      expect(sink.records[0]).toMatchObject({
        event: {
          action: 'iot.replay_detected',
          severity: 'high',
          reason: 'nonce_replayed',
        },
        device: { id: DEVICE.id, credential: 'UNIT' },
        http: { status: 401 },
      });
    });

    it('reports a bad signature as auth_failed with its internal reason', async () => {
      const { guard, sink } = setup({
        failure: new DeviceAuthenticationError('invalid_signature', DEVICE.id),
      });
      await expect(guard.canActivate(context(true).ctx)).rejects.toThrow();
      expect(sink.records[0].event).toMatchObject({
        action: 'iot.auth_failed',
        reason: 'invalid_signature',
      });
    });

    it('reports the lock-out and the per-device quota', async () => {
      const failing = setup({ authFails: true });
      for (let i = 0; i < 21; i++) {
        await failing.guard.canActivate(context(true).ctx).catch(() => null);
      }
      await failing.guard.canActivate(context(true).ctx).catch(() => null);
      expect(failing.sink.records.at(-1)?.event.action).toBe(
        'iot.address_locked_out',
      );

      const busy = setup();
      for (let i = 0; i < 241; i++) {
        await busy.guard
          .canActivate(context(true, `10.0.0.${i % 200}`).ctx)
          .catch(() => null);
      }
      expect(busy.sink.records).toHaveLength(1);
      expect(busy.sink.records[0]).toMatchObject({
        event: { action: 'iot.quota_exceeded' },
        device: { id: DEVICE.id },
        http: { status: 429 },
      });
    });

    it('writes nothing for an accepted request', async () => {
      const { guard, sink } = setup();
      await guard.canActivate(context(true).ctx);
      expect(sink.lines).toHaveLength(0);
    });
  });
});
