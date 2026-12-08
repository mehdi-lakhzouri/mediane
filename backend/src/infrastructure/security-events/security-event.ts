import { isIP } from 'node:net';

/**
 * Security Event Catalog, schema `mediane.security/1`.
 *
 * One JSON object per line, written for the SIEM (Wazuh) only. Every field
 * comes from a fixed whitelist and is validated before it is written, so an
 * event can never carry a medical payload, a signature, a nonce, a secret, a
 * token, an e-mail address, a name or a location: only opaque identifiers
 * (UUIDs), bounded enums, route templates and the client address.
 *
 * Bump the version on any breaking change and keep the Wazuh rules in step.
 */
export const SECURITY_EVENT_SCHEMA = 'mediane.security/1';
export const SECURITY_EVENT_SERVICE = 'mediane-api';

export type SecuritySeverity = 'info' | 'low' | 'medium' | 'high' | 'critical';
export type SecurityOutcome = 'success' | 'failure';

/** Events observed at the HTTP edge, outside the audit trail. */
export const REQUEST_SECURITY_EVENTS = {
  /** Signed device request refused (bad signature, unknown unit…). */
  'iot.auth_failed': { category: 'iot', severity: 'medium' },
  /** A correctly signed request seen before: captured and replayed. */
  'iot.replay_detected': { category: 'iot', severity: 'high' },
  /** Device request that did not arrive over HTTPS in production. */
  'iot.insecure_transport': { category: 'iot', severity: 'medium' },
  /** Address shut out after repeated bad signatures. */
  'iot.address_locked_out': { category: 'rate_limit', severity: 'medium' },
  /** Authenticated unit or car over its own request quota. */
  'iot.quota_exceeded': { category: 'rate_limit', severity: 'low' },
  /** Any other 429 (sign-in, refresh, MFA, global limits). */
  'http.rate_limited': { category: 'rate_limit', severity: 'low' },
  /** 403: role, account state or ownership refusal. */
  'http.access_denied': { category: 'access', severity: 'low' },
  /** 403 from the CSRF guard: a forged or replayed browser request. */
  'http.csrf_rejected': { category: 'access', severity: 'medium' },
  /**
   * Medical or personal data read through the API (own, family or admin
   * access). A refused or failed attempt has outcome `failure`.
   */
  'privacy.medical_data_read': { category: 'privacy', severity: 'info' },
  /** Medical data created or changed (event ingestion, SOS, acknowledgement, profile). */
  'privacy.medical_data_written': { category: 'privacy', severity: 'info' },
  /** Medical data deleted on request. */
  'privacy.medical_data_deleted': { category: 'privacy', severity: 'medium' },
  /** Bulk export of medical data. Reserved: no export endpoint exists yet. */
  'privacy.medical_data_exported': { category: 'privacy', severity: 'medium' },
  /** Retention job: expired medical data removed, with the number of rows. */
  'privacy.medical_data_purged': { category: 'privacy', severity: 'info' },
  /**
   * An account registered more new push addresses in a day than a phone
   * ever needs (identifier cycling, scripted abuse). Refused.
   */
  'push.registration_limited': { category: 'push', severity: 'medium' },
  /**
   * A push reference (notification id) opened by an account that does not
   * own it: a forwarded or guessed id. Answered 404.
   */
  'push.reference_denied': { category: 'push', severity: 'low' },
} as const satisfies Record<
  string,
  { category: string; severity: SecuritySeverity }
>;
export type RequestSecurityAction = keyof typeof REQUEST_SECURITY_EVENTS;
export type PrivacySecurityAction = Extract<
  RequestSecurityAction,
  `privacy.${string}`
>;

/** What kind of sensitive data an access touched. */
export const SENSITIVE_DATA_CATEGORIES = [
  'medical_event',
  'incident',
  'location',
  'personal_profile',
  'user_record',
  'vehicle_status',
] as const;
export type SensitiveDataCategory = (typeof SENSITIVE_DATA_CATEGORIES)[number];

