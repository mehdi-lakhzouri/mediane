---
title: Logs with Loki and Alloy
document_id: MED-OBS-003
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production (VPS) and local
validation_scope: pipeline configuration from the repository; Loki readiness and streams observed during the 2026-12-06 campaign
classification: public-sanitized
---

# Logs with Loki and Alloy

## Pipeline (production, `observability/alloy/prod.alloy`)

| Stage | Behaviour |
| --- | --- |
| Discovery | `discovery.docker` through `socket-proxy` (read-only `GET` calls, from the `alloy` container only) |
| Labels | `service` (Compose service), `container`, `compose_project`, `stream`, `level`; `environment="production"` on every line |
| API lines | Parsed as JSON; numeric Pino levels mapped to names; `request_id` kept as **structured metadata**, not a label (unbounded values) |
| Health checks | Successful `/api/v1/health` 200 lines are dropped (`drop_counter_reason="health_check"`) |
| Caddy lines | Parsed as JSON; level label |
| PostgreSQL lines | Level extracted by regex (applies only when the bundled database container runs) |
| Host journal | `loki.source.journal` on `/var/log/journal`, labels `job="systemd-journal"`, `service="host"`, unit, priority, syslog identifier |
| Output | `loki.write` to the internal Loki service |

The API's serializers remove secrets and personal data **before** writing (see
[../03-backend/README.md](../03-backend/README.md)); Alloy adds no redaction of its own. Caddy's
stdout log has the query string, invitation codes and file names removed by the `(sanitized-uri)`
snippet ([caddy-security-logs.md](../15-siem-and-soc/caddy-security-logs.md)); request headers stay in
stdout, with `Authorization` and `Cookie` redacted.

## Retention and limits (`observability/loki/loki.yml`)

- `retention_period: 168h` (7 days), `retention_enabled: true`, deletion delay 2 h.
- `max_query_lookback: 168h`.
- Memory limit 384m in production.

## Loki and the SIEM

Loki and Wazuh receive the API and Caddy logs through **separate paths**:

| | Loki | Wazuh |
| --- | --- | --- |
| API | Container stdout (Pino JSON, all levels) | `security.jsonl` (security events only) |
| Caddy | Container stdout (sanitized URI, redacted headers) | `access.jsonl` (second logger, no headers) |
| Retention | 7 days | Files on the VPS 14 days; manager per its own policy |
| Purpose | Operations and debugging | Security detection and investigation |

The `request_id` joins the three sources: an alert in Wazuh, the API log in Loki and the audit trail.

## Useful queries

```logql
{service="api", level=~"warn|error"}
{service="api"} | json | req_id="<request id>"
{service="caddy"} | json | status >= 500
{job="systemd-journal", unit="ssh.service"}
```

## Local pipeline

`observability/alloy/local.alloy` reads the same container logs plus the JSON log files that the
applications write into the repository's `logs/` directory when started with `LOG_FILE` (API) or
`MEDIANE_AI_LOG_FILE` (AI dashboard).
