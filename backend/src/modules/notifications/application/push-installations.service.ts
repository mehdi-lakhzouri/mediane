import { Injectable } from '@nestjs/common';
import type { ClientContext } from '../../../common/application/client-context';
import { UnitOfWork } from '../../../common/application/unit-of-work';
import { REQUEST_SECURITY_EVENTS } from '../../../infrastructure/security-events/security-event';
import { SecurityLogger } from '../../../infrastructure/security-events/security-logger';
import { AuditService } from '../../audit/application/audit.service';
import type { PushIdentifierKind } from '../domain/push-gateway';
import {
  PushInstallationPolicy,
  type PushPlatform,
  type PushRegistrationOutcome,
  PushRevocationReason,
} from '../domain/push-installation';
import { PushInstallationRepository } from '../domain/push-installation.repository';
import { PushRegistrationLimitError } from '../domain/notification.errors';
import { PushIdentifierCipher } from '../infrastructure/push-identifier.cipher';

/** The signed-in mobile session asking. */
export interface PushPrincipal {
  userId: string;
  sessionId: string;
}

export interface RegisterPushInput {
  identifier: string;
  kind: PushIdentifierKind;
  platform: PushPlatform;
  appVersion: string | null;
}

/**
 * Registration lifecycle of the phones that receive push notifications.
 * Ownership comes only from the authenticated session: the installation is
 * bound to the caller's user and session id, never to ids in the request.
 */
@Injectable()
export class PushInstallationsService {
  constructor(
    private readonly installations: PushInstallationRepository,
    private readonly cipher: PushIdentifierCipher,
    private readonly unitOfWork: UnitOfWork,
    private readonly audit: AuditService,
    private readonly securityLogger: SecurityLogger,
  ) {}

  async register(
    principal: PushPrincipal,
    input: RegisterPushInput,
    client: ClientContext,
  ): Promise<{ installationId: string; outcome: PushRegistrationOutcome }> {
    const now = new Date();
    const hash = this.cipher.hash(input.identifier);
    const registration = {
      ...principal,
      kind: input.kind,
      platform: input.platform,
      appVersion: input.appVersion,
      identifierHash: hash,
      identifierCiphertext: this.cipher.encrypt(input.identifier, hash),
    };

    return this.unitOfWork.run(async () => {
      const recent = await this.installations.countCreatedSince(
        principal.userId,
        new Date(now.getTime() - 86_400_000),
      );
      if (recent >= PushInstallationPolicy.MAX_NEW_IDENTIFIERS_PER_DAY) {
        // Refreshing an address this account already holds stays allowed;
        // anything else is undone by the rollback the error below causes.
        const result = await this.installations.register(registration, now);
        if (result.outcome === 'refreshed') {
          return {
            installationId: result.installationId,
            outcome: result.outcome,
          };
        }
        this.reportLimit(principal, client);
        throw new PushRegistrationLimitError();
      }

      const result = await this.installations.register(registration, now);
      if (result.outcome !== 'refreshed') {
        await this.audit.record({
          action: 'PUSH_INSTALLATION_REGISTERED',
          actor: { type: 'USER', userId: principal.userId },
          target: { type: 'SESSION', id: principal.sessionId },
          client,
          metadata: {
            channel: 'mobile',
            outcome: result.outcome,
            kind: input.kind,
            platform: input.platform,
            replaced: result.replaced,
          },
        });
      }
      if (result.outcome === 'reassigned') {
        // A phone moving between accounts is normal on a shared phone and
        // suspicious in volume: the SIEM decides.
        await this.audit.record({
          action: 'PUSH_INSTALLATION_REASSIGNED',
          actor: { type: 'USER', userId: principal.userId },
          target: { type: 'USER', id: result.previousUserId! },
          client,
          metadata: { channel: 'mobile', reason: 'account_switch' },
        });
      }
      return { installationId: result.installationId, outcome: result.outcome };
    });
  }

  /** Sign-out: this session stops receiving pushes at once. Idempotent. */
  async unregister(
    principal: PushPrincipal,
    client: ClientContext,
  ): Promise<number> {
    return this.unitOfWork.run(async () => {
      const revoked = await this.installations.revokeSession(
        principal.userId,
        principal.sessionId,
        PushRevocationReason.SIGNED_OUT,
        new Date(),
      );
      if (revoked > 0) {
        await this.audit.record({
          action: 'PUSH_INSTALLATION_REVOKED',
          actor: { type: 'USER', userId: principal.userId },
          target: { type: 'SESSION', id: principal.sessionId },
          client,
          metadata: { channel: 'mobile', reason: 'signed_out', revoked },
        });
      }
      return revoked;
    });
  }

  private reportLimit(principal: PushPrincipal, client: ClientContext): void {
    const { category, severity } =
      REQUEST_SECURITY_EVENTS['push.registration_limited'];
    this.securityLogger.emit({
      action: 'push.registration_limited',
      category,
      severity,
      outcome: 'failure',
      reason: 'too_many_identifiers',
      requestId: client.requestId,
      sourceIp: client.ipAddress,
      actor: { type: 'USER', id: principal.userId },
      target: { type: 'SESSION', id: principal.sessionId },
      channel: 'mobile',
    });
  }
}
