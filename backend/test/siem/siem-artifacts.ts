import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Request } from 'express';
import { genericErrorForStatus } from '../../src/common/http/errors/error-http-mapping';
import { requestSecurityEvent } from '../../src/infrastructure/security-events/request-security-event';
import {
  DATA_ACCESS_SCOPES,
  HTTP_METHODS,
  REQUEST_SECURITY_EVENTS,
  SECURITY_EVENT_SCHEMA,
  SECURITY_EVENT_SERVICE,
  type SecurityEventInput,
  type SecurityEventRecord,
  SENSITIVE_DATA_CATEGORIES,
  toSecurityEventRecord,
} from '../../src/infrastructure/security-events/security-event';
import {
  AUDIT_EVENT_SEVERITY,
  auditSecurityEvent,
} from '../../src/modules/audit/application/audit-security-event';
import { AuditAction } from '../../src/modules/audit/domain/audit-action';
import { categoryForAuditAction } from '../../src/modules/audit/domain/audit-category';
import type { AuditEntry } from '../../src/modules/audit/domain/audit-entry';

/**
 * Builds every Wazuh deliverable under deploy/wazuh/ from the code itself:
 * the JSON schema, the event catalog and the sample lines. Samples go
 * through the real builders (auditSecurityEvent, requestSecurityEvent,
 * toSecurityEventRecord), so they are byte-for-byte what the API writes.
 *
 * Regenerate with `npm run siem:artifacts`; siem-artifacts.e2e-spec.ts fails
 * when the committed files drift from the code.
 */

const BACKEND = join(__dirname, '..', '..');
const SRC = join(BACKEND, 'src');
export const WAZUH_DIR = join(BACKEND, '..', 'deploy', 'wazuh');

// ------------------------------------------------------------------ catalog

const ACTOR_TYPES = ['USER', 'DEVICE', 'SYSTEM', 'CLI', 'ANONYMOUS'] as const;
const TARGET_TYPES = [
  'USER',
  'INVITATION',
  'SESSION',
  'FAMILY',
  'DEVICE',
  'INCIDENT',
  'MEDICAL_EVENT',
] as const;
const SEVERITIES = ['info', 'low', 'medium', 'high', 'critical'] as const;

const EDGE_DESCRIPTIONS: Record<keyof typeof REQUEST_SECURITY_EVENTS, string> =
  {
    'iot.auth_failed':
      'Signed device request refused (bad signature, unknown or revoked unit, stale timestamp, malformed headers).',
    'iot.replay_detected':
      'A correctly signed device request presented a second time (captured and replayed).',
    'iot.insecure_transport':
      'Device request that reached the API over plain HTTP in production.',
    'iot.address_locked_out':
      'Address shut out after repeated bad device signatures (429).',
    'iot.quota_exceeded':
      'Authenticated unit or car over its own request quota (429).',
    'http.rate_limited':
      'Any other 429: sign-in, refresh, MFA or global limits.',
    'http.access_denied':
      '403: role, account state or ownership refusal by a guard or a service.',
    'http.csrf_rejected':
      '403 from the CSRF guard: forged or replayed browser request.',
    'privacy.medical_data_read':
      'Medical or personal data read through the API. outcome=failure for a refused/failed attempt (404 on a foreign id…).',
    'privacy.medical_data_written':
      'Medical data created or changed (device events, SOS, acknowledgement, profile).',
    'privacy.medical_data_deleted': 'Medical data deleted on request.',
    'privacy.medical_data_exported':
      'Bulk export of medical data. Reserved: no export endpoint exists yet.',
    'privacy.medical_data_purged':
      'Retention job removed expired medical data (data.count rows).',
    'push.registration_limited':
      'Push registration refused: the account registered too many new push addresses in 24 hours.',
    'push.reference_denied':
      'A push reference (notification id) opened by an account that does not own it (404).',
  };

interface CatalogAction {
  action: string;
  category: string;
  severity: string;
  source: 'edge' | 'privacy' | 'audit';
  outcomes: string[];
  description: string;
}

export function catalogActions(): CatalogAction[] {
  const edge = Object.entries(REQUEST_SECURITY_EVENTS).map(
    ([action, { category, severity }]): CatalogAction => ({
      action,
      category,
      severity,
      source: category === 'privacy' ? 'privacy' : 'edge',
      outcomes:
        category === 'privacy' && action !== 'privacy.medical_data_purged'
          ? ['success', 'failure']
          : category === 'privacy'
            ? ['success']
            : ['failure'],
      description:
        EDGE_DESCRIPTIONS[action as keyof typeof REQUEST_SECURITY_EVENTS],
    }),
  );
  const audit = Object.values(AuditAction).map((name): CatalogAction => {
    const category = categoryForAuditAction(name).toLowerCase();
    return {
      action: `${category}.${name.toLowerCase()}`,
      category,
      severity: AUDIT_EVENT_SEVERITY[name],
      source: 'audit',
      outcomes: auditOutcomes(name),
      description: `Audit trail: ${name}.`,
    };
  });
  return [...edge, ...audit].sort((a, b) => a.action.localeCompare(b.action));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === 'generated' ? [] : sourceFiles(path);
    }
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

/**
 * Outcomes each audit action is recorded with, read from the
 * `audit.record({...})` calls: `outcome: 'FAILURE'` in the call means a
 * failure, its absence a success. Actions not found default to success.
 */
