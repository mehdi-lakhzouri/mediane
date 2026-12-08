---
title: Application security events (mediane.security/1)
document_id: MED-SIEM-003
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production (SIEM_ENABLED=true since 2026-12-05)
validation_scope: unit, e2e, laboratory, production (application side)
classification: public-sanitized
---

# Application security events (`mediane.security/1`)

## Purpose

The NestJS API writes one JSON line per security fact to a dedicated file, read by the Wazuh agent
with its native JSON decoder. This stream exists in addition to the Pino stdout logs (Docker `local`
driver → Alloy → Loki), which are unchanged.

## Implementation

| Element | Source |
| --- | --- |
| Record builder and validation | [`security-event.ts`](../../backend/src/infrastructure/security-events/security-event.ts) |
| Writer (append, reopen on rotation, SIGHUP) | [`security-log-file.ts`](../../backend/src/infrastructure/security-events/security-log-file.ts) |
| Non-blocking emitter and metrics | [`security-logger.ts`](../../backend/src/infrastructure/security-events/security-logger.ts) |
| Edge events (403, 429, IoT) | [`request-security-event.ts`](../../backend/src/infrastructure/security-events/request-security-event.ts), `DeviceAuthGuard`, `AllExceptionsFilter` |
| Privacy events | [`sensitive-data-access.ts`](../../backend/src/infrastructure/security-events/sensitive-data-access.ts) (`@SensitiveDataAccess` + global interceptor) |
| Audit mirroring | [`audit-security-event.ts`](../../backend/src/modules/audit/application/audit-security-event.ts) |
| Generated catalog, schema, samples | [`deploy/wazuh/`](../../deploy/wazuh/) (`npm run siem:artifacts`) |

The log is enabled by `SECURITY_LOG_FILE` (absolute path). In production `SIEM_ENABLED=true` in
`deploy/.env` makes [`deploy/compose.siem.yaml`](../../deploy/compose.siem.yaml) set it to
`/var/log/mediane/api/security.jsonl` and bind-mount the directory. While it is unset nothing is
written, no SIGHUP handler is installed and `mediane_security_log_enabled` is 0.

## Record format

```json
{"schema":"mediane.security/1","@timestamp":"2026-12-03T17:17:08.648Z","service":"mediane-api",
 "event":{"action":"iot.replay_detected","category":"iot","outcome":"failure","severity":"high","reason":"nonce_replayed"},
 "request_id":"0ee99cbb-…","source":{"ip":"203.0.113.7"},"actor":{"type":"ANONYMOUS"},
 "device":{"id":"01a23ce8-…","credential":"UNIT"},
 "http":{"method":"POST","route":"/api/v1/device/heartbeat","status":401}}
```

`toSecurityEventRecord` builds each record field by field from a whitelist and never spreads an
object. A value that fails validation is dropped, never copied.

| Field | Content | Validation |
| --- | --- | --- |
| `schema` | Always `mediane.security/1` | Every Wazuh rule must test it |
| `event.action` | `<category>.<name>` | `^[a-z][a-z_]{0,23}\.[a-z][a-z0-9_]{0,63}$`, otherwise `unknown.invalid_action` |
| `event.category`, `severity`, `outcome` | Closed enums | Fallback to `unknown` / `info` / `success` |
| `event.reason` | Normalized error code (`invalid_password`, `nonce_replayed`, `forbidden`…) | Lower snake case, at most 48 characters, otherwise `unspecified` |
| `request_id` | Correlation with Pino logs and the audit trail | `^[A-Za-z0-9._-]{1,64}$` |
| `source.ip` | Client address as resolved by Express `trust proxy` | `net.isIP`; `::ffff:` prefix removed |
| `actor`, `target`, `device` | Type plus opaque UUID | Any id that is not a UUID is dropped |
| `http.route` | Route **template** (`/admin/users/:userId`), never the URL or query | `^/[A-Za-z0-9/:_.-]{0,199}$`; unmatched routes omitted |
| `channel` | `web` / `mobile` | Closed enum |
| `data.category`, `data.scope`, `data.count` | Kind of sensitive data, whose data, rows returned or purged | Closed enums; integer 0–1,000,000 |

Never written: request or response bodies, medical payloads, signatures, nonces, secrets, tokens,
cookies, headers, user agents, e-mail addresses, names, serial numbers, GPS coordinates. Unit tests and
[`security-events.e2e-spec.ts`](../../backend/test/security-events.e2e-spec.ts) check this with real
values.

## Catalog

The generated catalog [`deploy/wazuh/CATALOG.md`](../../deploy/wazuh/CATALOG.md) lists every value
the code can emit (Repository, 741523d): **79 actions** in 11 categories and **105 reasons** (2026-12-08, push notifications added).

| Category | Actions | Category | Actions |
| --- | --- | --- | --- |
| `security` | 19 | `safety` | 9 |
| `family` | 13 | `device` | 7 |
| `account` | 11 | `access` | 6 |
| `privacy` | 5 | `iot` | 3 |
| `rate_limit` | 3 | `system` | 1 |
| `push` | 2 | | |

Application severities: `info` 32, `low` 22, `medium` 22, `high` 3 (`iot.replay_detected`,
`security.refresh_token_reuse_detected`, `system.admin_bootstrapped`). `critical` is defined but no
action uses it today.

Three sources produce events:

1. **Edge events** (`REQUEST_SECURITY_EVENTS`): `iot.auth_failed` (reasons `malformed`,
   `stale_timestamp`, `unknown_device`, `secret_unreadable`, `invalid_signature`),
   `iot.replay_detected`, `iot.insecure_transport`, `iot.address_locked_out`, `iot.quota_exceeded`
   (written by `DeviceAuthGuard`); `http.rate_limited`, `http.access_denied`, `http.csrf_rejected`
   (written by `AllExceptionsFilter` for 429 and 403); `push.registration_limited` and
   `push.reference_denied` (push notifications, [Firebase integration](../FIREBASE_INTEGRATION.md)).
2. **Audit events**: every `AuditAction` is mirrored as `<category>.<action>`, for example
   `security.login_failed`, `security.refresh_token_reuse_detected`,
   `security.mfa_verification_failed`, `device.device_secret_rotated`, `safety.sos_triggered`. The
   severity map `AUDIT_EVENT_SEVERITY` is an exhaustive `Record`: a new audit action does not compile
   until it is classified.
3. **Sensitive data events** (`privacy.*`): `privacy.medical_data_read`, `privacy.medical_data_written`
   (info), `privacy.medical_data_deleted` (medium), `privacy.medical_data_purged` (info, retention
   job), `privacy.medical_data_exported` (medium, reserved: no export endpoint exists). A refused
   attempt is written with `outcome: failure` and at least `low`. The instrumented routes are listed
   in [../11-privacy-and-compliance/sensitive-data-access-audit.md](../11-privacy-and-compliance/sensitive-data-access-audit.md).

## Guarantees

- **Failures immediately, successes after commit.** `AuditService` still writes the audit row inside
  the business transaction. A failure (failed sign-in, MFA error, refresh-token reuse…) is written to
  the SIEM file at once, before the audit row, so a rollback cannot erase it. A success goes through
  `UnitOfWork.afterCommit` and is written only once the outermost Prisma transaction has committed.
- **No double emission.** The device guard marks the request it reports
  (`markSecurityEventReported`) and the exception filter skips marked requests. A failed sign-in is an
  audit event (401); the filter only reports 403 and 429.
- **Never blocking.** `SecurityLogger.emit` never throws. On a write error the writer reopens the file
  and retries once; if that fails, the line is dropped and
  `mediane_security_events_dropped_total{reason}` is incremented, with at most one warning per minute
  on stdout (error code only, never the event).
- **Atomic lines.** Each line is one synchronous `write(2)` on an `O_APPEND` descriptor: lines never
  interleave and a reader never sees half a line.

## Metrics and alerts

| Series | Meaning |
| --- | --- |
| `mediane_security_events_written_total{category,outcome}` | Lines written |
| `mediane_security_events_dropped_total{reason="write_failed"\|"invalid_event"}` | Lines lost; exported at 0 from start-up so `increase()` sees the first drop |
| `mediane_security_log_enabled` | 1 when `SECURITY_LOG_FILE` is set |

Prometheus rules ([`observability/prometheus/rules/siem.yml`](../../observability/prometheus/rules/siem.yml),
tested by [`siem.test.yml`](../../observability/prometheus/tests/siem.test.yml)):
`SecurityEventsDropped` (critical, first dropped event), `SecurityLogSilent` (enabled but nothing
written in 6 h of real traffic), `SecurityLogDisabled` (disabled for 1 h), `HostDiskWillFillIn24h`.

## Source IP behind Caddy

`TRUST_PROXY=1` in production: Express trusts exactly one hop, Caddy. Caddy does not trust client
`X-Forwarded-For` (no `trusted_proxies`) and appends the address it received the connection from, so
`source.ip` cannot be spoofed by a client. The e2e test sends
`X-Forwarded-For: 198.51.100.66, 203.0.113.50` and checks that only `203.0.113.50` is recorded.

Caveat: if Docker's userland proxy handled a connection (IPv6 without `ip6tables`), Caddy would see
the bridge gateway. After deployment, 164 public client addresses against 3 private ones were counted
in the Caddy file (Historical, 2026-12-05), and the campaign source address was recorded correctly
(Historical, 2026-12-06).

Browser traffic crosses Vercel's rewrite before Caddy, so for web-console requests `source.ip` is a
Vercel egress address, not the browser. Mobile and device traffic reaches Caddy directly.

## Validation

| Level | Evidence |
| --- | --- |
| Unit | `src/infrastructure/security-events/*.spec.ts`, `audit.service.spec.ts`, `all-exceptions.filter.spec.ts`, `safety-retention.service.spec.ts` |
| e2e (CI, PostgreSQL) | `test/security-events.e2e-spec.ts`; `test/siem/siem-artifacts.e2e-spec.ts` (generated artifacts match the code, samples match the schema, no personal data) |
| Laboratory | 50/50 scenarios PASS, production-mode stack built from 741523d (Historical, 2026-12-06) |
| Production | 11 events written for 11 expected, counter +11, 0 dropped (Historical, 2026-12-06) |

Details: [siem-validation-report.md](siem-validation-report.md).

## Known limitations

- A plain 401 on an authenticated route (missing or expired token) writes no API event; it is visible
  only in the Caddy access log.
- The sixth attempt on an exhausted MFA challenge returns 401 without an event (the fifth wrong code
  is recorded).
- Refresh-token reuse is reported only outside the 10 s concurrent-refresh grace window.
- `GET /admin/families/:familyId` and `GET /device/car` are not yet instrumented as privacy events.
