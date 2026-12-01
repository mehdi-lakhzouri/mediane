# Observability: Prometheus, Grafana, Loki and Alloy

Metrics, logs, dashboards and e-mail alerts for Mediane, locally and on the VPS.
Configuration lives in [`observability/`](../observability); the stacks are
[`docker/compose.observability.yaml`](../docker/compose.observability.yaml) (local) and
[`deploy/compose.observability.yaml`](../deploy/compose.observability.yaml) (production).

```text
NestJS API ── :9464/metrics ─┐            Docker logs ── socket proxy (read-only) ─┐
Python AI ─── :8000/metrics ─┤            systemd journal (VPS) ───────────────────┤
Next.js (local) ─────────────┤                                                     ▼
node-exporter, postgres-exporter,         Prometheus ── rules ── Alertmanager ── e-mail       Alloy ──► Loki
redis-exporter (local), Caddy ───────────►     │                                                    │
blackbox (Vercel console, public API) ───┘     └──────────────────► Grafana ◄───────────────────────┘
```

## Versions

Every image is pinned to an exact version **and** digest (`image:tag@sha256:…`). A
floating tag (`latest`, `3`, `lts`) is never used. To upgrade, change the tag and the
digest together (`docker buildx imagetools inspect <image>:<tag>` prints the digest)
in both compose files and in `.github/workflows/ci.yml`.

| Component | Version |
|---|---|
| Prometheus | v3.16.0 |
| Alertmanager | v0.35.1 |
| Grafana | 13.3.2 |
| Loki | 3.7.11 |
| Grafana Alloy | v1.22.0 |
| node-exporter | v1.13.1 |
| postgres-exporter | v0.21.1 |
| redis_exporter (local only) | v1.99.0 |
| blackbox-exporter | v0.29.1 |
| wollomatic/socket-proxy | 1.14.0 |
| Mailpit (local only) | v1.34.0 |
| `prom-client` (API and web console) | 15.1.3 |
| `prometheus-client` / `psutil` (AI service) | 0.26.0 / 7.2.2 |

cAdvisor is deliberately not used: version 0.61 needs the containerd socket to name
containers, which grants root-equivalent access to the host. Each service's own
`process_*` metrics stand in for per-container CPU and memory.

## Local stack

```bash
cd docker
# once: add GRAFANA_ADMIN_PASSWORD (and GRAFANA_ADMIN_USER) to docker/.env, see .env.example
docker compose -f compose.yaml -f compose.observability.yaml up -d
```

| Service | URL |
|---|---|
| Grafana (dashboards, Explore) | http://127.0.0.1:3001 |
| Prometheus (targets, alerts) | http://127.0.0.1:9090 |
| Alertmanager | http://127.0.0.1:9093 |
| Mailpit (every alert e-mail lands here) | http://127.0.0.1:8025 |
| Loki API / Alloy UI | http://127.0.0.1:3100, http://127.0.0.1:12345 |

All ports bind to 127.0.0.1. The applications run on the host and are scraped
through `host.docker.internal`; start them with metrics and JSON log files enabled:

```bash
# API: metrics on 127.0.0.1:9464 by default; logs collected from ../logs/api.log
cd backend && LOG_FILE=../logs/api.log npm run start:dev

# Web console: metrics at /api/internal/metrics only with METRICS_ENABLED=1
cd frontend/apps/web && METRICS_ENABLED=1 pnpm dev

# AI dashboard: /metrics on 127.0.0.1:8000; logs collected from ../../logs/ai.log
cd "AI module/dashboard_ai_models" && MEDIANE_AI_LOG_FILE=../../logs/ai.log python run.py
```

The AI dashboard's **Play** sends detections to the API configured in
`.gateway/dashboard.json`. To exercise the AI metrics without sending anything, move
that file aside first; the synthetic scenarios then play locally only.

Stop the stack with `docker compose -f compose.yaml -f compose.observability.yaml down`
(add `-v` to also delete the collected metrics and logs).

## What is measured

Labels are bounded enumerations. No user id, e-mail, IP address, serial number or
medical value of a person is ever a label (a unit test enforces this for the API).
Investigations use the admin audit log and the logs, which carry a `request_id`.