let auditOutcomeCache: Map<string, Set<string>> | undefined;
function auditOutcomes(name: string): string[] {
  if (!auditOutcomeCache) {
    auditOutcomeCache = new Map();
    for (const file of sourceFiles(join(SRC, 'modules'))) {
      const text = readFileSync(file, 'utf8');
      for (const call of text.matchAll(/audit\.record\(\{([\s\S]*?)\}\);/g)) {
        const outcome = /outcome: 'FAILURE'/.test(call[1])
          ? 'failure'
          : 'success';
        for (const action of call[1].matchAll(
          /(?:AuditAction\.|action:\s*')([A-Z_]+)/g,
        )) {
          const set = auditOutcomeCache.get(action[1]) ?? new Set<string>();
          set.add(outcome);
          auditOutcomeCache.set(action[1], set);
        }
      }
    }
  }
  const found = auditOutcomeCache.get(name);
  return found
    ? ['success', 'failure'].filter((o) => found.has(o))
    : ['success'];
}

/**
 * Every value `event.reason` can take, normalized as the logger writes it,
 * with where it comes from. Read from the source: `*Reason` union types and
 * constant objects, `reason: '…'` audit metadata, AppError codes, and the
 * generic HTTP error codes.
 */
export function catalogReasons(): Array<{ reason: string; sources: string[] }> {
  const found = new Map<string, Set<string>>();
  const add = (value: string, source: string) => {
    const reason = value.toLowerCase();
    if (!found.has(reason)) found.set(reason, new Set());
    found.get(reason)!.add(source);
  };
  for (const file of sourceFiles(SRC)) {
    const text = readFileSync(file, 'utf8');
    const where = relative(SRC, file).replace(/\\/g, '/');
    for (const [, name, body] of text.matchAll(
      /type (\w*Reason)\s*=\s*([^;]+);/g,
    )) {
      for (const [, literal] of body.matchAll(/'([A-Za-z_]+)'/g)) {
        add(literal, `${name} (${where})`);
      }
    }
    for (const [, name, body] of text.matchAll(
      /export const (\w*Reason) = \{([^}]+)\}/g,
    )) {
      for (const [, literal] of body.matchAll(/:\s*'([A-Z_]+)'/g)) {
        add(literal, `${name} (${where})`);
      }
    }
    for (const [, literal] of text.matchAll(/reason: '([A-Z][A-Z_]+)'/g)) {
      add(literal, `audit metadata (${where})`);
    }
    for (const [, code] of text.matchAll(/super\(\s*'([A-Z][A-Z0-9_]+)'/g)) {
      add(code, 'error code');
    }
  }
  for (let status = 400; status < 600; status++) {
    const { code } = genericErrorForStatus(status);
    if (code !== 'INTERNAL_ERROR' || status === 500) add(code, 'error code');
  }
  add('unspecified', 'any value that is not a short snake_case enum');
  return [...found.entries()]
    .map(([reason, sources]) => ({ reason, sources: [...sources].sort() }))
    .sort((a, b) => a.reason.localeCompare(b.reason));
}

// ------------------------------------------------------------------- schema

export function jsonSchema(): object {
  const uuid = {
    type: 'string',
    pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  };
  const strict = (properties: object, required: string[] = []) => ({
    type: 'object',
    additionalProperties: false,
    required,
    properties,
  });
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://mediane.local/schemas/mediane.security-1.json',
    title: 'Mediane security event (mediane.security/1)',
    description:
      'One JSON object per line in /var/log/mediane/api/security.jsonl. Generated from backend/src/infrastructure/security-events: do not edit.',
    ...strict(
      {
        schema: { const: SECURITY_EVENT_SCHEMA },
        '@timestamp': { type: 'string', format: 'date-time' },
        service: { const: SECURITY_EVENT_SERVICE },
        event: strict(
          {
            action: {
              enum: catalogActions().map((a) => a.action),
              description:
                'Unknown or malformed actions are written as unknown.invalid_action.',
            },
            category: {
              enum: [
                ...new Set(catalogActions().map((a) => a.category)),
              ].sort(),
            },
            outcome: { enum: ['success', 'failure'] },
            severity: { enum: SEVERITIES },
            reason: {
              type: 'string',
              pattern: '^[a-z][a-z0-9_]{0,47}$',
              description: 'See catalog.json "reasons".',
            },
          },
          ['action', 'category', 'outcome', 'severity'],
        ),
        request_id: { type: 'string', pattern: '^[A-Za-z0-9._-]{1,64}$' },
        source: strict(
          {
            ip: {
              type: 'string',
              anyOf: [{ format: 'ipv4' }, { format: 'ipv6' }],
            },
          },
          ['ip'],
        ),
        actor: strict({ type: { enum: ACTOR_TYPES }, id: uuid }, ['type']),
        target: strict({ type: { enum: TARGET_TYPES }, id: uuid }, [
          'type',
          'id',
        ]),
        device: strict({ id: uuid, credential: { enum: ['UNIT', 'CAR'] } }),
        http: strict({
          method: { enum: HTTP_METHODS },
          route: {
            type: 'string',
            pattern: '^/[A-Za-z0-9/:_.-]{0,199}$',
            description: 'Express route template, never a concrete URL.',
          },
          status: { type: 'integer', minimum: 100, maximum: 599 },
        }),
        channel: { enum: ['web', 'mobile'] },
        data: strict({
          category: { enum: SENSITIVE_DATA_CATEGORIES },
          scope: { enum: DATA_ACCESS_SCOPES },
          count: { type: 'integer', minimum: 0, maximum: 1000000 },
        }),
      },
      ['schema', '@timestamp', 'service', 'event'],
    ),
  };
}

