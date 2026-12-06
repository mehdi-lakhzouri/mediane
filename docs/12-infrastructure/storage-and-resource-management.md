---
title: Storage and resource management on the VPS
document_id: MED-INF-003
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: limits from the repository; usage observed 2026-12-06
classification: public-sanitized
---

# Storage and resource management on the VPS

The VPS has 2 vCPU, 3.8 GiB of RAM, no swap and a 38 GB root filesystem shared by the OS, Docker
images, volumes and logs (44 % used on 2026-12-06). Every log and data store therefore has an explicit
bound.

## Memory

| Consumer | Limit |
| --- | --- |
| Prometheus | 512m |
| Grafana | 768m (about 250 MB of anonymous memory plus page cache) |
| Loki | 384m |
| Alloy | 256m |
| Exporters, Alertmanager, socket proxy | 32–64m each |
| Observability stack total | About 2.2 GB of limits, about 900 MB typically used |
| API, Caddy, Wazuh agent | **No limit** |

With no swap, a memory leak in the API would end in a kernel OOM kill (`HostOomKill` alert). A limit
on the API container is a recommended improvement ([risk register](../10-cybersecurity/risk-register.md)).

## Disk budgets

| Data | Bound | Mechanism |
| --- | --- | --- |
| Container stdout logs | 10 MB × 3 files per container | Docker `local` log driver |
| API security log | ≈ 70 MB worst case: 20 MB live + 20 MB not yet compressed + 13 × ~2 MB | logrotate every hour: `daily`, `maxsize 20M`, `rotate 14`, `maxage 14`, `compress` + `delaycompress`, rename + create (never copytruncate) |
| Caddy SIEM access log | ≈ 30 MB: 20 MB live + 10 compressed files | Caddy: `roll_size 20MiB`, `roll_keep 10`, `roll_keep_for 336h` |
| Prometheus | 15 days or 5 GB | TSDB retention |
| Loki | 7 days | Compactor retention |
| Wazuh agent | Its own queue and logs under `/var/ossec` | Agent defaults |
| Uploads | Unbounded (avatars, size-limited per upload) | — |

The rotation timer is `mediane-siem-logrotate.timer` (hourly, own state file in
`/var/lib/mediane/`), so the distribution's daily logrotate never touches the security log.

## Alerts that protect the host

`HostDiskAlmostFull` (< 15 % free), `HostDiskCritical` (< 5 %), `HostDiskWillFillIn24h` (linear
forecast), `HostMemoryLow` (< 10 % available), `HostOomKill`, `HostCpuSaturated`. See
[metrics-and-alerts.md](../14-observability/metrics-and-alerts.md).

## Image hygiene

Each release pulls new pinned images; old images are not pruned automatically. Check
`docker system df` before a release and prune unused images in a maintenance window, keeping the
digests noted as the rollback target.