### NestJS API (`job="api"`)

Metrics are served by a separate HTTP listener (`METRICS_HOST`, `METRICS_PORT`,
default `127.0.0.1:9464`), never by the API port; Caddy also answers 404 on `/metrics`.

| Metric | Labels | Source |
|---|---|---|
| `mediane_http_requests_total`, `mediane_http_request_duration_seconds` | method, route (template), status, channel | Express middleware |
| `mediane_http_errors_total` | status (401, 403, 429, 5xx), route, channel | Express middleware |
| `mediane_auth_login_attempts_total` | outcome, reason, channel | audit trail |
| `mediane_auth_mfa_failures_total` | purpose | audit trail |
| `mediane_auth_refresh_token_reuse_total` | | audit trail |
| `mediane_device_auth_failures_total` | reason: malformed, stale_timestamp, unknown_device, secret_unreadable, invalid_signature, nonce_replayed | HMAC authenticator |
| `mediane_access_denied_total` | code (public error code of the 403) | exception filter |
| `mediane_devices`, `mediane_devices_paired`, `mediane_devices_online`, `mediane_devices_monitoring` | status | database, at scrape time (cached 15 s) |
| `mediane_medical_events_received_total` / `_duplicate_total` / `_rejected_total` | type, source, mode / reason | event ingestion, AI gateway |
| `mediane_incidents_opened_total` | type, severity | event ingestion |
| `mediane_emergency_notifications_total` | kind, recipient, channel, status | emergency dispatcher |
| `mediane_emergency_notification_send_duration_seconds` | channel | emergency dispatcher |
| `mediane_emergency_alert_delay_seconds` | kind | escalation or resolution to last delivery attempt |
| `mediane_emergency_dispatch_total` | kind, outcome (failed = retried after the lease) | escalation service |
| `mediane_emergency_outbox_pending`, `mediane_emergency_outbox_oldest_pending_seconds` | kind | database, at scrape time |

`channel` tells the clients apart: `web` (console, cookies), `mobile` (Flutter app,
Bearer tokens and its sign-in routes), `device` (signed cabin units). This is how the
Flutter app is observed, without code in the app.

### Python AI service (`job="ai"`)

Measured in the server process around each model worker call (`server/observability.py`).

| Metric | Labels |
|---|---|
| `mediane_ai_inference_duration_seconds` (compute time reported by the worker) | model |
| `mediane_ai_model_load_duration_seconds` | model |
| `mediane_ai_predictions_total`, `mediane_ai_confidence_score` (histogram 0..1) | model |
| `mediane_ai_detections_total` (one per alarm episode) | model, event |
| `mediane_ai_inference_errors_total`, `mediane_ai_integrity_failures_total` | model |
| `mediane_ai_worker_up` | model |
| `mediane_ai_process_cpu_seconds_total`, `mediane_ai_process_resident_memory_bytes` | process (server, Cardiac, Seizure, Stroke) |
| `mediane_ai_model_info` (value 1) | model, file, sha256, manifest_version |

### Next.js console (`job="web"`, local only)

Node.js runtime metrics and `mediane_web_request_errors_total`. On Vercel there is no
process to scrape: the blackbox exporter probes the production URL (availability,
response time per phase, TLS certificate).

### Logs (Loki)

Alloy collects every container's output (through the read-only Docker API proxy) and,
on the VPS, the systemd journal. Labels: `service`, `container`, `level`,
`environment`; the API's `request_id` is structured metadata. Successful health checks
are dropped. Retention: 7 days.

Useful queries in Grafana Explore:

```logql
{service="api", level=~"warn|error"}
{service="api"} | json | req_id="<request id from an API error>"
{service="caddy"} | json | status >= 500
{job="systemd-journal", unit="ssh.service"}
```

## Dashboards

Provisioned from `observability/grafana/dashboards/` into the **Mediane** folder
(read-only in Grafana: edit, export the JSON, replace the file).