// ------------------------------------------------------------------ samples

/** Synthetic, documentation-only identifiers (RFC 5737 addresses). */
const ID = {
  driver: '01a23c00-0000-7000-8000-00000000d001',
  driver2: '01a23c00-0000-7000-8000-00000000d002',
  admin: '01a23c00-0000-7000-8000-00000000a001',
  unit: '01a23c00-0000-7000-8000-00000000e001',
  car: '01a23c00-0000-7000-8000-00000000e002',
  incident: '01a23c00-0000-7000-8000-00000000c001',
  event: '01a23c00-0000-7000-8000-00000000b001',
  session: '01a23c00-0000-7000-8000-00000000f001',
  foreign: '01a23c00-0000-7000-8000-00000000dead',
};
const IP = {
  driver: '203.0.113.10',
  admin: '198.51.100.20',
  attacker: '192.0.2.66',
  unit: '203.0.113.77',
};

let clock = Date.parse('2026-12-03T10:00:00.000Z');
let sequence = 0;
const nextTime = () => new Date((clock += 1_000));
const nextRequestId = () => `smpl-${String(++sequence).padStart(4, '0')}`;

function fromAudit(
  entry: Omit<AuditEntry, 'client'>,
  ip?: string,
): SecurityEventRecord {
  return toSecurityEventRecord(
    auditSecurityEvent({
      ...entry,
      client: ip
        ? {
            requestId: nextRequestId(),
            ipAddress: ip,
            userAgent: 'never-written',
          }
        : undefined,
    }),
    nextTime(),
  );
}

function fakeRequest(opts: {
  method: string;
  route: string;
  ip: string;
  user?: string;
  device?: string;
  params?: Record<string, string>;
}): Request {
  return {
    id: nextRequestId(),
    ip: opts.ip,
    method: opts.method,
    baseUrl: '',
    route: { path: opts.route },
    params: opts.params ?? {},
    headers: {},
    ...(opts.user ? { user: { userId: opts.user } } : {}),
    ...(opts.device ? { device: { id: opts.device } } : {}),
  } as unknown as Request;
}

function fromRequest(
  req: Request,
  action: keyof typeof REQUEST_SECURITY_EVENTS,
  extra: Parameters<typeof requestSecurityEvent>[2],
): SecurityEventRecord {
  return toSecurityEventRecord(
    requestSecurityEvent(req, action, extra),
    nextTime(),
  );
}

const API = '/api/v1';

