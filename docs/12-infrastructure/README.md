---
title: Infrastructure
document_id: MED-INF-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: VPS and SOC VM observed read-only on 2026-12-06; Compose files from the repository
classification: public-sanitized
---

# Infrastructure

## Environments

| Environment | Hosting | Runs |
| --- | --- | --- |
| Production backend | One Ubuntu VPS (`<prod-node>`) | Caddy, NestJS API, observability stack, Wazuh agent |
| Production database | Supabase (managed PostgreSQL) | Application data |
| Production console | Vercel | Next.js web console and download page |
| SOC | Ubuntu VM under VMware Workstation on a team workstation (`<soc-node>`) | Wazuh manager, indexer, dashboard |
| Cabin unit (demonstration) | A team laptop | Python AI dashboard and signed gateway ([../08-ai/](../08-ai/README.md)) |
| Embedded | Two ESP32 boards (sensor ECU, drive ECU) | Firmware in `firmware/` ([../07-iot-and-vehicle/](../07-iot-and-vehicle/README.md)) |
| Development | Developer machines | `docker/compose.yaml` (PostgreSQL, Redis, Mailpit, optional observability) |

```mermaid
flowchart TB
  subgraph Internet
    USERS[Browsers, mobile apps, cabin gateway]
    VERCEL[Vercel console]
    SUPA[(Supabase)]
  end
  subgraph VPS["Production VPS"]
    CADDY[Caddy :80/:443]
    API[API]
    OBS[Observability stack]
    AGENT[Wazuh agent]
  end
  subgraph SOC["SOC VM"]
    MGR[Wazuh manager :1514 tailnet only]
    IDX[Indexer]
    DASH[Dashboard 127.0.0.1:443]
  end
  USERS --> CADDY
  USERS --> VERCEL --> CADDY
  CADDY --> API --> SUPA
  AGENT -->|Tailscale| MGR --> IDX --> DASH
```

## Production VPS (Observed 2026-12-06)

| Item | Value |
| --- | --- |
| OS | Ubuntu 24.04.5 LTS, kernel 6.8.0-147 |
| Resources | 2 vCPU, 3.8 GiB RAM, **no swap**, 38 GB root filesystem (44 % used) |
| Container runtime | Docker 29.10.0, Compose v5.7.1, no `daemon.json` (defaults) |
| Firewall | UFW active, default deny incoming; 22/tcp `LIMIT`, 80 and 443 allowed, one rule for Prometheus → node-exporter on the `hostmetrics` bridge |
| SSH | Key-only (`passwordauthentication no`); `permitrootlogin without-password`; `x11forwarding yes`; `maxauthtries 6` |
| Brute-force protection | fail2ban jail `sshd`: 5 failures / 600 s → 3,600 s ban |
| MAC | AppArmor, 118 profiles loaded |
| Updates | Unattended upgrades enabled |
| Overlay network | Tailscale 1.106.3 |
| Security agent | Wazuh agent 4.14 ([../15-siem-and-soc/wazuh-agent-deployment.md](../15-siem-and-soc/wazuh-agent-deployment.md)) |
| TLS | Let's Encrypt certificate obtained by Caddy, TLS 1.3 observed, valid until 2027-02-15 |

## Containers (Repository, Observed)

Compose project `cabinguard`: [`deploy/compose.prod.yaml`](../../deploy/compose.prod.yaml), plus
[`compose.observability.yaml`](../../deploy/compose.observability.yaml) and
[`compose.siem.yaml`](../../deploy/compose.siem.yaml) when enabled.

| Service | Image | Hardening | Networks | Published ports |
| --- | --- | --- | --- | --- |
| `caddy` | `caddy:2.11` pinned by digest | `cap_drop ALL` + `NET_BIND_SERVICE`, `no-new-privileges` | `edge` (+ `monitoring`) | 80, 443 |
| `api` | `cabinguard-backend:sha-<sha>@sha256:…` (distroless, uid 65532) | Read-only root, `/tmp` tmpfs, `cap_drop ALL`, `no-new-privileges`, **no memory limit** | `edge`, `data` (+ `monitoring`) | none |
| `migrate` | `cabinguard-migrate:sha-<sha>@sha256:…` (one-shot, profile `migrate`) | `cap_drop ALL`, `no-new-privileges` | `edge`, `data` | none |
| `postgres` | `postgres:18.6` (profile `local-db`, not running in production) | `no-new-privileges` | `data` | none |
| Observability services | Pinned by digest ([../14-observability/](../14-observability/README.md)) | Read-only root, `cap_drop ALL`, memory limits | `monitoring`, `hostmetrics`, `observability-egress` | Grafana `127.0.0.1:3101` only |

All services use the Docker `local` log driver (10 MB × 3 files).

### Docker networks

| Network | Internal | Purpose |
| --- | --- | --- |
| `edge` | No | Caddy ↔ API, and outbound traffic of the API (database, e-mail, SMS) |
| `data` | Yes | API ↔ bundled PostgreSQL (unused while the database is external) |
| `monitoring` | Yes (bridge `br-mediane-mon`) | Scraping and log collection |
| `hostmetrics` | No (bridge `br-mediane-host`, fixed /28 subnet) | Prometheus → node-exporter on the host |
| `observability-egress` | No | Probes, alert e-mails, exporter connection to the managed database |

### Volumes

`postgres-data` (rollback copy of the former bundled database), `uploads` (avatars), `caddy-data` and
`caddy-config` (certificates and ACME state), plus the observability data volumes.

## Documents

| Document | Content |
| --- | --- |
| [tailscale-architecture.md](tailscale-architecture.md) | Private link between the VPS and the SOC |
| [storage-and-resource-management.md](storage-and-resource-management.md) | Disk, memory and log budgets on the VPS |

Hardening findings (root login by key, X11 forwarding, no memory limit on the API, no swap) are
tracked in the [risk register](../10-cybersecurity/risk-register.md).
