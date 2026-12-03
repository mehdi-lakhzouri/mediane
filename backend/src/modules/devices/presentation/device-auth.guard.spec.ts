import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerException } from '@nestjs/throttler';
import type { AppConfig } from '../../../config';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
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

function setup(options: { production?: boolean; authFails?: boolean } = {}) {
  const authenticate = jest.fn(() =>
    options.authFails
      ? Promise.reject(new DeviceAuthenticationError())
      : Promise.resolve(DEVICE),
  );
  const metrics = new AppMetrics();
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
  );
  return { guard, authenticate, limiter, metrics };
}

function context(secure: boolean, ip = '203.0.113.9') {
  const headers: Record<string, string> = {};
  const req = {
    secure,
    ip,
    method: 'POST',
    originalUrl: '/api/v1/device/heartbeat',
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
});