export function samples(): Record<string, SecurityEventRecord[] | object[]> {
  clock = Date.parse('2026-12-03T10:00:00.000Z');
  sequence = 0;
  const iam = [
    fromAudit(
      {
        action: AuditAction.LOGIN_SUCCEEDED,
        actor: { type: 'USER', userId: ID.driver },
        target: { type: 'USER', id: ID.driver },
        metadata: { channel: 'MOBILE', sessionId: ID.session },
      },
      IP.driver,
    ),
    ...['INVALID_PASSWORD', 'UNKNOWN_ACCOUNT', 'ACCOUNT_LOCKED'].map((reason) =>
      fromAudit(
        {
          action: AuditAction.LOGIN_FAILED,
          outcome: 'FAILURE',
          actor: {
            type: 'USER',
            userId: reason === 'UNKNOWN_ACCOUNT' ? null : ID.driver,
          },
          target:
            reason === 'UNKNOWN_ACCOUNT'
              ? undefined
              : { type: 'USER', id: ID.driver },
          metadata: { reason, email: 'never-written@example.invalid' },
        },
        IP.attacker,
      ),
    ),
    fromAudit(
      {
        action: AuditAction.MFA_VERIFICATION_FAILED,
        outcome: 'FAILURE',
        actor: { type: 'USER', userId: ID.admin },
        target: { type: 'USER', id: ID.admin },
        metadata: { purpose: 'LOGIN' },
      },
      IP.attacker,
    ),
    fromAudit(
      {
        action: AuditAction.MFA_RECOVERY_CODE_USED,
        actor: { type: 'USER', userId: ID.admin },
        target: { type: 'USER', id: ID.admin },
      },
      IP.admin,
    ),
    fromAudit(
      {
        action: AuditAction.REFRESH_TOKEN_REUSE_DETECTED,
        outcome: 'FAILURE',
        actor: { type: 'SYSTEM' },
        target: { type: 'SESSION', id: ID.session },
        metadata: { userId: ID.driver },
      },
      IP.attacker,
    ),
    fromAudit(
      {
        action: AuditAction.MFA_DISABLED,
        actor: { type: 'USER', userId: ID.admin },
        target: { type: 'USER', id: ID.admin },
      },
      IP.admin,
    ),
    fromAudit(
      {
        action: AuditAction.MFA_RESET_BY_ADMIN,
        actor: { type: 'USER', userId: ID.admin },
        target: { type: 'USER', id: ID.driver },
      },
      IP.admin,
    ),
    fromAudit(
      {
        action: AuditAction.PASSWORD_CHANGED,
        actor: { type: 'USER', userId: ID.driver },
        target: { type: 'USER', id: ID.driver },
      },
      IP.driver,
    ),
    fromAudit(
      {
        action: AuditAction.ALL_SESSIONS_REVOKED,
        actor: { type: 'USER', userId: ID.driver },
        target: { type: 'USER', id: ID.driver },
        metadata: { revokedSessions: 2 },
      },
      IP.driver,
    ),
    fromAudit(
      {
        action: AuditAction.USER_HARD_DELETED,
        actor: { type: 'USER', userId: ID.admin },
        target: { type: 'USER', id: ID.driver2 },
      },
      IP.admin,
    ),
    fromAudit({
      action: AuditAction.ADMIN_BOOTSTRAPPED,
      actor: { type: 'CLI' },
      target: { type: 'USER', id: ID.admin },
    }),
  ];

  const iot = [
    ...(
      [
        'malformed',
        'stale_timestamp',
        'unknown_device',
        'invalid_signature',
      ] as const
    ).map((reason) =>
      fromRequest(
        fakeRequest({
          method: 'POST',
          route: `${API}/device/heartbeat`,
          ip: IP.attacker,
        }),
        'iot.auth_failed',
        {
          status: 401,
          reason,
          device: {
            id: reason === 'invalid_signature' ? ID.unit : undefined,
            credential: 'UNIT',
          },
        },
      ),
    ),
    fromRequest(
      fakeRequest({
        method: 'POST',
        route: `${API}/device/events`,
        ip: IP.attacker,
      }),
      'iot.replay_detected',
      {
        status: 401,
        reason: 'nonce_replayed',
        device: { id: ID.unit, credential: 'UNIT' },
      },
    ),
    fromRequest(
      fakeRequest({
        method: 'POST',
        route: `${API}/device/car/status`,
        ip: IP.attacker,
      }),
      'iot.insecure_transport',
      { status: 403 },
    ),
    fromRequest(
      fakeRequest({
        method: 'POST',
        route: `${API}/device/heartbeat`,
        ip: IP.attacker,
      }),
      'iot.address_locked_out',
      { status: 429 },
    ),
    fromRequest(
      fakeRequest({
        method: 'POST',
        route: `${API}/device/car/status`,
        ip: IP.unit,
        device: ID.car,
      }),
      'iot.quota_exceeded',
      { status: 429, device: { id: ID.car, credential: 'CAR' } },
    ),
    fromAudit(
      {
        action: AuditAction.DEVICE_SECRET_ROTATED,
        actor: { type: 'USER', userId: ID.admin },
        target: { type: 'DEVICE', id: ID.unit },
      },
      IP.admin,
    ),
    fromAudit(
      {
        action: AuditAction.DEVICE_REVOKED,
        actor: { type: 'USER', userId: ID.admin },
        target: { type: 'DEVICE', id: ID.unit },
      },
      IP.admin,
    ),
  ];

  const http = [
    fromRequest(
      fakeRequest({
        method: 'GET',
        route: `${API}/admin/users/:userId`,
        ip: IP.driver,
        user: ID.driver,
      }),
      'http.access_denied',
      { status: 403, reason: 'FORBIDDEN' },
    ),
    fromRequest(
      fakeRequest({
        method: 'POST',
        route: `${API}/auth/logout`,
        ip: IP.attacker,
      }),
      'http.csrf_rejected',
      { status: 403, reason: 'CSRF_VALIDATION_FAILED' },
    ),
    fromRequest(
      fakeRequest({
        method: 'POST',
        route: `${API}/auth/login`,
        ip: IP.attacker,
      }),
      'http.rate_limited',
      { status: 429, reason: 'RATE_LIMITED' },
    ),
    fromRequest(
      fakeRequest({
        method: 'POST',
        route: `${API}/auth/mfa/verify`,
        ip: IP.attacker,
      }),
      'http.rate_limited',
      { status: 429, reason: 'RATE_LIMITED' },
    ),
  ];

  const read = (
    route: string,
    user: string,
    ip: string,
    data: SecurityEventInput['data'],
    target?: { type: 'INCIDENT' | 'USER' | 'MEDICAL_EVENT'; id: string },
  ) =>
    fromRequest(
      fakeRequest({ method: 'GET', route, ip, user }),
      'privacy.medical_data_read',
      { outcome: 'success', data, target },
    );
  const privacy = [
    read(
      `${API}/safety/incidents/:incidentId`,
      ID.driver,
      IP.driver,
      { category: 'incident', scope: 'self' },
      { type: 'INCIDENT', id: ID.incident },
    ),
    read(`${API}/safety/events`, ID.driver, IP.driver, {
      category: 'medical_event',
      scope: 'self',
      count: 20,
    }),
    read(`${API}/families/mine/incidents`, ID.driver2, IP.driver, {
      category: 'incident',
      scope: 'family',
      count: 2,
    }),
    read(
      `${API}/admin/incidents/:incidentId`,
      ID.admin,
      IP.admin,
      { category: 'incident', scope: 'admin' },
      { type: 'INCIDENT', id: ID.incident },
    ),
    read(`${API}/admin/users`, ID.admin, IP.admin, {
      category: 'user_record',
      scope: 'admin',
      count: 100,
    }),
    fromRequest(
      fakeRequest({
        method: 'GET',
        route: `${API}/safety/incidents/:incidentId`,
        ip: IP.attacker,
        user: ID.driver2,
      }),
      'privacy.medical_data_read',
      {
        outcome: 'failure',
        status: 404,
        reason: 'INCIDENT_NOT_FOUND',
        target: { type: 'INCIDENT', id: ID.foreign },
        data: { category: 'incident', scope: 'self' },
      },
    ),
    fromRequest(
      fakeRequest({
        method: 'POST',
        route: `${API}/device/events`,
        ip: IP.unit,
        device: ID.unit,
      }),
      'privacy.medical_data_written',
      {
        outcome: 'success',
        data: { category: 'medical_event', scope: 'device' },
      },
    ),
    fromRequest(
      fakeRequest({
        method: 'POST',
        route: `${API}/safety/sos`,
        ip: IP.driver,
        user: ID.driver,
      }),
      'privacy.medical_data_written',
      {
        outcome: 'success',
        data: { category: 'medical_event', scope: 'self' },
      },
    ),
    toSecurityEventRecord(
      {
        action: 'privacy.medical_data_purged',
        category: 'privacy',
        severity: 'info',
        outcome: 'success',
        actor: { type: 'SYSTEM' },
        data: { category: 'medical_event', scope: 'system', count: 1250 },
      },
      nextTime(),
    ),
  ];

  // Lines that must NOT raise an alert (or only a level-0/3 rule).
  const negative: object[] = [
    read(`${API}/profile`, ID.driver, IP.driver, {
      category: 'personal_profile',
      scope: 'self',
    }),
    fromAudit(
      {
        action: AuditAction.LOGIN_SUCCEEDED,
        actor: { type: 'USER', userId: ID.admin },
        target: { type: 'USER', id: ID.admin },
        metadata: { channel: 'WEB' },
      },
      IP.admin,
    ),
    fromAudit(
      {
        action: AuditAction.PROFILE_UPDATED,
        actor: { type: 'USER', userId: ID.driver },
        target: { type: 'USER', id: ID.driver },
      },
      IP.driver,
    ),
    // Another schema version: rules must key on schema=mediane.security/1.
    {
      schema: 'mediane.security/0',
      '@timestamp': nextTime().toISOString(),
      service: SECURITY_EVENT_SERVICE,
      event: {
        action: 'security.login_failed',
        category: 'security',
        outcome: 'failure',
        severity: 'low',
      },
    },
    // A Pino application log line (stdout, never in this file): no schema.
    {
      level: 30,
      time: nextTime().getTime(),
      msg: 'request completed',
      req: { method: 'GET', url: '/api/v1/health' },
      res: { statusCode: 200 },
    },
  ];

  // Push notifications: built after the other sets so their lines keep
  // their timestamps and request ids.
  const pushRoute = `${API}/push/installations/current`;
  const push = [
    fromAudit(
      {
        action: AuditAction.PUSH_INSTALLATION_REGISTERED,
        actor: { type: 'USER', userId: ID.driver },
        target: { type: 'SESSION', id: ID.session },
        metadata: {
          channel: 'mobile',
          outcome: 'created',
          kind: 'REGISTRATION_TOKEN',
          platform: 'ANDROID',
          replaced: 0,
        },
      },
      IP.driver,
    ),
    fromAudit(
      {
        action: AuditAction.PUSH_INSTALLATION_REASSIGNED,
        actor: { type: 'USER', userId: ID.driver2 },
        target: { type: 'USER', id: ID.driver },
        metadata: { channel: 'mobile', reason: 'account_switch' },
      },
      IP.driver,
    ),
    fromAudit(
      {
        action: AuditAction.PUSH_INSTALLATION_REVOKED,
        actor: { type: 'USER', userId: ID.driver2 },
        target: { type: 'SESSION', id: ID.session },
        metadata: { channel: 'mobile', reason: 'signed_out', revoked: 1 },
      },
      IP.driver,
    ),
    toSecurityEventRecord(
      {
        action: 'push.registration_limited',
        ...REQUEST_SECURITY_EVENTS['push.registration_limited'],
        outcome: 'failure',
        reason: 'too_many_identifiers',
        requestId: nextRequestId(),
        sourceIp: IP.attacker,
        actor: { type: 'USER', id: ID.driver },
        target: { type: 'SESSION', id: ID.session },
        channel: 'mobile',
      },
      nextTime(),
    ),
    ...[1, 2, 3, 4, 5].map(() =>
      fromRequest(
        fakeRequest({
          method: 'GET',
          route: `${API}/notifications/:notificationId`,
          ip: IP.attacker,
          user: ID.driver,
          params: { notificationId: ID.foreign },
        }),
        'push.reference_denied',
        { status: 404, reason: 'NOTIFICATION_NOT_FOUND' },
      ),
    ),
    fromRequest(
      fakeRequest({ method: 'PUT', route: pushRoute, ip: IP.attacker }),
      'http.rate_limited',
      { status: 429, reason: 'RATE_LIMITED' },
    ),
  ];

  return { iam, iot, http, privacy, negative, push };
}

