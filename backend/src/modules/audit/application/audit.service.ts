import { Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../../common/application/unit-of-work';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import { SecurityLogger } from '../../../infrastructure/security-events/security-logger';
import { AuditAction } from '../domain/audit-action';
import type { AuditEntry } from '../domain/audit-entry';
import {
  AuditListFilter,
  AuditLogRepository,
  AuditLogViewRecord,
  AuditStatsRecord,
} from '../domain/audit-log.repository';
import { sanitizeAuditMetadata } from '../domain/sanitize-metadata';
import { auditSecurityEvent } from './audit-security-event';

/**
 * Entry point used by business services. Called inside a UnitOfWork, the audit
 * row is written in the same transaction as the business change (both or neither).
 * A failure to audit fails the operation: security-relevant actions must be traceable.
 *
 * Each entry is also mirrored to the SIEM security log:
 * - a success only once the transaction has committed, so a rolled-back
 *   change is never reported;
 * - a failure (wrong password, bad MFA code, token reuse…) at once, before
 *   the audit row: the attempt happened whatever becomes of the transaction
 *   or of the database, and the SIEM must see it.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly repository: AuditLogRepository,
    private readonly metrics: AppMetrics,
    private readonly unitOfWork: UnitOfWork,
    private readonly securityLogger: SecurityLogger,
  ) {}

  async record(entry: AuditEntry): Promise<void> {
    const event = this.securityLogger.enabled
      ? auditSecurityEvent(entry)
      : null;
    if (event?.outcome === 'failure') this.securityLogger.emit(event);
    await this.repository.append({
      action: entry.action,
      outcome: entry.outcome ?? 'SUCCESS',
      actorType: entry.actor.type,
      actorUserId: entry.actor.userId ?? null,
      targetType: entry.target?.type ?? null,
      targetId: entry.target?.id ?? null,
      requestId: entry.client?.requestId ?? null,
      ipAddress: entry.client?.ipAddress ?? null,
      userAgent: entry.client?.userAgent ?? null,
      metadata: sanitizeAuditMetadata(entry.metadata),
    });
    this.countSecurityEvent(entry);
    if (event?.outcome === 'success') {
      this.unitOfWork.afterCommit(() => this.securityLogger.emit(event));
    }
  }

  /**
   * Security counters come from the audit trail, the one place every
   * sign-in, MFA check and token reuse already passes through. Only bounded
   * values from the metadata are used as labels.
   */
  private countSecurityEvent(entry: AuditEntry): void {
    const metadata = entry.metadata ?? {};
    switch (entry.action) {
      case AuditAction.LOGIN_SUCCEEDED:
        this.metrics.loginAttempts.inc({
          outcome: 'success',
          reason: 'none',
          channel: labelOf(metadata.channel),
        });
        break;
      case AuditAction.LOGIN_FAILED:
        this.metrics.loginAttempts.inc({
          outcome: 'failure',
          reason: labelOf(metadata.reason),
          channel: 'unknown',
        });
        break;
      case AuditAction.MFA_VERIFICATION_FAILED:
        this.metrics.mfaFailures.inc({ purpose: labelOf(metadata.purpose) });
        break;
      case AuditAction.REFRESH_TOKEN_REUSE_DETECTED:
        this.metrics.refreshTokenReuse.inc();
        break;
    }
  }

  list(
    filter: AuditListFilter,
  ): Promise<{ items: AuditLogViewRecord[]; totalItems: number }> {
    return this.repository.list(filter);
  }

  stats(): Promise<AuditStatsRecord> {
    return this.repository.stats(new Date());
  }
}

/** Enum-like metadata values only (e.g. "INVALID_PASSWORD", "WEB"). */
function labelOf(value: unknown): string {
  return typeof value === 'string' && /^[A-Z_]{1,40}$/.test(value)
    ? value.toLowerCase()
    : 'unknown';
}
