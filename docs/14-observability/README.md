---
title: Observability (metrics, logs, dashboards, alerts)
document_id: MED-OBS-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production (VPS) and local
validation_scope: configuration from the repository; containers observed on the VPS 2026-12-06; CI job validates the configuration
classification: public-sanitized
---

# Observability

Metrics, logs, dashboards and e-mail alerts for Mediane, on the VPS and on a developer machine.
Configuration lives in [`observability/`](../../observability/); the stacks are
[`docker/compose.observability.yaml`](../../docker/compose.observability.yaml) (local) and
[`deploy/compose.observability.yaml`](../../deploy/compose.observability.yaml) (production).

Observability is **operational** monitoring (availability, performance, alert e-mails). Security
detection and investigation is done by the SIEM ([../15-siem-and-soc/](../15-siem-and-soc/README.md)); both
receive the API and Caddy logs, through different paths.

```mermaid
flowchart LR
  API[NestJS API :9464/metrics] --> P[Prometheus]
  EXP[node-exporter, postgres-exporter] --> P
  BB[blackbox: web console and public API probes] --> P
  P --> AM[Alertmanager] --> MAIL[E-mail]
  P --> G[Grafana]
  DOCKER[Container logs via read-only socket proxy] --> AL[Alloy]
  J[systemd journal] --> AL
  AL --> L[Loki] --> G
```

## Components and versions (Repository)

Every image is pinned to an exact version **and** digest (`image:tag@sha256:…`) in both compose
files and in the CI job. A floating tag is never used.

| Component | Version | Production |
| --- | --- | --- |
| Prometheus | v3.16.0 | Yes (retention 15 days or 5 GB) |
| Alertmanager | v0.35.1 | Yes |
| Grafana | 13.3.2 | Yes, `127.0.0.1:3101` only |
| Loki | 3.7.11 | Yes (retention 7 days) |
| Grafana Alloy | v1.22.0 | Yes |
| node-exporter | v1.13.1 | Yes, on the gateway of the `hostmetrics` bridge only |
| postgres-exporter | v0.21.1 | Yes, read-only `pg_monitor` role, TLS to the managed database |
| blackbox-exporter | v0.29.1 | Yes |
| wollomatic/socket-proxy | 1.14.0 | Yes |
| redis_exporter, Mailpit | v1.99.0, v1.34.0 | Local only |

cAdvisor is deliberately not used: it needs the containerd socket to name containers, which grants
root-equivalent access to the host. Each service's own `process_*` metrics stand in for per-container
CPU and memory.

Observed on the VPS on 2026-12-06: containers `prometheus`, `alertmanager`, `grafana`, `loki`,
`alloy`, `blackbox`, `node-exporter`, `postgres-exporter` and `socket-proxy` running in the
`cabinguard` Compose project, `OBSERVABILITY_ENABLED=true`.

## Documents

| Document | Content |
| --- | --- |
| [metrics-and-alerts.md](metrics-and-alerts.md) | Metrics per service, label policy, dashboards, alert rules |
| [loki-and-alloy.md](loki-and-alloy.md) | Log pipeline, labels, retention, useful queries |

## Production deployment

- Nothing is exposed to the Internet. The stack runs on internal Docker networks; Grafana listens on
  `127.0.0.1:3101` and is opened through an SSH tunnel
  (`ssh -N -L 3101:127.0.0.1:3101 <admin-user>@<vps-public-ip>`). Keep local port 3101: Grafana loads
  its panel plugins from its configured root URL.
- `deploy/deploy.sh` writes the probe targets from `FRONTEND_URL` and `API_PUBLIC_URL`, creates or
  updates the read-only `mediane_monitor` database role, then starts the backend and the stack.
- The Prometheus, Alertmanager, Loki, Alloy and blackbox configurations are mounted file by file.
  A replaced file is a new inode that a running container never sees, so `deploy.sh` recreates those
  five services on every deployment.
- Memory limits cap the stack at about 2.2 GB (Prometheus 512m, Grafana 768m, Loki 384m, the others
  32–256m). The VPS has about 4 GB of RAM and no swap.
- node-exporter runs in the host network namespace and listens only on the gateway of the
  `hostmetrics` bridge; a dedicated UFW rule allows Prometheus to reach it (observed).
- One-time settings in `deploy/.env` (names only): `OBSERVABILITY_ENABLED`, `ALERT_EMAIL_TO`,
  `GRAFANA_ADMIN_PASSWORD`, `POSTGRES_MONITOR_PASSWORD`, `DOCKER_SOCKET_GID`, `SYSTEMD_JOURNAL_GID`.
  Alerts reuse the `MAIL_*` SMTP account. `deploy.sh` turns these values into Docker secret files in
  `deploy/secrets/` (mode 700, ignored by Git).

To disable: set `OBSERVABILITY_ENABLED=false`, stop the observability services (volumes are kept),
then run `deploy.sh`.

## Security properties

- The API's `/metrics` is served on a separate listener (port 9464) on the internal `monitoring`
  network only; Caddy answers 404 on `/metrics`.
- Alloy never sees the Docker socket: `socket-proxy` allows only the `GET` calls it needs, from the
  `alloy` container only. Alloy runs as an unprivileged user.
- postgres-exporter uses `mediane_monitor` (`pg_monitor`), never the owner role.
- Every container drops all capabilities, cannot gain privileges, and runs with a read-only root
  filesystem where the image allows it.
- No label carries a user ID, e-mail, IP address, serial number or medical value (a unit test enforces
  this for the API).

## Local stack

```bash
cd docker
# once: set GRAFANA_ADMIN_PASSWORD (and GRAFANA_ADMIN_USER) in docker/.env, see .env.example
docker compose -f compose.yaml -f compose.observability.yaml up -d
```

| Service | URL |
| --- | --- |
| Grafana | `http://127.0.0.1:3001` |
| Prometheus | `http://127.0.0.1:9090` |
| Alertmanager | `http://127.0.0.1:9093` |
| Mailpit (alert e-mails) | `http://127.0.0.1:8025` |
| Loki API / Alloy UI | `http://127.0.0.1:3100`, `http://127.0.0.1:12345` |

The applications run on the host and are scraped through `host.docker.internal`:

```bash
cd backend && LOG_FILE=../logs/api.log npm run start:dev                 # metrics on 127.0.0.1:9464
cd frontend/apps/web && METRICS_ENABLED=1 pnpm dev                       # /api/internal/metrics
cd "AI module/dashboard_ai_models" && MEDIANE_AI_LOG_FILE=../../logs/ai.log python run.py   # /metrics on :8000
```

## Not covered

- The AI runtime is not on the VPS; it is scraped only by a local stack on the machine that runs it.
- The production web console is probed from outside only; Vercel logs stay in Vercel.
- Per-container CPU and memory (no cAdvisor).
- ESP-NOW, UART and vehicle-bus traffic: no telemetry pipeline exists from the embedded units.

## Continuous validation

The **Observability configuration** CI job validates the Prometheus configuration and rules
(`promtool`, including rule unit tests), the rendered Alertmanager configuration, Loki, both Alloy
pipelines, the dashboards and both compose files, with the pinned images.