/**
 * Caddy SIEM access log (deploy/caddy/siem-access-log.caddy). The key order
 * and value types are copied from a line written by caddy 2.11.7 with that
 * snippet (headers, TLS and user_id deleted, query string and identifying
 * path segments rewritten); only addresses, ports, times and sizes are
 * replaced by documentation values.
 */
export interface CaddyAccessLine {
  level: 'info' | 'error';
  ts: number;
  logger: string;
  msg: string;
  request: {
    remote_ip: string;
    remote_port: string;
    client_ip: string;
    proto: string;
    method: string;
    host: string;
    uri: string;
  };
  bytes_read: number;
  duration: number;
  size: number;
  status: number;
}

export function caddySamples(): CaddyAccessLine[] {
  let ts = Date.parse('2026-12-03T10:05:00.000Z') / 1000;
  let port = 51000;
  const line = (
    ip: string,
    method: string,
    uri: string,
    status: number,
    size = 112,
  ): CaddyAccessLine => {
    ts += 0.25;
    port += 7;
    return {
      level: status >= 500 ? 'error' : 'info',
      ts: Number(ts.toFixed(6)),
      logger: 'http.log.access.siem',
      msg: 'handled request',
      request: {
        remote_ip: ip,
        remote_port: String(port),
        client_ip: ip,
        proto: 'HTTP/2.0',
        method,
        host: 'api.example.test',
        uri,
      },
      bytes_read: method === 'GET' ? 0 : 96,
      duration: 0.004213,
      size,
      status,
    };
  };
  const attacker = IP.attacker;
  const scanner = '198.51.100.23';
  return [
    // Negative: ordinary traffic.
    line(IP.driver, 'GET', `${API}/health`, 200, 13),
    line(IP.driver, 'GET', `${API}/safety/events`, 200, 2048),
    // Positive: password spraying, then the rate limiter.
    ...Array.from({ length: 6 }, () =>
      line(attacker, 'POST', `${API}/auth/login`, 401, 98),
    ),
    line(attacker, 'POST', `${API}/auth/login`, 429, 87),
    // Positive: vulnerability scanner (404 burst on well-known paths).
    ...['/.env', '/.git/config', '/wp-login.php', '/actuator/env'].map((p) =>
      line(scanner, 'GET', p, 404, 0),
    ),
    // Positive: invite-code guessing; the code itself is never written.
    line(scanner, 'GET', `${API}/families/invites/:code`, 404, 76),
    // Positive: forbidden admin route and a refused device signature.
    line(IP.driver, 'GET', `${API}/admin/users`, 403, 79),
    line(IP.unit, 'POST', `${API}/device/events`, 401, 84),
    // Positive (availability): the API is down behind Caddy.
    line(IP.driver, 'GET', `${API}/safety/incidents`, 502, 0),
  ];
}