| Dashboard | Content |
|---|---|
| Infrastructure | targets and probes, host CPU / memory / disk / network, resources per service, container logs, PostgreSQL, Redis |
| VPS | the server in depth: CPU per mode and core, steal, load, PSI pressure (CPU, memory, I/O), memory breakdown, OOM kills, filesystems and inodes, 7-day disk forecast, disk throughput / IOPS / latency, network and Docker bridges, TCP states, retransmissions, conntrack, processes, clock sync, journal errors and SSH attempts |
| Performance applicative | API throughput, latency percentiles, 401/403/429/5xx, slowest routes, Node.js runtime, console probes, Caddy |
| Performance IA | workers, model versions and hashes, load and inference time, predictions, detections, score distribution, errors, CPU/RAM |
| Cybersécurité | sign-ins, MFA, refresh-token reuse, HMAC failures, replays, denied access, model integrity |
| Communication d'urgence | outbox, notifications per channel, retries, delivery delay, events received and rejected, incidents, units online |

A counter that first appears with a value already above zero is not counted by
`increase()` over the period; it is counted from its next change on.

## Alerts

Rules: [`observability/prometheus/rules/`](../observability/prometheus/rules). Alertmanager
sends e-mails (critical: within 10 s, repeated hourly; warnings: grouped, repeated every
4 h, resolved notices included). Locally they land in Mailpit.

| Group | Alerts |
|---|---|
| Infrastructure | TargetDown, ProbeFailed, TlsCertificateExpiringSoon, HostDiskAlmostFull/Critical, HostMemoryLow, HostCpuSaturated, HostOomKill, ServiceRestarting, PostgresDown, PostgresConnectionsHigh, PostgresDeadlocks |
| Application | ApiHighServerErrorRate, ApiSlowResponses, ApiEventLoopBlocked, ApiRateLimitingSpike |
| Security | LoginFailureSpike, MfaFailureSpike, RefreshTokenReuseDetected, DeviceReplayDetected, DeviceSignatureFailures, DeviceClockDrift, AccessDeniedSpike |
| Emergency | EmergencyNotificationFailed, EmergencyDispatchFailing, EmergencyOutboxStuck, EmergencyDeliverySlow, MedicalEventsRejected |
| AI | AiWorkerDown, AiInferenceErrors, AiInferenceSlow, AiModelIntegrityFailure |

## Production (VPS)

Nothing is exposed to the Internet. The stack runs on an internal Docker network;
Grafana listens on `127.0.0.1:3101` and is opened through an SSH tunnel.
Memory limits cap the stack at ~2.2 GB, typically ~900 MB in use (the VPS has 4 GB
and no swap). Grafana alone needs ~250 MB plus page cache: keep its limit at 768m.
Retention: Prometheus 15 days or 5 GB, Loki 7 days.

### One-time setup

1. In `deploy/.env` (see `production.env.example`): `OBSERVABILITY_ENABLED=true`,
   `ALERT_EMAIL_TO`, `GRAFANA_ADMIN_PASSWORD` (`openssl rand -base64 24`),
   `POSTGRES_MONITOR_PASSWORD` (`openssl rand -hex 32`), `DOCKER_SOCKET_GID`
   (`stat -c %g /var/run/docker.sock`) and `SYSTEMD_JOURNAL_GID`
   (`getent group systemd-journal`). Alerts reuse the `MAIL_*` SMTP account.
2. Allow Prometheus to reach node-exporter. node-exporter runs in the host network
   (true host network statistics) and listens only on the gateway of the
   `hostmetrics` bridge; UFW blocks it until this rule exists:

   ```bash
   sudo ufw allow in on br-mediane-host from 172.30.92.0/28 to 172.30.92.1 port 9100 proto tcp comment 'Prometheus to node-exporter'
   ```

### Deploy and open

```bash
cd /opt/mediane && bash deploy/deploy.sh
```

`deploy.sh` writes the probe targets from `FRONTEND_URL` and `API_PUBLIC_URL`, creates
or updates the read-only `mediane_monitor` PostgreSQL role (`pg_monitor`), then starts
the backend and the stack. From your computer:

```bash
ssh -N -L 3101:127.0.0.1:3101 ubuntu@197.5.133.38
# then open http://127.0.0.1:3101 and sign in with GRAFANA_ADMIN_USER / GRAFANA_ADMIN_PASSWORD
ssh ubuntu@197.5.133.38 cat /opt/mediane/deploy/secrets/grafana_admin_password
```

