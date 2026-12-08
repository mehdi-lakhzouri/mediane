import { Body, Controller, Delete, HttpStatus, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ClientContext } from '../../../common/application/client-context';
import { ClientInfo } from '../../../common/http/decorators/client-context.decorator';
import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from '../../../common/http/swagger/api-envelope.decorators';
import { ApiMobileAuth } from '../../../common/http/swagger/api-security.decorators';
import type { AuthenticatedUser } from '../../auth/domain/authenticated-user';
import {
  CurrentUser,
  Roles,
} from '../../auth/presentation/decorators/auth.decorators';
import {
  RateLimit,
  RateLimitPolicies,
} from '../../security/presentation/rate-limit.policies';
import { Role } from '../../users/domain/role';
import { PushDispatcher } from '../application/push-dispatcher';
import { PushInstallationsService } from '../application/push-installations.service';
import {
  PushInstallationResponse,
  RegisterPushInstallationDto,
} from './dto/push-installation.dto';

/**
 * The phone registering itself for push notifications. Drivers only (the
 * mobile channel): the installation is bound to the calling session, so
 * signing out, a password change or a revoked session stops its pushes.
 * There is no endpoint to list or read addresses: they never leave the
 * server once received.
 */
@ApiTags('push')
@ApiMobileAuth()
@Roles(Role.DRIVER)
@ApiErrorResponses(
  HttpStatus.UNAUTHORIZED,
  HttpStatus.FORBIDDEN,
  HttpStatus.TOO_MANY_REQUESTS,
)
@Controller('push/installations')
export class PushInstallationsController {
  constructor(
    private readonly installations: PushInstallationsService,
    private readonly dispatcher: PushDispatcher,
  ) {}

  @Put('current')
  @RateLimit(RateLimitPolicies.PUSH_REGISTRATION)
  @ApiOperation({
    summary:
      'Register or refresh this session’s push address (idempotent; one address per session)',
  })
  @ApiEnvelopeResponse(PushInstallationResponse)
  @ApiErrorResponses(HttpStatus.BAD_REQUEST, HttpStatus.UNPROCESSABLE_ENTITY)
  async register(
    @Body() dto: RegisterPushInstallationDto,
    @CurrentUser() me: AuthenticatedUser,
    @ClientInfo() client: ClientContext,
  ): Promise<PushInstallationResponse> {
    const result = await this.installations.register(
      { userId: me.userId, sessionId: me.sessionId },
      {
        identifier: dto.identifier,
        kind: dto.identifierKind,
        platform: dto.platform,
        appVersion: dto.appVersion ?? null,
      },
      client,
    );
    return { ...result, pushEnabled: this.dispatcher.enabled };
  }

  @Delete('current')
  @RateLimit(RateLimitPolicies.PUSH_REGISTRATION)
  @ApiOperation({
    summary: 'Stop push notifications for this session (before signing out)',
  })
  @ApiEnvelopeResponse(null)
  async unregister(
    @CurrentUser() me: AuthenticatedUser,
    @ClientInfo() client: ClientContext,
  ): Promise<null> {
    await this.installations.unregister(
      { userId: me.userId, sessionId: me.sessionId },
      client,
    );
    return null;
  }
}