export const toJsonl = (lines: object[]): string =>
  lines.map((line) => JSON.stringify(line)).join('\n') + '\n';

// ---------------------------------------------------------------- artifacts

export function catalogJson(): string {
  return (
    JSON.stringify(
      {
        schema: SECURITY_EVENT_SCHEMA,
        generatedFrom: 'backend/test/siem/siem-artifacts.ts',
        actions: catalogActions(),
        severities: SEVERITIES,
        reasons: catalogReasons(),
        dataCategories: SENSITIVE_DATA_CATEGORIES,
        dataScopes: DATA_ACCESS_SCOPES,
        actorTypes: ACTOR_TYPES,
        targetTypes: TARGET_TYPES,
      },
      null,
      2,
    ) + '\n'
  );
}

export function catalogMarkdown(): string {
  const actions = catalogActions();
  const reasons = catalogReasons();
  const rows = actions
    .map(
      (a) =>
        `| \`${a.action}\` | ${a.category} | ${a.severity} | ${a.source} | ${a.outcomes.join(', ')} | ${a.description} |`,
    )
    .join('\n');
  const reasonRows = reasons
    .map((r) => `| \`${r.reason}\` | ${r.sources.join('; ')} |`)
    .join('\n');
  return `# Catalogue des événements \`${SECURITY_EVENT_SCHEMA}\`

Généré par \`backend/test/siem/siem-artifacts.ts\` (\`npm run siem:artifacts\`) : ne pas éditer à la main.
Le test \`siem-artifacts.e2e-spec.ts\` échoue si ce fichier ne correspond plus au code.

## event.severity

${SEVERITIES.map((s) => `\`${s}\``).join(', ')}. Un échec \`privacy.*\` n'est jamais sous \`low\`.

## event.action (${actions.length})

| action | category | severity | source | outcome | description |
| --- | --- | --- | --- | --- | --- |
${rows}

## event.reason (${reasons.length})

Toujours en minuscules. Toute autre valeur est écrite \`unspecified\`.

| reason | origine |
| --- | --- |
${reasonRows}

## Autres énumérations

- \`actor.type\` : ${ACTOR_TYPES.join(', ')}
- \`target.type\` : ${TARGET_TYPES.join(', ')}
- \`data.category\` : ${SENSITIVE_DATA_CATEGORIES.join(', ')}
- \`data.scope\` : ${DATA_ACCESS_SCOPES.join(', ')}
- \`device.credential\` : UNIT, CAR
- \`channel\` : web, mobile
`;
}

// ------------------------------------------------------------ detection matrix

const LEVEL_BY_SEVERITY: Record<string, number> = {
  info: 3,
  low: 5,
  medium: 8,
  high: 12,
  critical: 14,
};

const LOGIN_REASONS =
  'account_locked, account_not_authenticable, invalid_password, mfa_challenge_account_state, temporary_password_expired, unknown_account, wrong_client';

/**
 * event.reason values an action can actually carry, read from the code
 * (audit metadata.reason, DeviceAuthGuard, AllExceptionsFilter and the
 * privacy interceptor). Actions not listed never carry a reason.
 */
const REASONS_BY_ACTION: Record<string, string> = {
  'security.login_failed': LOGIN_REASONS,
  'security.session_revoked': 'logout, revoked_from_another_device',
  'security.password_changed':
    'invalid_current_password (outcome failure only)',
  'family.family_dissolved': 'last_member_left',
  'safety.incident_escalated': 'no_response',
  'iot.auth_failed':
    'malformed, stale_timestamp, unknown_device, secret_unreadable, invalid_signature',
  'iot.replay_detected': 'nonce_replayed',
  'http.access_denied':
    "code 403 de l'erreur (forbidden, not_a_driver, family_owner_only, mfa_required…)",
  'http.csrf_rejected': 'csrf_validation_failed',
  'http.rate_limited': 'rate_limited',
  'privacy.*':
    "code de l'erreur en échec (incident_not_found, not_found, forbidden, validation_failed…)",
};

