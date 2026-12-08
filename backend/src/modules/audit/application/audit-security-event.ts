import type {
  SecurityEventInput,
  SecuritySeverity,
} from '../../../infrastructure/security-events/security-event';
import type { AuditAction } from '../domain/audit-action';
import { categoryForAuditAction } from '../domain/audit-category';
import type { AuditEntry } from '../domain/audit-entry';

/**
 * Severity of every audited action, exhaustive on purpose: a new audit
 * action does not compile until it is classified for the SIEM.
 */
export const AUDIT_EVENT_SEVERITY: Record<AuditAction, SecuritySeverity> = {
  ADMIN_BOOTSTRAPPED: 'high',
  USER_CREATED: 'info',
  USER_UPDATED: 'info',
  USER_SOFT_DELETED: 'low',
  USER_RESTORED: 'low',
  USER_HARD_DELETED: 'medium',
  USER_SUSPENDED: 'low',
  USER_REACTIVATED: 'low',
  INVITATION_SENT: 'info',
  INVITATION_RESENT: 'info',
  INVITATION_REVOKED: 'info',
  INVITATION_ACCEPTED: 'info',
  LOGIN_SUCCEEDED: 'info',
  LOGIN_FAILED: 'low',
  PASSWORD_CHANGED: 'low',
  PASSWORD_RESET_REQUESTED: 'info',
  PASSWORD_RESET_COMPLETED: 'low',
  SESSION_REVOKED: 'info',
  ALL_SESSIONS_REVOKED: 'low',
  REFRESH_TOKEN_REUSE_DETECTED: 'high',
  PROFILE_COMPLETED: 'info',
  PROFILE_UPDATED: 'info',
  PROFILE_AVATAR_UPDATED: 'info',
  PROFILE_AVATAR_REMOVED: 'info',
  MFA_ENABLED: 'low',
  MFA_AUTHENTICATOR_REPLACED: 'medium',
  MFA_DISABLED: 'medium',
  MFA_RESET_BY_ADMIN: 'medium',
  MFA_RECOVERY_CODES_REGENERATED: 'low',
  MFA_RECOVERY_CODE_USED: 'medium',
  MFA_VERIFICATION_FAILED: 'medium',
  MFA_CHALLENGE_ISSUED: 'info',
  FAMILY_CREATED: 'info',
  FAMILY_RENAMED: 'info',
  FAMILY_DISSOLVED: 'low',
  FAMILY_INVITE_ROTATED: 'info',
  FAMILY_JOIN_REQUESTED: 'info',
  FAMILY_JOIN_APPROVED: 'info',
  FAMILY_JOIN_REJECTED: 'info',
  FAMILY_JOIN_CANCELLED: 'info',
  FAMILY_MEMBER_ADDED: 'low',
  FAMILY_MEMBER_REMOVED: 'low',
  FAMILY_MEMBER_LEFT: 'info',
  FAMILY_OWNERSHIP_TRANSFERRED: 'low',
  FAMILY_SHARING_UPDATED: 'low',
  DEVICE_REGISTERED: 'low',
  DEVICE_PAIRED: 'low',
  DEVICE_UNPAIRED: 'low',
  DEVICE_REVOKED: 'medium',
  DEVICE_SECRET_ROTATED: 'medium',
  DEVICE_DELETED: 'medium',
  DEVICE_CONNECTED: 'info',
  INCIDENT_OPENED: 'medium',
  INCIDENT_ACKNOWLEDGED: 'info',
  INCIDENT_ESCALATED: 'medium',
  INCIDENT_RESOLVED: 'info',
  SOS_TRIGGERED: 'medium',
  CAR_COMMAND_QUEUED: 'medium',
  CAR_COMMAND_DELIVERED: 'info',
  CAR_PULL_OVER_REPORTED: 'medium',
  ANNOUNCEMENT_SENT: 'info',
  PUSH_INSTALLATION_REGISTERED: 'info',
  PUSH_INSTALLATION_REVOKED: 'info',
  // A phone's push address moved from one account to another.
  PUSH_INSTALLATION_REASSIGNED: 'medium',
};

/**
 * The SIEM view of an audit entry. Only the action, outcome, actor, target,
 * client address and request id are kept, plus two enum-like metadata
 * values (`reason`, `channel`). The rest of the metadata (names, serial
 * numbers, medical context…) is never read here.
 */
export function auditSecurityEvent(entry: AuditEntry): SecurityEventInput {
  const metadata = entry.metadata ?? {};
  const category = categoryForAuditAction(entry.action).toLowerCase();
  return {
    action: `${category}.${entry.action.toLowerCase()}`,
    category,
    severity: AUDIT_EVENT_SEVERITY[entry.action],
    outcome: entry.outcome === 'FAILURE' ? 'failure' : 'success',
    reason: typeof metadata.reason === 'string' ? metadata.reason : undefined,
    channel:
      typeof metadata.channel === 'string' ? metadata.channel : undefined,
    requestId: entry.client?.requestId,
    sourceIp: entry.client?.ipAddress,
    actor: { type: entry.actor.type, id: entry.actor.userId },
    target: entry.target ?? null,
  };
}
