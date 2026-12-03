import {
  applyDecorators,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiHeader } from '@nestjs/swagger';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { appConfig, type AppConfig } from '../../../config';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import { Public } from '../../auth/presentation/decorators/auth.decorators';
import { SkipCsrf } from '../../security/presentation/skip-csrf.decorator';
import { DeviceAuthenticator } from '../application/device-authenticator';
import { DeviceRateLimiter } from '../application/device-rate-limiter';
import { type AuthenticatedDevice, DeviceCredential } from '../domain/device';
import {
  DeviceAuthenticationError,
  DeviceTransportError,
} from '../domain/device.errors';
import { DeviceHeaders } from '../domain/device-signature';

type DeviceRequest = Request & {
  rawBody?: Buffer;
  device?: AuthenticatedDevice;
};

const EMPTY_BODY = Buffer.alloc(0);
const DEVICE_CREDENTIAL = 'deviceCredential';

/**
 * Key and nonce of each verified request, to sign its reply. Kept off the
 * request object so nothing can serialize or log the key by accident.
 */
const verifiedRequests = new WeakMap<Request, { key: Buffer; nonce: string }>();

/**
 * Authenticates in-cabin units by request signature. Device routes carry no
 * user session and no cookies, so the user guards and CSRF do not apply.
 *
 * Before the signature: production only accepts requests that came over
 * HTTPS (behind Caddy, `trust proxy` reads X-Forwarded-Proto), and an
 * address that keeps failing signatures is shut out for a while. After it:
 * each device has its own quota, whatever address it shares.
 */
@Injectable()
export class DeviceAuthGuard implements CanActivate {
  constructor(
    private readonly authenticator: DeviceAuthenticator,
    private readonly limiter: DeviceRateLimiter,
    private readonly reflector: Reflector,
    private readonly metrics: AppMetrics,
    @Inject(appConfig.KEY) private readonly app: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<DeviceRequest>();
    const res = http.getResponse<Response>();
    if (this.app.isProduction && !req.secure) {
      this.metrics.deviceAuthFailures.inc({ reason: 'insecure_transport' });
      throw new DeviceTransportError();
    }

    const ip = req.ip ?? 'unknown';
    tooMany(res, this.limiter.lockedOutFor(ip));

    const credential =
      this.reflector.getAllAndOverride<DeviceCredential | undefined>(
        DEVICE_CREDENTIAL,
        [context.getHandler(), context.getClass()],
      ) ?? DeviceCredential.UNIT;
    try {
      const verified = await this.authenticator.verify({
        credential,
        method: req.method,
        path: req.originalUrl,
        header: (name) => req.get(name),
        rawBody: req.rawBody ?? EMPTY_BODY,
      });
      req.device = verified.device;
      verifiedRequests.set(req, { key: verified.key, nonce: verified.nonce });
    } catch (error) {
      if (error instanceof DeviceAuthenticationError) {
        this.limiter.recordFailure(ip);
      }
      throw error;
    }
    tooMany(res, this.limiter.consume(req.device.id, credential));
    return true;
  }
}

/** 429 with Retry-After, which the units and cars honour. */
function tooMany(res: Response, retryAfterSeconds: number): void {
  if (!retryAfterSeconds) return;
  res.setHeader('Retry-After', String(retryAfterSeconds));
  throw new ThrottlerException();
}

/**
 * Marks a controller or route as called by signed in-cabin units only.
 * `credential` picks the key it accepts: the unit's secret (default) or the
 * robot car's derived key, never both.
 */
export const DeviceAuth = (
  credential: DeviceCredential = DeviceCredential.UNIT,
): MethodDecorator & ClassDecorator =>
  applyDecorators(
    SetMetadata(DEVICE_CREDENTIAL, credential),
    Public(),
    SkipCsrf(),
    UseGuards(DeviceAuthGuard),
    ...Object.values(DeviceHeaders).map((name) =>
      ApiHeader({ name, required: true }),
    ),
  );

/**
 * Signs the reply to a verified request with its own key and nonce (see
 * `signCarReply`). Throws when the request was not verified.
 */
export function replySignature(
  req: Request,
  sign: (key: Buffer, nonce: string) => string,
): string {
  const verified = verifiedRequests.get(req);
  if (!verified) throw new DeviceAuthenticationError();
  return sign(verified.key, verified.nonce);
}

/** The unit behind the verified request. */
export const CurrentDevice = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedDevice => {
    const device = ctx.switchToHttp().getRequest<DeviceRequest>().device;
    if (!device) throw new DeviceAuthenticationError();
    return device;
  },
);
