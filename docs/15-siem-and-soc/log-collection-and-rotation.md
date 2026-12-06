---
title: SIEM log collection, permissions and rotation
document_id: MED-SIEM-005
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: laboratory (rotation under load), production (first rotations)
classification: public-sanitized
---

# SIEM log collection, permissions and rotation

## Host files

| Host file | Writer | Rotation | Wazuh label |
| --- | --- | --- | --- |
| `/var/log/mediane/api/security.jsonl` | API, uid 65532, distroless | logrotate, hourly systemd timer, rename + create | `mediane_stream=api-security` |
| `/var/log/mediane/caddy/access.jsonl` | Caddy 2.11 | Caddy itself (`roll_size`), rename + gzip | `mediane_stream=caddy-access` |

## Permissions (Repository: `deploy/siem/prepare-host.sh`; Observed 2026-12-06)

```text
/var/log/mediane                     root:root    0755
/var/log/mediane/api                 root:65532   0750   API: append only, cannot create, rename or delete
/var/log/mediane/api/security.jsonl  65532:65532  0640   pre-created; logrotate keeps the owner
/var/log/mediane/caddy               root:root    0750   Caddy runs as root in its container
/var/log/mediane/caddy/access.jsonl  root:root    0640   mode set in the Caddy snippet
```

The Wazuh agent reads as root. No other host user can read these files. In a test container with the
same layout, uid 65532 could not create a file in its directory (Historical).

## Enabling (production procedure)

[`deploy/siem/prepare-host.sh`](../../deploy/siem/prepare-host.sh) (run once with `sudo`) creates the
directories and the pre-created file, installs `/etc/mediane/logrotate-siem.conf`, and installs and
starts `mediane-siem-logrotate.timer`. It does not touch FIM, Active Response, UFW or SSH. Then
`SIEM_ENABLED=true` in `deploy/.env` and `deploy/deploy.sh`: Compose recreates `api` and `caddy` with
the new mounts and environment. The rehearsal measured about 10 s of unavailability (9.7 s); the
production deployment of 2026-12-05 measured 7.1 s (Historical).

[`deploy/siem/preflight.sh`](../../deploy/siem/preflight.sh) checks the host read-only before
deployment (containers healthy, timer, agent, SSH configuration, Prometheus rules). Its test harness
reported 16/16 checks in the healthy scenario, a non-zero exit in the unhealthy scenario, 0 secret
occurrences and no mutating command (Historical, 2026-12-05).

## Rotation of the API log

`/etc/mediane/logrotate-siem.conf` (Observed, identical to
[`deploy/siem/logrotate-siem.conf`](../../deploy/siem/logrotate-siem.conf)):

```text
/var/log/mediane/api/security.jsonl {
    daily
    maxsize 20M
    maxage 14
    rotate 14
    dateext
    dateformat -%Y%m%d-%H%M%S
    compress
    delaycompress
    missingok
    notifempty
    nocopytruncate
    create 0640
}
```

Rename and create, never `copytruncate`. Within one second of a write the writer notices that the
path points to a new inode and reopens it; lines written in between go to the renamed file, which
`delaycompress` keeps uncompressed so the agent can finish reading it. While the path is missing
(between rename and create) the writer stays on the renamed file; it never creates the file itself.

Manual reopen: `docker kill --signal=HUP cabinguard-api-1`. The API handles SIGHUP only while the log
is enabled, and Nest shutdown hooks are limited to SIGTERM and SIGINT
([`configure-app.ts`](../../backend/src/bootstrap/configure-app.ts)). **Never send SIGHUP while the log
is disabled**: Node's default action ends the process.

## Storage bounds (4 GB VPS, root filesystem shared with Docker)

| Stream | Bound | Worst case |
| --- | --- | --- |
| API | `maxsize 20M`, `rotate 14`, `maxage 14`, compress + delaycompress | 20 MB live + 20 MB uncompressed + 13 × ~2 MB ≈ 70 MB |
| Caddy | `roll_size 20MiB`, `roll_keep 10`, `roll_keep_for 336h`, gzip | 20 MB live + 10 × ~1 MB (25:1 measured) ≈ 30 MB |

Total for the SIEM files: about 100 MB at most. Root filesystem on 2026-12-06: 38 GB, 44 % used
(Observed). `HostDiskWillFillIn24h`, `HostDiskAlmostFull` and `HostDiskCritical` warn before the disk
fills.

## Rotation and continuity evidence

| Test | Environment | Result |
| --- | --- | --- |
| Real logrotate 3.22.0 with the compiled writer as uid 65532, 6 forced rotations | Laboratory (Historical) | 60,000 / 60,000 lines; 0 missing, 0 duplicated, 0 corrupt; new file 0640 65532:65532 |
| Unit test "loses no line across many rotations" | CI | 5,000 lines, 5 rotations, all present |
| Repository logrotate config forced during 120 tagged requests | Laboratory, 2026-12-06 (Historical) | API 60/60 events, Caddy 60/60 lines, 0 lost, 0 duplicated; new inode 0640 65532:65532; dropped 0 |
| First production rotation | Production, 2026-12-05 21:03 UTC (Historical) | `Result=success`, exit 0 |
| Rotation present on host | Production (Observed 2026-12-06) | `security.jsonl-20261206-000150` next to the live file |

Production collection across a rotation **has not been verified end to end** (agent and manager
counts before and after one rotation). The laboratory tests do not prove lossless production
collection. Verification procedure after the next real rotation:

```bash
sudo ls -l /var/log/mediane/api/
sudo grep -A2 'security.jsonl' /var/ossec/var/run/wazuh-logcollector.state   # wait > 60 s after traffic
curl -s localhost:9090/api/v1/query --data-urlencode 'query=mediane_security_events_dropped_total'  # via the Prometheus container
```

Then compare the number of `mediane_stream:api-security` alerts on the manager for the same period.

## Related documentation

[Application security events](application-security-events.md) · [Caddy security logs](caddy-security-logs.md) ·
[SIEM troubleshooting](siem-troubleshooting.md) · [Storage and resources](../12-infrastructure/storage-and-resource-management.md)
