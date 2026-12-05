# SIEM logging in production: deployment and rollback

The API and Caddy write two JSON Lines files on the VPS host for the Wazuh
agent. These files are added next to the existing streams. stdout, the
Docker `local` log driver, Alloy and Loki keep working as before.

| Host file | Writer | Rotation | Wazuh label |
| --- | --- | --- | --- |
| `/var/log/mediane/api/security.jsonl` | API (uid 65532, distroless) | logrotate, hourly timer, rename + create | `api-security` |
| `/var/log/mediane/caddy/access.jsonl` | Caddy 2.11.7 | Caddy itself (`roll_size`), rename + gzip | `caddy-access` |

Event format: [SECURITY_EVENTS.md](SECURITY_EVENTS.md). Wazuh deliverables:
[deploy/wazuh/README.md](../deploy/wazuh/README.md).

## What changes

| File | Change |
| --- | --- |
| `deploy/compose.siem.yaml` | Overlay, only with `SIEM_ENABLED=true`: sets `SECURITY_LOG_FILE` and bind-mounts both directories (`create_host_path: false`) and the Caddy snippet |
| `deploy/caddy/siem-access-log.caddy` | Second Caddy logger, `siem`: file output, headers, TLS and `user_id` deleted, URI sanitized |
| `deploy/Caddyfile` | `(sanitized-uri)` snippet: removes the query string, replaces the invite code with `:code` and file paths with `:folder/:name`, **in stdout too**; `import /etc/caddy/siem.d/*.caddy` (no match = no-op) |
| `deploy/siem/prepare-host.sh` | Directories, owners, logrotate configuration, systemd timer |
| `deploy/deploy.sh` | `SIEM_ENABLED` switch and a preflight check of the host |
| `observability/prometheus/rules/siem.yml` | `SecurityEventsDropped`, `SecurityLogSilent`, `SecurityLogDisabled`, `HostDiskWillFillIn24h` |

Only one behavior changes for an existing stream: Caddy's stdout log (Loki)
loses query strings, invite codes and file names in `request.uri`. Request
headers stay in stdout, with `Authorization` and `Cookie` redacted as
before.

## Permissions

```text
/var/log/mediane                     root:root    0755
/var/log/mediane/api                 root:65532   0750   API: append only, cannot create, rename or delete
/var/log/mediane/api/security.jsonl  65532:65532  0640   pre-created; logrotate keeps the owner
/var/log/mediane/caddy               root:root    0750   Caddy runs as root in its container
/var/log/mediane/caddy/access.jsonl  root:root    0640   mode set in the snippet
```

The Wazuh agent reads as root. No other host user can read these files.
In a test container with the same layout, uid 65532 could not create a file
in its directory (`Permission denied`).

## Storage limits (4 GB VPS, root filesystem shared with Docker)

| Stream | Bound | Worst case |
| --- | --- | --- |
| API | `maxsize 20M`, `rotate 14`, `maxage 14`, `compress` + `delaycompress` | 20 MB live + 20 MB not yet compressed + 13 × ~2 MB ≈ **70 MB** |
| Caddy | `roll_size 20MiB`, `roll_keep 10`, `roll_keep_for 336h` (14 days), gzip | 20 MB live + 10 × ~1 MB (25:1 ratio measured) ≈ **30 MB** |
| Docker `local` driver (unchanged) | 10 MB × 3 per container | unchanged |

Total for SIEM: **≈ 100 MB at most**, typically a few MB a day. The size
cap in the logrotate rule (`maxsize`) is checked every hour, so a burst
cannot grow the API file past about 20 MB plus one hour of traffic.
`HostDiskWillFillIn24h`, `HostDiskAlmostFull` and `HostDiskCritical` warn
before the disk fills.

## Tests run before deployment (local, no production change)

| Test | Result |
| --- | --- |
| Caddy 2.11.7 (production image, `cap_drop ALL`, `no-new-privileges`), 6 requests | 6 lines in the file **and** 6 on stdout. File: no headers, no query string, `:code` and `:folder/:name` masked. stdout: headers kept, secrets redacted |
| Caddy roll with `roll_size 1MiB`, 9,000 requests with `?email=…` and `Authorization: Bearer …` | 9,000 lines (2 `.gz` + live file), 0 truncated, 0 leaks |
| logrotate 3.22.0 + compiled `SecurityLogFile` as uid 65532, 6 forced rotations during writing | 60,000 / 60,000 lines, 0 missing, 0 duplicates, 0 corrupt; new file 0640 65532:65532 |
| Unit test "loses no line across many rotations" | 5,000 lines, 5 rotations, all present |
| `promtool test rules` | dropped events, silent log, disabled log: all pass |

