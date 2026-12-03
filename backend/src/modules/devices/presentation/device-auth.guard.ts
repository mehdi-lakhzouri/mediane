import {
  applyDecorators,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiHeader } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../../auth/presentation/decorators/auth.decorators';
import { SkipCsrf } from '../../security/presentation/skip-csrf.decorator';
import { DeviceAuthenticator } from '../application/device-authenticator';
import { type AuthenticatedDevice, DeviceCredential } from '../domain/device';
import { DeviceAuthenticationError } from '../domain/device.errors';
import { DeviceHeaders } from '../domain/device-signature';

type DeviceRequest = Request & {
  rawBody?: Buffer;
  device?: AuthenticatedDevice;
};

const EMPTY_BODY = Buffer.alloc(0);
const DEVICE_CREDENTIAL = 'deviceCredential';

/**
 * Authenticates in-cabin units by request signature. Device routes carry no
 * user session and no cookies, so the user guards and CSRF do not apply.
 */
@Injectable()
export class DeviceAuthGuard implements CanActivate {
  constructor(
    private readonly authenticator: DeviceAuthenticator,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<DeviceRequest>();
    const credential =
      this.reflector.getAllAndOverride<DeviceCredential | undefined>(
        DEVICE_CREDENTIAL,
        [context.getHandler(), context.getClass()],
      ) ?? DeviceCredential.UNIT;
    req.device = await this.authenticator.authenticate({
      credential,
      method: req.method,
      path: req.originalUrl,
      header: (name) => req.get(name),
      rawBody: req.rawBody ?? EMPTY_BODY,
    });
    return true;
  }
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

/** The unit behind the verified request. */
export const CurrentDevice = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedDevice => {
    const device = ctx.switchToHttp().getRequest<DeviceRequest>().device;
    if (!device) throw new DeviceAuthenticationError();
    return device;
  },
);
