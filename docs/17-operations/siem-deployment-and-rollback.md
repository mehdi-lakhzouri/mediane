---
title: SIEM log deployment and rollback
document_id: MED-OPS-003
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production (enabled 2026-12-05)
validation_scope: pre-deployment tests (Historical), 2026-12-05 deployment, host state observed 2026-12-06
classification: public-sanitized
---

# SIEM log deployment and rollback

How the security event log and the SIEM access log were introduced on the VPS, and how to roll them
back. Architecture: [../15-siem-and-soc/siem-architecture.md](../15-siem-and-soc/siem-architecture.md).

## What the switch changes

| File | Change |
| --- | --- |
| `deploy/compose.siem.yaml` | Overlay applied only with `SIEM_ENABLED=true`: sets `SECURITY_LOG_FILE`, bind-mounts both log directories (`create_host_path: false`) and the Caddy snippet |
| `deploy/caddy/siem-access-log.caddy` | Second Caddy logger `siem`: file output, headers, TLS details and `user_id` deleted, URI sanitized |
| `deploy/Caddyfile` | `(sanitized-uri)` snippet: removes the query string, replaces the invitation code with `:code` and file paths with `:folder/:name`, **in stdout too**; `import /etc/caddy/siem.d/*.caddy` (no match = no-op) |
| `deploy/siem/prepare-host.sh` | Directories, owners, logrotate configuration, systemd timer |
| `deploy/deploy.sh` | `SIEM_ENABLED` switch and host check |
| `observability/prometheus/rules/siem.yml` | `SecurityEventsDropped`, `SecurityLogSilent`, `SecurityLogDisabled`, `HostDiskWillFillIn24h` |

Only one existing behaviour changes: Caddy's stdout log (Loki) loses query strings, invitation codes
and file names in `request.uri`.

## Pre-deployment tests (Historical, local)

| Test | Result |
| --- | --- |
| Caddy 2.11 production image (`cap_drop ALL`, `no-new-privileges`), 6 requests | 6 lines in the file and 6 on stdout; file without headers or query string; codes and file paths masked |
| Caddy roll at 1 MiB, 9,000 requests with `?email=…` and a Bearer header | 9,000 lines, 0 truncated, 0 leaks |
| logrotate 3.22 with the compiled log writer as uid 65532, 6 forced rotations during writing | 60,000 / 60,000 lines, 0 missing, duplicated or corrupt; new file `0640 65532:65532` |
| Unit test across many rotations | 5,000 lines, 5 rotations, all present |
| `promtool test rules` | Dropped, silent and disabled-log alerts pass |

Caveat found in testing: on a Caddy site **without a host name** (for example `:8080`) Caddy keeps a
single default logger and the stdout output disappears. Production uses a real host name, where both
loggers are attached. Never put the SIEM snippet on a site without a host name.

## Progressive deployment (as performed on 2026-12-05)

Each step can be checked and stopped on its own.

0. **Merge and build.** Resolve and verify the image digests (cosign 3+), pin `BACKEND_IMAGE` and
   `MIGRATE_IMAGE` to digests, note the running digests as the rollback target.
1. **Prepare the host** (no container restart): `sudo deploy/siem/prepare-host.sh`; check the printed
   `stat` output and `systemctl list-timers mediane-siem-logrotate.timer`.
2. **Prometheus rules** are loaded with the next observability deployment. Deploy steps 2 and 3
   together, or `SecurityLogDisabled` fires after an hour.
3. **Enable** in a maintenance window: `SIEM_ENABLED=true` in `deploy/.env`, then `deploy/deploy.sh`.
   Compose recreates `api` and `caddy` (new mounts and environment): 7.1 s of unavailability measured
   on 2026-12-05.
4. **Check** in the first 15 minutes:
   - `sudo tail -n 3 /var/log/mediane/api/security.jsonl` after a sign-in;
   - this must print nothing:
     `sudo grep -E '\?|Bearer|Cookie|@[a-z0-9-]+\.[a-z]' /var/log/mediane/caddy/access.jsonl | head`;
   - `request.client_ip` shows public addresses, not `172.x`;
   - `mediane_security_log_enabled == 1` and `mediane_security_events_dropped_total == 0`.
5. **Wazuh**: on the manager, back up the group `agent.conf`, add the two `<localfile>` blocks of
   `deploy/wazuh/agent.conf.fragment.xml` inside the agent configuration block (after `</syscheck>`,
   replacing nothing, adding no `<active-response>`), run `verify-agent-conf`, then check
   `Analyzing file` for both paths in the agent's `ossec.log`. Observed on 2026-12-06: both files are
   collected under `<agent_config name="^mediane-production-vps$">` with the `mediane_stream` labels.
6. **Rules on the SOC VM**: built and tested with `wazuh-logtest` from the samples.
7. **Watch for 72 hours**: no `SecurityEventsDropped`; hourly rotations; `du -sh /var/log/mediane/*`
   below 100 MB.

## Rollback

From the least to the most invasive:

| Problem | Action | Effect |
| --- | --- | --- |
| Wazuh noise or errors | Restore the `agent.conf` backup on the manager | Collection stops; the files remain |
| Any problem in the API or Caddy | `SIEM_ENABLED=false` in `deploy/.env`, then `deploy/deploy.sh` | `api` and `caddy` recreated without the mounts and without `SECURITY_LOG_FILE`; stdout unchanged |
| Regression in the code | Set the image digests back to the noted ones, then `deploy/deploy.sh` | Previous release; the SIEM change added no Prisma migration |
| Undo the Caddy stdout sanitization | Revert the `deploy/Caddyfile` change, then deploy | Query strings are back in Loki |
| Remove the host preparation | `sudo systemctl disable --now mediane-siem-logrotate.timer`, remove its units and `/etc/mediane/logrotate-siem.conf`, `daemon-reload` | Keep or archive `/var/log/mediane` according to the retention policy |

None of these steps touches FIM, Active Response, CIS remediation or the kernel.
