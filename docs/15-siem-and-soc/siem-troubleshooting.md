---
title: SIEM troubleshooting and evidence collection
document_id: MED-SIEM-011
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production and SOC VM
validation_scope: commands checked against the observed configuration; read-only
classification: public-sanitized
---

# SIEM troubleshooting and evidence collection

Every command below is **read-only** unless it is explicitly marked as a change. Changes to the agent
configuration, FIM, Active Response, UFW or Tailscale follow the change procedure in
[../17-operations/change-management.md](../17-operations/change-management.md), never an ad hoc fix.

## Where an event can be lost

```mermaid
flowchart LR
  A[API process] -->|append| B[security.jsonl]
  C[Caddy siem logger] -->|append| D[access.jsonl]
  B --> E[Wazuh logcollector]
  D --> E
  E -->|TCP 1514 over Tailscale| F[Wazuh manager]
  F --> G[Rules and alerts]
  G --> H[Indexer wazuh-alerts-*]
  H --> I[Dashboard]
```

Work from left to right: each step below has a check that proves the previous steps worked.

## 1. The API does not write events

| Check (on the VPS) | Expected |
| --- | --- |
| `grep -E '^SIEM_ENABLED=' /opt/mediane/deploy/.env` (prints only this line) | `SIEM_ENABLED=true` |
| `docker compose … ps api` | `running (healthy)` |
| Prometheus: `mediane_security_log_enabled` | `1` |
| Prometheus: `mediane_security_events_dropped_total` | `0` (`SecurityEventsDropped` alert otherwise) |
| `sudo stat -c '%U:%G %a' /var/log/mediane/api/security.jsonl` | `65532:65532 640` |
| `sudo tail -n 3 /var/log/mediane/api/security.jsonl` after a failed sign-in | A `security.login_failed` line |

Common causes:

- `SIEM_ENABLED` is not `true`: the overlay `compose.siem.yaml` is not applied, `SECURITY_LOG_FILE` is
  unset, and the API writes nothing (`SecurityLogDisabled` fires after an hour).
- The file was recreated with the wrong owner (for example by a manual rotation as root): the API
  cannot open it, events are counted as dropped. Restore the owner `65532:65532` and mode `0640`
  (**change**).
- The request writes no event by design: a plain 401 on a protected route, an exhausted MFA challenge,
  a refresh-token replay inside the 10 s grace (see
  [detection-engineering.md](detection-engineering.md#application-behaviour-that-constrains-the-rules)).

## 2. Caddy lines are missing or not sanitized

| Check | Expected |
| --- | --- |
| `sudo tail -n 3 /var/log/mediane/caddy/access.jsonl` | JSON lines with `request.uri` without query string |
| `sudo grep -cE '\?\|Bearer\|Cookie' /var/log/mediane/caddy/access.jsonl` | `0` |
| `request.client_ip` in recent lines | Public addresses, not `172.x` |

Causes: the SIEM snippet is imported only when the overlay mounts `/etc/caddy/siem.d`; on a site
without a host name Caddy keeps a single default logger (production uses a real host name). Private
`172.x` client addresses mean the Docker userland proxy is in the path.

## 3. The agent does not read the files

| Check (on the VPS) | Expected |
| --- | --- |
| `sudo /var/ossec/bin/wazuh-control status` | `wazuh-agentd`, `wazuh-logcollector`, `wazuh-syscheckd`, `wazuh-modulesd` running |
| `sudo grep -E 'Analyzing file' /var/ossec/logs/ossec.log \| tail` | Both `/var/log/mediane/...` paths |
| Logcollector state: `sudo grep -A3 mediane /var/ossec/var/run/wazuh-logcollector.state` | `events` growing, `drops` 0 |

The state file is refreshed **once a minute**: wait at least 60 s after the traffic before reading it.

If the paths are not analyzed, the agent has not received the shared group configuration, or the
`<agent_config name="^mediane-production-vps$">` block does not match the agent name. Compare the merged
file on the agent (`/var/ossec/etc/shared/merged.mg`) with the group on the manager.

## 4. The agent is not connected to the manager

| Check | Expected |
| --- | --- |
| `sudo grep -E '^status' /var/ossec/var/run/wazuh-agentd.state` | `status='connected'` |
| `tailscale status` on the VPS | The SOC node is `active` |
| `nc -vz <soc-tailnet-ip> 1514` from the VPS | Succeeds |

Causes: the SOC VM is powered off or its Tailscale session expired; the manager container is down.
While disconnected, the agent buffers up to 5,000 events and reconnects every 60 s. Events beyond the
buffer are lost for the SIEM, but they stay in the files on the VPS until rotation (14 days), so they
can still be investigated there.

## 5. Events reach the manager but no alert appears

On the SOC VM, as the SOC owner:

- Replay a sample line through `wazuh-logtest` inside the manager container and check phase 2 (JSON
  decoder) and phase 3 (rule ID and level).
- A line decoded with no custom rule fires only generic rules at a low level, which the dashboard may
  filter out.
- Every Mediane rule should test `schema = mediane.security/1`: a line with another schema matches
  nothing on purpose.
- Frequency rules need their threshold inside the time frame, grouped on the same field (source
  address or account).

## 6. Alerts exist but the dashboard shows nothing

- Check the time range and the index pattern `wazuh-alerts-*`.
- Dashboard panels filter on rule groups or levels: compare the alert's groups with the panel query.
- Counts on the dashboard are alert counts, not attacks or requests.

## Collecting SOC evidence

The documentation account on the SOC VM is read-only and cannot read the SOC working directory or use
Docker. The SOC owner collects the evidence with a dedicated script, kept outside the repository with
the project backups (`export-soc-evidence.sh`):

1. Run it without arguments as the SOC owner. It reads files and runs read-only commands (`docker ps`,
   `wazuh-control info`, `agent_control -l`, file reads), stages a copy under `/tmp`, sanitizes it,
   scans it for leaks and writes a `SHA256SUMS` manifest.
2. Review the staged tree, then run it again with `--publish` to copy it into
   `/srv/mediane-docs-export` (group `soc-docs`).

It never exports certificates, private keys, `.env` files, internal users, enrollment passwords,
`client.keys`, dashboard API credentials, raw alerts or raw logs. Alerts are reduced to rule ID,
level, `request_id`, `event.action` and `event.reason`, with no `full_log` and no IP address.

After the export, the documentation is updated with:

```bash
node docs/tools/generate-wazuh-rule-catalog.mjs <export>/runtime/deployed-rules "SOC export <date>"
```

and `runtime/campaign-alert-reception.tsv` fills the
[manager reception](siem-validation-report.md#manager-reception-2026-12-06) tables of the validation
report. Leave Wazuh's example `local_rules.xml` out of the catalog. The script reads the current day
twice (daily archive and `alerts.json`): count each alert once.

## Emergency switch-off

If the SIEM log itself causes a problem in production, from the least to the most invasive
(**changes**, with the deployment procedure):

| Problem | Action | Effect |
| --- | --- | --- |
| Wazuh noise or errors | Restore the previous group `agent.conf` on the manager | Collection stops; files stay on the VPS |
| A problem in the API or Caddy | `SIEM_ENABLED=false` in `deploy/.env`, then `deploy/deploy.sh` | `api` and `caddy` recreated without the mounts (about 10 s of unavailability) |
| Remove the host preparation | Disable `mediane-siem-logrotate.timer`, remove its units and `/etc/mediane/logrotate-siem.conf` | Keep or archive `/var/log/mediane` according to the retention policy |

None of these steps touches FIM, Active Response, CIS remediation or the kernel.
