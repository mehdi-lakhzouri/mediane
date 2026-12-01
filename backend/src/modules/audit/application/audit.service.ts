import { Injectable } from '@nestjs/common';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import { AuditAction } from '../domain/audit-action';
import type { AuditEntry } from '../domain/audit-entry';
import {
  AuditListFilter,
  AuditLogRepository,
  AuditLogViewRecord,
  AuditStatsRecord,
} from '../domain/audit-log.repository';
import { sanitizeAuditMetadata } from '../domain/sanitize-metadata';

/**
 * Entry point used by business services. Called inside a UnitOfWork, the audit
 * row is written in the same transaction as the business change (both or neither).
 * A failure to audit fails the operation: security-relevant actions must be traceable.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly repository: AuditLogRepository,
    private readonly metrics: AppMetrics,
  ) {}

  async record(entry: AuditEntry): Promise<void> {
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