/** Correlation or special handling suggested on top of the per-event level. */
const DETECTION_NOTES: Record<string, string> = {
  'security.login_succeeded':
    'base de « succès après échecs » (même source.ip / actor.id)',
  'security.login_failed': 'corrélation IAM : ≥ 5 en 120 s par source.ip → 10',
  'security.refresh_token_reuse_detected': 'vol de session probable',
  'system.admin_bootstrapped': 'administrateur créé hors interface',
  'iot.auth_failed': 'corrélation IoT : ≥ 10 en 60 s par source.ip → 10',
  'iot.replay_detected': 'rejeu signé : investigation immédiate',
  'http.access_denied': '≥ 10 en 300 s par actor.id → 10 (énumération)',
  'privacy.medical_data_read':
    'succès self/family : 3 ; scope admin : 5 ; échec ≥ 5 en 300 s par actor.id → 10 (IDOR) ; count ≥ 100 → 10',
  'privacy.medical_data_written': 'traçabilité (3) ; échec : 5',
  'privacy.medical_data_purged': 'preuve de rétention (3)',
  'privacy.medical_data_exported': "réservé : aucun endpoint d'export",
};

function fieldsFor(a: CatalogAction): string {
  const base = 'schema, @timestamp, service, event.*';
  if (a.action === 'privacy.medical_data_purged')
    return `${base}, actor.type=SYSTEM, data.category, data.scope=system, data.count`;
  if (a.source === 'privacy')
    return `${base}, request_id, source.ip, actor, target (route avec id), http.method/route/status, data.category, data.scope, data.count (listes)`;
  if (a.action.startsWith('iot.'))
    return `${base}, request_id, source.ip, actor.type=ANONYMOUS|DEVICE, device.id/credential (si identifié), http.method/route/status`;
  if (a.source === 'edge')
    return `${base}, request_id, source.ip, actor (USER ou ANONYMOUS), http.method/route/status`;
  const login = a.action.startsWith('security.login') ? ', channel' : '';
  return `${base}, actor, target, request_id + source.ip (si requête HTTP)${login}`;
}

interface MatrixRow {
  action: string;
  category: string;
  source: string;
  outcomes: string;
  severity: string;
  level: string;
  reasons: string;
  fields: string;
  samples: string;
  detection: string;
}

export function matrixRows(): MatrixRow[] {
  const s = samples();
  const where = new Map<string, string[]>();
  for (const [file, lines] of Object.entries(s)) {
    lines.forEach((line, index) => {
      const record = line as Partial<SecurityEventRecord>;
      if (record.schema !== SECURITY_EVENT_SCHEMA || !record.event) return;
      const key = record.event.action;
      const ref = `${file}.jsonl#${index + 1}${file === 'negative' ? ' (négatif)' : ''}`;
      where.set(key, [...(where.get(key) ?? []), ref]);
    });
  }
  return catalogActions().map((a) => {
    const failureFloor =
      a.source === 'privacy' && a.outcomes.includes('failure')
        ? ` ; échec ≥ ${LEVEL_BY_SEVERITY.low}`
        : '';
    return {
      action: a.action,
      category: a.category,
      source: a.source,
      outcomes: a.outcomes.join('/'),
      severity: a.severity,
      level: `${LEVEL_BY_SEVERITY[a.severity]}${failureFloor}`,
      reasons:
        REASONS_BY_ACTION[a.action] ??
        (a.source === 'privacy' && a.outcomes.includes('failure')
          ? REASONS_BY_ACTION['privacy.*']
          : '—'),
      fields: fieldsFor(a),
      samples: (where.get(a.action) ?? []).join(', ') || '—',
      detection: DETECTION_NOTES[a.action] ?? '',
    };
  });
}

const CSV_COLUMNS: Array<keyof MatrixRow> = [
  'action',
  'category',
  'source',
  'outcomes',
  'severity',
  'level',
  'reasons',
  'fields',
  'samples',
  'detection',
];

export function matrixCsv(): string {
  const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return (
    [CSV_COLUMNS.join(',')]
      .concat(
        matrixRows().map((r) => CSV_COLUMNS.map((c) => cell(r[c])).join(',')),
      )
      .join('\n') + '\n'
  );
}