/** Whose data, relative to the actor. */
export const DATA_ACCESS_SCOPES = [
  'self',
  'family',
  'admin',
  'device',
  'system',
] as const;
export type DataAccessScope = (typeof DATA_ACCESS_SCOPES)[number];

/**
 * Actions derived from the audit trail: `<category>.<action>` in lower snake
 * case, e.g. `security.login_failed` (see audit-security-event.ts).
 */
export type AuditSecurityAction = `${string}.${string}`;
export type SecurityAction = RequestSecurityAction | AuditSecurityAction;

export const HTTP_METHODS = [
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** Who acted: a person (opaque id), a device, the system or an operator CLI. */
export type SecurityActorType =
  'USER' | 'DEVICE' | 'SYSTEM' | 'CLI' | 'ANONYMOUS';
export type SecurityTargetType =
  | 'USER'
  | 'INVITATION'
  | 'SESSION'
  | 'FAMILY'
  | 'DEVICE'
  | 'INCIDENT'
  | 'MEDICAL_EVENT';

/** Everything an event may carry, before validation. */
export interface SecurityEventInput {
  action: SecurityAction;
  category: string;
  severity: SecuritySeverity;
  outcome: SecurityOutcome;
  /** Normalized failure reason, lower snake case (e.g. `nonce_replayed`). */
  reason?: string;
  occurredAt?: Date;
  requestId?: string | null;
  sourceIp?: string | null;
  actor?: { type: SecurityActorType; id?: string | null };
  target?: { type: SecurityTargetType; id: string } | null;
  device?: { id?: string | null; credential?: 'UNIT' | 'CAR' };
  http?: { method?: string; route?: string; status?: number };
  /** `web` or `mobile` sign-in channel. */
  channel?: string;
  /** Sensitive data touched (privacy.* events): kind, scope, row count. */
  data?: { category?: string; scope?: string; count?: number };
}

/** The line written to the security log: built field by field, never spread. */
export interface SecurityEventRecord {
  schema: typeof SECURITY_EVENT_SCHEMA;
  '@timestamp': string;
  service: typeof SECURITY_EVENT_SERVICE;
  event: {
    action: SecurityAction;
    category: string;
    outcome: SecurityOutcome;
    severity: SecuritySeverity;
    reason?: string;
  };
  request_id?: string;
  source?: { ip: string };
  actor?: { type: SecurityActorType; id?: string };
  target?: { type: SecurityTargetType; id: string };
  device?: { id?: string; credential?: 'UNIT' | 'CAR' };
  http?: { method?: HttpMethod; route?: string; status?: number };
  channel?: 'web' | 'mobile';
  data?: {
    category?: SensitiveDataCategory;
    scope?: DataAccessScope;
    count?: number;
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;
const ACTION = /^[a-z][a-z_]{0,23}\.[a-z][a-z0-9_]{0,63}$/;
const REASON = /^[a-z][a-z0-9_]{0,47}$/;
const CATEGORY = /^[a-z][a-z_]{0,23}$/;
/** Express route templates: `/api/v1/admin/devices/:deviceId`, never values. */
const ROUTE = /^\/[A-Za-z0-9/:_.-]{0,199}$/;
const ACTOR_TYPES: readonly SecurityActorType[] = [
  'USER',
  'DEVICE',
  'SYSTEM',
  'CLI',
  'ANONYMOUS',
];
const TARGET_TYPES: readonly SecurityTargetType[] = [
  'USER',
  'INVITATION',
  'SESSION',
  'FAMILY',
  'DEVICE',
  'INCIDENT',
  'MEDICAL_EVENT',
];
const SEVERITIES: readonly SecuritySeverity[] = [
  'info',
  'low',
  'medium',
  'high',
  'critical',
];

const uuidOrUndefined = (value: unknown): string | undefined =>
  typeof value === 'string' && UUID.test(value)
    ? value.toLowerCase()
    : undefined;

/**
 * `INVALID_PASSWORD` → `invalid_password`. Anything that is not a short
 * snake-case enum (free text, an e-mail, a number) becomes `unspecified`.
 */
export function normalizeReason(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') return 'unspecified';
  const normalized = value.trim().toLowerCase();
  return REASON.test(normalized) ? normalized : 'unspecified';
}

/**
 * Builds the record from a fixed set of validated fields. Unknown or invalid
 * values are dropped, never copied: this is the whitelist.
 */
export function toSecurityEventRecord(
  input: SecurityEventInput,
  now: Date = new Date(),
): SecurityEventRecord {
  const at = input.occurredAt ?? now;
  const record: SecurityEventRecord = {
    schema: SECURITY_EVENT_SCHEMA,
    '@timestamp': at.toISOString(),
    service: SECURITY_EVENT_SERVICE,
    event: {
      action: ACTION.test(input.action)
        ? input.action
        : 'unknown.invalid_action',
      category: CATEGORY.test(input.category) ? input.category : 'unknown',
      outcome: input.outcome === 'failure' ? 'failure' : 'success',
      severity: SEVERITIES.includes(input.severity) ? input.severity : 'info',
    },
  };
  const reason = normalizeReason(input.reason);
  if (reason) record.event.reason = reason;

  if (typeof input.requestId === 'string' && REQUEST_ID.test(input.requestId)) {
    record.request_id = input.requestId;
  }
  const ip =
    typeof input.sourceIp === 'string' ? stripIpv4Mapping(input.sourceIp) : '';
  if (ip && isIP(ip)) record.source = { ip };

  if (input.actor && ACTOR_TYPES.includes(input.actor.type)) {
    const id = uuidOrUndefined(input.actor.id);
    record.actor = id
      ? { type: input.actor.type, id }
      : { type: input.actor.type };
  }
  if (input.target && TARGET_TYPES.includes(input.target.type)) {
    const id = uuidOrUndefined(input.target.id);
    if (id) record.target = { type: input.target.type, id };
  }
  if (input.device) {
    const device: NonNullable<SecurityEventRecord['device']> = {};
    const id = uuidOrUndefined(input.device.id);
    if (id) device.id = id;
    if (
      input.device.credential === 'UNIT' ||
      input.device.credential === 'CAR'
    ) {
      device.credential = input.device.credential;
    }
    if (Object.keys(device).length) record.device = device;
  }
  if (input.http) {
    const http: NonNullable<SecurityEventRecord['http']> = {};
    const method = input.http.method?.toUpperCase();
    if (method && (HTTP_METHODS as readonly string[]).includes(method)) {
      http.method = method as HttpMethod;
    }
    if (typeof input.http.route === 'string' && ROUTE.test(input.http.route)) {
      http.route = input.http.route;
    }
    const status = input.http.status;
    if (Number.isInteger(status) && status! >= 100 && status! <= 599) {
      http.status = status;
    }
    if (Object.keys(http).length) record.http = http;
  }
  const channel = input.channel?.toLowerCase();
  if (channel === 'web' || channel === 'mobile') record.channel = channel;
  if (input.data) {
    const data: NonNullable<SecurityEventRecord['data']> = {};
    const { category, scope, count } = input.data;
    if (includes(SENSITIVE_DATA_CATEGORIES, category)) data.category = category;
    if (includes(DATA_ACCESS_SCOPES, scope)) data.scope = scope;
    if (Number.isInteger(count) && count! >= 0 && count! <= 1_000_000) {
      data.count = count;
    }
    if (Object.keys(data).length) record.data = data;
  }
  return record;
}

/** `::ffff:203.0.113.7` → `203.0.113.7`. */
function stripIpv4Mapping(ip: string): string {
  return ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
}

function includes<T extends string>(
  values: readonly T[],
  value: unknown,
): value is T {
  return (
    typeof value === 'string' && (values as readonly string[]).includes(value)
  );
}