Caveat found during the Caddy test: on a site **without a host name**
(`:8080`), Caddy keeps only one default logger, and the stdout output
disappears. Production uses `{$API_DOMAIN}`, a real host name. In that
case both loggers are attached (`logger_names: {host: [log0, siem]}`), as
the test with `API_DOMAIN=http://api.mediane.test:8080` shows. Never put the
SIEM snippet on a site without a host name.

## Progressive deployment

Each step can be checked and stopped on its own. The VPS deployment comes
from the `mediane` remote, as usual.

0. **Merge and build.** Merge the PR. Note the `sha-<merge>` image. Nothing
   changes on the VPS yet.
   - Resolve the digests:
     `docker buildx imagetools inspect ghcr.io/mehdi-lakhzouri/cabinguard-backend:sha-<merge>`,
     and the same for `cabinguard-migrate`.
   - Verify each digest with cosign 3 or later (cosign 2 finds no
     signature). The command is in the header of
     `.github/workflows/containers.yml`.
   - Set `BACKEND_IMAGE` and `MIGRATE_IMAGE` to `…@sha256:<digest>`, not
     `:main`, which moves with every merge.
   - Before deploying, note the running digests as the rollback target:
     `docker inspect --format '{{index .RepoDigests 0}}' $(docker inspect --format '{{.Image}}' cabinguard-api-1)`.
1. **Prepare the host (no container restart).**
   `sudo deploy/siem/prepare-host.sh` on the checkout. Check the `stat`
   output it prints and `systemctl list-timers mediane-siem-logrotate.timer`.
   The FIM, Active Response, UFW and SSH are not touched.
2. **Prometheus rules.** They are loaded on the next observability deploy.
   Until step 3, `SecurityLogDisabled` fires after an hour. Deploy steps 2
   and 3 in the same window, or silence that alert in Alertmanager for the
   duration.
3. **Enable, in a maintenance window.** Set `SIEM_ENABLED=true` in
   `deploy/.env`, then run `deploy/deploy.sh`. Compose **recreates `api` and
   `caddy`** (new mounts and environment). In the rehearsal, health checks
   every 100 ms showed **about 10 s of unavailability** (9.7 s measured).
   Rollback (`SIEM_ENABLED=false`) has the same cost.
4. **Check (first 15 minutes).**
   - `sudo tail -n 3 /var/log/mediane/api/security.jsonl` after a sign-in
     from the web. `sudo tail -n 3 /var/log/mediane/caddy/access.jsonl`.
   - Look for leaks. This must print nothing:
     `sudo grep -E '\?|Bearer|Cookie|@[a-z0-9-]+\.[a-z]' /var/log/mediane/caddy/access.jsonl | head`.
   - Check that `request.client_ip` shows real public addresses, not
     `172.x` (see the userland-proxy caveat in SECURITY_EVENTS.md).
   - In Grafana, Caddy and API logs are still in Loki, and
     `mediane_security_log_enabled == 1`,
     `mediane_security_events_dropped_total == 0`.
5. **Wazuh.** Back up the group's `agent.conf`, then add
   `deploy/wazuh/agent.conf.fragment.xml` inside `<agent_config name="mediane-prod">`
   and run `verify-agent-conf` (deploy/wazuh/README.md, section 2). Check
   that `ossec.log` on the agent says `Analyzing file` for both paths.
6. **Rules on the SOC VM.** Build them from the samples, using
   `wazuh-logtest`, before production events arrive in volume.
7. **Watch for 72 hours.** Watch three things:
   - no `SecurityEventsDropped`;
   - the first hourly rotations (`ls -l /var/log/mediane/api`);
   - disk usage under `/var/log/mediane`, which should be
     `du -sh /var/log/mediane/*` < 100 MB.

## Rollback

From the least to the most invasive:

| Problem | Action | Effect |
| --- | --- | --- |
| Wazuh noise or errors | Restore the `agent.conf.bak-…` backup on the manager | Collection stops; the files remain |
| Any problem in the API or Caddy | `SIEM_ENABLED=false` in `deploy/.env`, then `deploy/deploy.sh` | `api` and `caddy` are recreated without the mounts and without `SECURITY_LOG_FILE`; stdout is unchanged |
| Regression in the code itself | Set `BACKEND_IMAGE` and `MIGRATE_IMAGE` back to the digests noted in step 0, then `deploy/deploy.sh` | Back to the previous release. Safe for the schema: PR 1 and PR 2 add no Prisma migration |
| Undo the Caddy stdout sanitization | Revert the `deploy/Caddyfile` change, then deploy | Query strings are back in Loki |
| Remove the host preparation | `sudo systemctl disable --now mediane-siem-logrotate.timer`, then remove `/etc/systemd/system/mediane-siem-logrotate.*` and `/etc/mediane/logrotate-siem.conf`, then `daemon-reload` | Keep or archive `/var/log/mediane` under the retention policy |

None of these steps touches the FIM, Active Response, CIS remediation or
the kernel.
