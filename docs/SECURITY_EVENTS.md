# Security events for the SIEM (Wazuh)

The API writes security events to a separate **JSON Lines** file, read by
the Wazuh agent with its native JSON decoder. This log is added next to the
Pino stdout logs (Docker `local` → Alloy → Loki → Grafana), which do not
change.

- **Enabling it.** Set `SECURITY_LOG_FILE` to an absolute path. In
  production, `SIEM_ENABLED=true` in `deploy/.env` sets it to
  `/var/log/mediane/api/security.jsonl` and bind-mounts that directory
  (`deploy/compose.siem.yaml`, procedure in [SIEM_DEPLOYMENT.md](SIEM_DEPLOYMENT.md)).
  While it is unset, nothing is written, no SIGHUP handler is installed and
  `mediane_security_log_enabled` is 0.
- **Wazuh.** Collection fragment, JSON schema, generated catalog and samples:
  [`deploy/wazuh/`](../deploy/wazuh/README.md).
- **Code.** `backend/src/infrastructure/security-events/`, with the audit
  mapping in `backend/src/modules/audit/application/audit-security-event.ts`.
- **Schema.** `mediane.security/1`. Bump the version on any breaking change,
  and update the Wazuh rules at the same time.

## Record

```json
{"schema":"mediane.security/1","@timestamp":"2026-12-03T17:17:08.648Z","service":"mediane-api",
 "event":{"action":"iot.replay_detected","category":"iot","outcome":"failure","severity":"high","reason":"nonce_replayed"},
 "request_id":"0ee99cbb-…","source":{"ip":"203.0.113.7"},"actor":{"type":"ANONYMOUS"},
 "device":{"id":"01a23ce8-…","credential":"UNIT"},
 "http":{"method":"POST","route":"/api/v1/device/heartbeat","status":401}}
```

`toSecurityEventRecord` builds each record field by field from a whitelist.
It never spreads an object. A value that fails validation is dropped, never
copied.

| Field | Content | Validation |
| --- | --- | --- |
| `event.action` | `<category>.<name>` | `^[a-z][a-z_]{0,23}\.[a-z][a-z0-9_]{0,63}$`, otherwise `unknown.invalid_action` |
| `event.category`, `severity`, `outcome` | Closed enums | Anything else falls back to `unknown` / `info` / `success` |
| `event.reason` | Normalized error code (`invalid_password`, `nonce_replayed`, `forbidden`…) | Lower snake case of at most 48 characters, otherwise `unspecified` |
| `request_id` | Correlates with the Pino logs and the audit trail | `^[A-Za-z0-9._-]{1,64}$` |
| `source.ip` | Client address, as resolved by `trust proxy` | `net.isIP`; `::ffff:` is removed |
| `actor`, `target`, `device` | Type plus opaque **UUID** | Any id that is not a UUID is dropped |
| `http.route` | Route **template** (`/admin/users/:userId`), never the URL or the query string | `^/[A-Za-z0-9/:_.-]{0,199}$`; routes that matched nothing are omitted |
| `channel` | `web` / `mobile` | Closed enum |
| `data.category`, `data.scope`, `data.count` | Kind of sensitive data, whose data it is, rows returned or purged | Closed enums; `count` an integer from 0 to 1,000,000 |

The following never appear in a record: request or response bodies, medical
payloads, signatures, nonces, secrets, tokens, cookies, headers, user agents,
e-mail addresses, names, serial numbers and GPS coordinates. The unit tests
and the e2e test (`backend/test/security-events.e2e-spec.ts`) check this
against real values.

## Catalog

**Edge events** (`REQUEST_SECURITY_EVENTS`):

| Action | Category | Severity | Written by |
| --- | --- | --- | --- |
| `iot.auth_failed` | iot | medium | DeviceAuthGuard, with reason `malformed`, `stale_timestamp`, `unknown_device`, `secret_unreadable` or `invalid_signature` |
| `iot.replay_detected` | iot | high | DeviceAuthGuard, when the nonce was already used |
| `iot.insecure_transport` | iot | medium | DeviceAuthGuard, for plain HTTP in production |
| `iot.address_locked_out` | rate_limit | medium | DeviceAuthGuard, when an address is locked out after repeated bad signatures |
| `iot.quota_exceeded` | rate_limit | low | DeviceAuthGuard, when a unit or car goes over its quota |
| `http.rate_limited` | rate_limit | low | AllExceptionsFilter, for any other 429 |
| `http.access_denied` | access | low | AllExceptionsFilter, for 403 (role, account state, ownership) |
| `http.csrf_rejected` | access | medium | AllExceptionsFilter, for 403 `CSRF_VALIDATION_FAILED` |

