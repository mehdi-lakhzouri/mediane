---
title: Metrics, dashboards and alert rules
document_id: MED-OBS-002
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production (VPS) and local
validation_scope: rule files parsed from the repository; promtool rule tests in CI (SIEM rules)
classification: public-sanitized
---

# Metrics, dashboards and alert rules

## Label policy

Labels are bounded enumerations. No user ID, e-mail, IP address, serial number, name, phone number or
medical value is ever a label. The unit test `app-metrics.spec.ts` fails if the API declares a label
named like a personal identifier. Investigations use the audit trail and the logs, which carry a
`request_id`.

## Scrape jobs (production)

`prometheus.prod.yml`: `prometheus`, `alertmanager`, `loki`, `alloy`, `grafana`, `node`, `postgres`,
`caddy`, `api`, `blackbox`, `probes`. There is no `ai` job in production: the AI runtime does not run
on the VPS.

## API metrics (`job="api"`)

Served on a separate listener (`METRICS_HOST`/`METRICS_PORT`, default `127.0.0.1:9464`; in production
on the internal network), never on the API port.

| Metric | Labels | Source |
| --- | --- | --- |
| `mediane_http_requests_total`, `mediane_http_request_duration_seconds` | method, route (template), status, channel | Express middleware |
| `mediane_http_errors_total` | status (401, 403, 429, 5xx), route, channel | Express middleware |
| `mediane_auth_login_attempts_total` | outcome, reason, channel | Audit trail |
| `mediane_auth_mfa_failures_total` | purpose | Audit trail |
| `mediane_auth_refresh_token_reuse_total` | — | Audit trail |
| `mediane_device_auth_failures_total` | reason (malformed, stale_timestamp, unknown_device, secret_unreadable, invalid_signature, nonce_replayed) | HMAC authenticator |
| `mediane_access_denied_total` | code | Exception filter |
| `mediane_devices`, `mediane_devices_paired`, `mediane_devices_online`, `mediane_devices_monitoring` | status | Database at scrape time (cached 15 s) |
| `mediane_medical_events_received_total`, `_duplicate_total`, `_rejected_total` | type, source, mode / reason | Event ingestion |
| `mediane_incidents_opened_total` | type, severity | Event ingestion |
| `mediane_emergency_notifications_total` | kind, recipient, channel, status | Emergency dispatcher |
| `mediane_emergency_notification_send_duration_seconds` | channel | Emergency dispatcher |
| `mediane_emergency_alert_delay_seconds` | kind | Escalation or resolution to last delivery attempt |
| `mediane_emergency_dispatch_total` | kind, outcome | Escalation service |
| `mediane_emergency_outbox_pending`, `mediane_emergency_outbox_oldest_pending_seconds` | kind | Database at scrape time |
| `mediane_push_enabled`, `mediane_push_attempts_total`, `mediane_push_results_total`, `mediane_push_provider_errors_total`, `mediane_push_provider_request_duration_seconds`, `mediane_push_dispatch_dropped_total`, `mediane_push_installations` | priority, outcome (accepted = FCM acceptance, not display), code, reason, status | Push dispatcher and database ([Firebase integration](../FIREBASE_INTEGRATION.md#observability)) |
| `mediane_security_log_enabled`, `mediane_security_events_written_total`, `mediane_security_events_dropped_total` | reason (dropped) | Security event log |

`channel` separates the clients: `web` (console, cookies), `mobile` (Flutter app, Bearer tokens),
`device` (signed cabin units). This is how the mobile app is observed without code in the app.

## AI runtime metrics (`job="ai"`, local only)

Measured around each model worker call: inference and model-load duration, predictions and
confidence histogram, detections per alarm episode, inference errors, integrity failures, worker up,
process CPU and memory, and `mediane_ai_model_info` (model, file, sha256, manifest version).

## Web console (local only)

Node.js runtime metrics and `mediane_web_request_errors_total`, exposed at `/api/internal/metrics`
only with `METRICS_ENABLED=1`. On Vercel there is no process to scrape: the blackbox exporter probes
the production URL (availability, response time per phase, TLS certificate).

## Dashboards

Provisioned from `observability/grafana/dashboards/` into the **Mediane** folder, read-only in
Grafana (edit, export the JSON, replace the file). Panel counts include rows.

| Dashboard (file) | Panels | Content |
| --- | --- | --- |
| Infrastructure (`infrastructure.json`) | 37 | Targets and probes, host resources, resources per service, container logs, PostgreSQL |
| VPS (`vps.json`) | 71 | CPU per mode and core, steal, load, PSI, memory breakdown, OOM kills, filesystems and inodes, 7-day disk forecast, disk and network, TCP states, conntrack, clock sync, journal errors, SSH attempts |
| Performance applicative (`application.json`) | 31 | API throughput, latency percentiles, 401/403/429/5xx, slowest routes, Node.js runtime, console probes, Caddy |
| Performance IA (`ai.json`) | 24 | Workers, model versions and hashes, inference time, predictions, detections, errors (local data only) |
| Cybersécurité (`security.json`) | 27 | Sign-ins, MFA, refresh-token reuse, HMAC failures, replays, denied access, model integrity |
| Communication d'urgence (`emergency.json`) | 32 | Outbox, notifications per channel, retries, delivery delay, events received and rejected, incidents, units online |

A counter that first appears with a value already above zero is not counted by `increase()` over the
period; it is counted from its next change on.

## Alert rules

Rules are in [`observability/prometheus/rules/`](../../observability/prometheus/rules/). Alertmanager sends
e-mails: critical alerts within about 10 s, repeated hourly; warnings grouped and repeated every 4 h,
with resolved notices. Locally they land in Mailpit. "—" in the *For* column means the alert fires on
the first evaluation that matches.

| Group | Alert | Condition (summary) | For | Severity |
| --- | --- | --- | --- | --- |
| Infrastructure | TargetDown | `up == 0` | 2m | critical |
| | ProbeFailed | blackbox probe fails | 3m | critical |
| | TlsCertificateExpiringSoon | certificate expires in < 14 days | 1h | warning |
| | HostDiskAlmostFull / HostDiskCritical | < 15 % / < 5 % free | 10m / 5m | warning / critical |
| | HostMemoryLow | < 10 % available | 5m | warning |
| | HostCpuSaturated | > 90 % busy | 15m | warning |
| | HostOomKill | any kernel OOM kill in 10 min | — | critical |
| | ServiceRestarting | > 2 restarts in 15 min | — | warning |
| | PostgresDown | `pg_up == 0` | 1m | critical |
| | PostgresConnectionsHigh | > 80 % of max connections | 10m | warning |
| | PostgresDeadlocks | any deadlock in 15 min | — | warning |
| Application | ApiHighServerErrorRate | > 5 % 5xx with traffic | 5m | critical |
| | ApiSlowResponses | p95 > 1 s | 10m | warning |
| | ApiEventLoopBlocked | event-loop lag p99 > 0.5 s | 5m | warning |
| | ApiRateLimitingSpike | > 100 responses 429 in 10 min | — | warning |
| Security | LoginFailureSpike | > 20 failed sign-ins in 10 min | — | warning |
| | MfaFailureSpike | > 10 MFA failures in 10 min | — | warning |
| | RefreshTokenReuseDetected | any reuse in 10 min | — | critical |
| | DeviceReplayDetected | any `nonce_replayed` in 10 min | — | critical |
| | DeviceSignatureFailures | > 10 invalid signature / unknown device / unreadable secret in 10 min | — | warning |
| | DeviceClockDrift | > 5 `stale_timestamp` in 30 min | — | warning |
| | AccessDeniedSpike | > 30 denials in 10 min | — | warning |
| Emergency | EmergencyNotificationFailed | any failed notification in 15 min | — | critical |
| | EmergencyDispatchFailing | any failed dispatch in 15 min | — | critical |
| | EmergencyOutboxStuck | oldest pending > 120 s | 1m | critical |
| | EmergencyDeliverySlow | p95 delivery delay > 60 s | — | warning |
| | MedicalEventsRejected | > 5 rejected events in 15 min | — | warning |
| SIEM | SecurityEventsDropped | any dropped security event | — | critical |
| | SecurityLogSilent | log enabled, no event in 6 h while the API serves traffic | 30m | warning |
| | SecurityLogDisabled | security log disabled | 1h | warning |
| | HostDiskWillFillIn24h | linear forecast of `/` reaches 0 within 24 h | 30m | warning |
| AI (local) | AiWorkerDown, AiInferenceErrors, AiInferenceSlow, AiModelIntegrityFailure | worker down; errors; p95 > 1 s; integrity failure | 1m / — / 10m / — | critical / warning / warning / critical |

The SIEM rules have unit tests (`observability/prometheus/tests/siem.test.yml`) run by
`promtool test rules` in CI. The other groups are syntax-checked only.

Security alerts in Prometheus are **volume** alerts on counters; they do not identify the source.
Per-source detection and correlation are done in the SIEM
([detection engineering](../15-siem-and-soc/detection-engineering.md)).