Keep the same local port (3101): Grafana loads its panel plugins from
`GF_SERVER_ROOT_URL` (`http://127.0.0.1:3101`); opened on another port, every panel
shows "Error loading: stat".

Grafana applies `GRAFANA_ADMIN_PASSWORD` only when its database is created. To change
it later: `docker compose ... exec grafana grafana cli admin reset-admin-password '<new>'`,
then update `.env`. Compose does not notice a changed secret file: after changing a
password in `.env`, run `deploy.sh`, then
`docker compose -f compose.prod.yaml -f compose.observability.yaml --env-file .env up -d --force-recreate <service>`.

Check that every target is up (Grafana, Infrastructure dashboard, "Cibles en panne" = 0)
and send a test alert:

```bash
cd /opt/mediane/deploy
docker compose -f compose.prod.yaml -f compose.observability.yaml --env-file .env \
  exec alertmanager amtool alert add MedianeTestAlert severity=warning \
  --annotation=summary="Test alert" --alertmanager.url=http://127.0.0.1:9093
```

### AI service

With `AI_ENABLED=true` (and `AI_IMAGE`), `deploy.sh` adds
[`deploy/compose.ai.yaml`](../deploy/compose.ai.yaml) and writes
`monitoring-targets/ai.yml`, so Prometheus scrapes `ai:8000` only while the service
is deployed. The research console is on the VPS loopback:

```bash
ssh -N -L 8100:127.0.0.1:8100 ubuntu@197.5.133.38   # then http://127.0.0.1:8100
```

Press **Play** there to run the scenarios; the AI dashboard fills with inference,
scores and detections. The image is built from `AI module/dashboard_ai_models/Dockerfile`
and published by the Containers workflow as `cabinguard-ai`.

### Configuration changes

The Prometheus, Alertmanager, Loki, Alloy and blackbox configurations are mounted
file by file. A replaced file is a new inode that a running container never sees,
so `deploy.sh` recreates those five services on every deployment. After copying a
configuration by hand, recreate the service the same way (`up -d --force-recreate`).

### SSH protection

fail2ban bans SSH brute-force sources (`/etc/fail2ban/jail.d/mediane-sshd.local`:
5 failures in 10 minutes, 1 hour ban, doubling for repeat offenders, at most a week).
Ubuntu 24.04 runs OpenSSH as `ssh.service`; the jail's `journalmatch` says so.
`sudo fail2ban-client status sshd` lists the banned addresses.

### Security notes

- `/metrics` of the API is on port 9464, on the internal `monitoring` network only.
- Alloy never sees the Docker socket: `socket-proxy` allows only the `GET` calls it
  needs, from the `alloy` container only. Alloy runs as its own unprivileged user.
- postgres-exporter uses `mediane_monitor` (pg_monitor), never the owner role.
- Every container drops all capabilities, cannot gain privileges, and runs with a
  read-only root filesystem where the image allows it.
- Secrets reach the containers as Docker secret files that `deploy.sh` writes from
  `deploy/.env` into `deploy/secrets/` (directory mode 700, ignored by Git).

### Disable

Set `OBSERVABILITY_ENABLED=false`, then stop the stack (volumes are kept):

```bash
cd /opt/mediane/deploy
docker compose -f compose.prod.yaml -f compose.observability.yaml --env-file .env \
  stop prometheus alertmanager grafana loki alloy socket-proxy node-exporter postgres-exporter blackbox-exporter
bash deploy.sh
```

## Not covered yet

- The AI service runs on simulated signals in production: its image holds no
  dataset (NeuroFace is licensed) and no gateway configuration, so its detections
  are never sent to the API ("Détections des boîtiers stockées" stays empty).
- The production web console is only probed from outside; Vercel's own logs and
  analytics stay in Vercel (a log drain to Loki needs a Pro plan).
- Per-container CPU and memory (no cAdvisor, see above).
- IoT, UART, CAN and ESP32 sources: the gateway can later push to Alloy.

## CI

The **Observability configuration** job (`.github/workflows/ci.yml`) validates the
Prometheus configurations and rules, the rendered Alertmanager configuration, Loki,
both Alloy pipelines, the dashboards and both compose files, with the pinned images.