**Audit events.** Every `AuditAction` (IAM, sessions, MFA, families,
devices, incidents, SOS, car commands) is mirrored as
`<category>.<action>`, for example `security.login_failed`,
`security.refresh_token_reuse_detected`, `security.mfa_verification_failed`,
`device.device_secret_rotated` or `safety.sos_triggered`.

The severity of each action is set in `AUDIT_EVENT_SEVERITY`. It is an
exhaustive `Record`, so a new audit action does not compile until it is
classified. The only metadata read are `reason` and `channel`.

**Sensitive data events** (`privacy.*`, see below):
`privacy.medical_data_read`, `privacy.medical_data_written` (info),
`privacy.medical_data_deleted` (medium), `privacy.medical_data_purged`
(info, retention job) and `privacy.medical_data_exported` (medium,
reserved: no export endpoint exists). A refused attempt is written with
`outcome: failure` and at least `low`.

The exhaustive list of actions, reasons and severities is generated from
the code into [`deploy/wazuh/CATALOG.md`](../deploy/wazuh/CATALOG.md).

## Guarantees

- **Failures are written at once, successes only after the commit.**
  `AuditService` writes the audit row inside the business transaction, as
  before.
  - A **failure** (failed sign-in, MFA error, refresh-token reuse…) is
    written to the SIEM file immediately, before the audit row. A rollback
    of the business transaction, or a failure of the audit insert itself,
    cannot erase it. Many failures are exactly what makes the transaction
    roll back.
  - A **success** goes through `UnitOfWork.afterCommit`. It is written only
    once the outermost Prisma transaction has committed, so a rolled-back
    change never looks like it happened. Outside a transaction, it is
    written right after the row.
- **No double emission.** The device guard marks the request it reports
  (`markSecurityEventReported`), and the exception filter skips marked
  requests. Audit events and edge events cover separate facts: a failed
  sign-in is audited as a 401, while the filter reports only 403 and 429.
- **Never blocking.** `SecurityLogger.emit` never throws. When a write
  fails, the logger reopens the file and retries once. If that also fails,
  the line is dropped and `mediane_security_events_dropped_total{reason}` is
  incremented, with at most one warning per minute on stdout. That warning
  carries the error code only, never the event.
- **Metrics.** Three series are exposed:
  - `mediane_security_events_written_total{category,outcome}`
  - `mediane_security_events_dropped_total{reason="write_failed"|"invalid_event"}`,
    exported at 0 from startup. Without that, `increase()` would not see the
    first drop, because the series would appear directly at 1.
  - `mediane_security_log_enabled` (1 when `SECURITY_LOG_FILE` is set)

  The alerts are in `observability/prometheus/rules/siem.yml`, tested by
  `observability/prometheus/tests/siem.test.yml`:
  - `SecurityEventsDropped` (critical) fires on the first dropped event;
  - `SecurityLogSilent` fires when the log is enabled but wrote nothing in
    6 hours of real traffic;
  - `SecurityLogDisabled` fires when the log stays disabled for an hour;
  - `HostDiskWillFillIn24h` fires when the root disk trend predicts it
    will fill within 24 hours.

## Source IP behind Caddy

`TRUST_PROXY=1` (production): Express trusts exactly one hop, Caddy. Caddy
does not trust client `X-Forwarded-For` headers (no `trusted_proxies`), and
it appends the address it received the connection from. `source.ip` is
therefore the rightmost entry: a client cannot spoof it. The e2e test sends
`X-Forwarded-For: 198.51.100.66, 203.0.113.50` and checks that
`203.0.113.50` is recorded and the forged address appears nowhere.

Caveat: if Docker's userland proxy handles a connection (IPv6 without
`ip6tables`), Caddy sees the bridge gateway, not the client. Check
`request.remote_ip` in the Caddy access log after enabling it.

## Sensitive data access (`privacy.*`)

`@SensitiveDataAccess({ action, category, scope, target? })` on a controller
method is read by `SensitiveDataAccessInterceptor`, a global interceptor:

- On success, it writes one event after the handler returned, with the
  record id (`target`, from a route parameter) or, for a list, the number
  of rows (`data.count`). It never writes the content.
- On error, it writes a failure with the HTTP status and the error code as
  `reason` (for example `incident_not_found` for a 404 on someone else's
  incident). It also marks the request, so that the exception filter does
  not write the same refusal a second time.
- It does nothing while the security log is disabled.

| Route | `data.category` | `data.scope` | Action |
| --- | --- | --- | --- |
| `GET /safety/events`, `/safety/events/:eventId` | medical_event | self | read |
| `GET /safety/incidents`, `/active`, `/:incidentId` | incident | self | read |
| `POST /safety/incidents/:incidentId/acknowledge` | incident | self | written |
| `POST /safety/sos` | medical_event | self | written |
| `GET /families/mine/incidents` | incident | family | read |
| `GET /admin/incidents`, `/admin/incidents/:incidentId` | incident | admin | read |
| `GET /admin/users`, `/admin/users/:userId` | user_record | admin | read |
| `POST /device/events` | medical_event | device | written |
| `POST /device/acknowledge` | incident | device | written |
| `POST /device/ai/events` | medical_event | device | written |
| `GET /mobile/dashboard` | medical_event | self | read |
| `GET /mobile/car` | vehicle_status | self | read |
| `GET /profile`, `PUT /profile` | personal_profile | self | read, written |
| `SafetyRetentionService` (job) | medical_event, location, incident | system | purged, with the row count |

Not instrumented, on purpose:

- `GET /admin/incidents/stats` returns aggregates only;
- account deletion is already the audit event `account.user_hard_deleted`;
- `/mobile/bootstrap`, the car and AI heartbeats and avatars carry no
  medical data;
- `GET /admin/families/:familyId` and `GET /device/car` are left for a
  later pass.

## Rotation

Each line is one synchronous `write(2)` on an `O_APPEND` descriptor. Lines
therefore never interleave, and a reader never sees half a line.

Rotation renames the file and creates a new one, **never `copytruncate`**
(`deploy/siem/logrotate-siem.conf`, run hourly by a systemd timer that
`deploy/siem/prepare-host.sh` installs). Within one second of a write, the
writer notices that the path points to a new inode and reopens it. Lines
written in between go to the renamed file, which `delaycompress` keeps
uncompressed for Wazuh. While the path is missing (between the rename and
the `create`), the writer stays on the renamed file. It never creates the
file itself, which avoids racing logrotate. To reopen at once, run
`docker kill --signal=HUP cabinguard-api-1`. The API handles SIGHUP only while
the log is enabled, and Nest's shutdown hooks are limited to SIGTERM and
SIGINT (`configure-app.ts`). Nest's default list includes SIGHUP, and with it
a HUP stopped the API (exit 0, no Docker restart after a manual signal).
Never send SIGHUP while the log is disabled: Node's default action ends the
process.

Tested with real logrotate 3.22.0 and the compiled writer running as
65532: 60,000 lines across 6 rotations, none missing, none duplicated,
none truncated. See [SIEM_DEPLOYMENT.md](SIEM_DEPLOYMENT.md).

## Tests

- Unit: `src/infrastructure/security-events/*.spec.ts`, `audit.service.spec.ts`
  (immediate failure, success after commit), `all-exceptions.filter.spec.ts`,
  `safety-retention.service.spec.ts`.
- e2e: `test/security-events.e2e-spec.ts` covers a real application, a real
  file, sign-in, IoT, 403/429, privacy, trust proxy, and the absence of
  secrets.
- `test/siem/siem-artifacts.e2e-spec.ts` checks that `deploy/wazuh` matches
  the code, that the samples match the schema, and that they contain no
  personal data.

**Skipped e2e test.** `test/safety.e2e-spec.ts` (around line 1157) is
`it.skip` unless `AI_GATEWAY_PYTHON` points to a Python interpreter that has
the AI gateway models installed. The test starts the real Python gateway
against the API. CI does not install those models and their ML dependencies, so
the test is skipped there. The SIEM part of that path (`POST /device/ai/events`,
`privacy.medical_data_written`, scope `device`) is covered without Python
by the interceptor unit tests. To run it locally:
`AI_GATEWAY_PYTHON=/path/to/venv/bin/python npm run test:e2e -- safety`.