export function matrixMarkdown(): string {
  // Backslashes first: otherwise a "\" before a pipe would cancel its escape.
  const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
  const rows = matrixRows()
    .map(
      (r) =>
        `| \`${r.action}\` | ${r.outcomes} | ${r.severity} | ${r.level} | ${esc(r.reasons)} | ${esc(r.samples)} | ${esc(r.detection)} |`,
    )
    .join('\n');
  const fieldRows = [
    [
      'Audit (IAM, compte, famille, appareil, sûreté)',
      fieldsFor({
        action: 'x.y',
        category: '',
        severity: 'info',
        source: 'audit',
        outcomes: [],
        description: '',
      }),
    ],
    [
      'Audit, connexion',
      fieldsFor({
        action: 'security.login_failed',
        category: '',
        severity: 'info',
        source: 'audit',
        outcomes: [],
        description: '',
      }),
    ],
    [
      'Edge IoT (`iot.*`)',
      fieldsFor({
        action: 'iot.x',
        category: '',
        severity: 'info',
        source: 'edge',
        outcomes: [],
        description: '',
      }),
    ],
    [
      'Edge HTTP (`http.*`)',
      fieldsFor({
        action: 'http.x',
        category: '',
        severity: 'info',
        source: 'edge',
        outcomes: [],
        description: '',
      }),
    ],
    [
      'Confidentialité (`privacy.*`, requête)',
      fieldsFor({
        action: 'privacy.medical_data_read',
        category: '',
        severity: 'info',
        source: 'privacy',
        outcomes: [],
        description: '',
      }),
    ],
    [
      'Confidentialité, purge',
      fieldsFor({
        action: 'privacy.medical_data_purged',
        category: '',
        severity: 'info',
        source: 'privacy',
        outcomes: [],
        description: '',
      }),
    ],
  ]
    .map(([k, v]) => `| ${k} | ${v} |`)
    .join('\n');
  return `# Matrice de correspondance détection — \`${SECURITY_EVENT_SCHEMA}\`

Généré par \`backend/test/siem/siem-artifacts.ts\` (\`npm run siem:artifacts\`) : ne pas éditer à la main.
Version tableur : \`matrix.csv\`.

Pour chaque \`event.action\` : les issues possibles, la sévérité applicative, le niveau Wazuh proposé,
les valeurs de \`event.reason\` réellement émises par le code, les échantillons qui la contiennent,
et la détection attendue. Niveaux proposés : ${Object.entries(LEVEL_BY_SEVERITY)
    .map(([k, v]) => `\`${k}\` → ${v}`)
    .join(', ')}.
Toute règle doit aussi tester \`schema\` = \`${SECURITY_EVENT_SCHEMA}\` (voir \`samples/negative.jsonl#4\`).

## Champs disponibles par famille d'événements

| Famille | Champs |
| --- | --- |
${fieldRows}

Jamais présents : corps de requête, query string, en-têtes, cookies, jetons, e-mails, noms,
numéros de série, coordonnées GPS, constantes vitales.

## Actions (${matrixRows().length})

| event.action | outcome | severity | niveau | event.reason émis | échantillons | détection attendue |
| --- | --- | --- | --- | --- | --- | --- |
${rows}

## Valeurs de event.reason du catalogue jamais émises aujourd'hui

Le catalogue (\`CATALOG.md\`) liste toutes les valeurs que le code source peut produire. Certaines
ne sortent jamais dans \`event.reason\` : \`admin_revoked\`, \`password_changed\`, \`token_reuse_detected\`,
\`user_deleted\`, \`user_suspended\` et \`logout_all\` (motifs de révocation stockés en base, pas
dans l'audit), \`left\` et \`removed\` (ils choisissent l'action \`family.family_member_left\` ou
\`family.family_member_removed\`), \`sos\` (chronologie d'incident seulement) et \`insecure_transport\`
(label de métrique ; l'événement est \`iot.insecure_transport\`, sans raison). Une règle qui les
attend ne se déclenchera pas.

## Journal d'accès Caddy (\`samples/caddy.jsonl\`)

| Condition | Champs | Échantillons | Détection attendue |
| --- | --- | --- | --- |
| 200 ordinaires | \`status\`, \`request.uri\` | caddy.jsonl#1–2 | négatif |
| 401 répétés sur \`/api/v1/auth/login\`, même \`request.client_ip\` | \`status\`, \`request.method\`, \`request.uri\`, \`request.client_ip\` | caddy.jsonl#3–8 | 5 ; ≥ 6 en 60 s → 10 |
| 429 | \`status\` | caddy.jsonl#9 | 6 |
| 404 sur chemins de scanner (\`/.env\`, \`/.git/\`, \`/wp-login.php\`, \`/actuator/\`) | \`request.uri\`, \`status\` | caddy.jsonl#10–13 | 6 ; ≥ 4 en 60 s → 10 |
| 404 sur \`/api/v1/families/invites/:code\` | \`request.uri\` | caddy.jsonl#14 | 5 ; en rafale → 10 |
| 403 sur une route admin | \`request.uri\`, \`status\` | caddy.jsonl#15 | 5 |
| 401 sur \`/api/v1/device/*\` | \`request.uri\`, \`status\` | caddy.jsonl#16 | 5, corrélé à \`iot.auth_failed\` |
| 5xx | \`status\`, \`level\` = error | caddy.jsonl#17 | 7 |
`;
}

/** Path (relative to deploy/wazuh) → content, for everything generated. */
export function generatedArtifacts(): Record<string, string> {
  const s = samples();
  return {
    'schema/mediane-security-1.schema.json':
      JSON.stringify(jsonSchema(), null, 2) + '\n',
    'catalog.json': catalogJson(),
    'CATALOG.md': catalogMarkdown(),
    'samples/iam.jsonl': toJsonl(s.iam),
    'samples/iot.jsonl': toJsonl(s.iot),
    'samples/http.jsonl': toJsonl(s.http),
    'samples/privacy.jsonl': toJsonl(s.privacy),
    'samples/negative.jsonl': toJsonl(s.negative),
    'samples/push.jsonl': toJsonl(s.push),
    'samples/caddy.jsonl': toJsonl(caddySamples()),
    'MATRIX.md': matrixMarkdown(),
    'matrix.csv': matrixCsv(),
  };
}
