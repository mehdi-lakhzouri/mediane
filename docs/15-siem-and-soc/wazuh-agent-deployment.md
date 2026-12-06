---
title: Wazuh agent deployment on the production VPS
document_id: MED-SIEM-002
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: production (read-only inspection 2026-12-06)
classification: public-sanitized
---

# Wazuh agent deployment on the production VPS

## Current state (Observed 2026-12-06)

| Item | Value |
| --- | --- |
| Package | Wazuh agent `v4.14.11` (revision `rc2`), native Debian package |
| Agent ID | `001` |
| Groups | `default` and `mediane-prod` (both shared files present in the merged configuration) |
| Connection | `status='connected'`, keep-alive acknowledged, `msg_buffer='0'` |
| Manager address | a Tailscale address of the SOC VM (value withheld) |
| Transport | TCP port 1514, `crypto_method` `aes` |
| Enrollment | `<enrollment><enabled>yes</enabled>` in `ossec.conf`; the manager's enrollment port 1515 is not listening any more |
| Reconnection | `notify_time` 20 s, `time-reconnect` 60 s, `auto_restart` yes |
| Client buffer | enabled, `queue_size` 5000, `events_per_second` 500 |
| Active Response | `<active-response><disabled>yes</disabled>` |

The agent key (`client.keys`) and the manager address are not reproduced here.

## Local configuration (`/var/ossec/etc/ossec.conf`)

Modules enabled locally on the agent (Observed):

| Module | Setting |
| --- | --- |
| `syscheck` (FIM) | enabled, every 43,200 s, scan on start, `/etc,/usr/bin,/usr/sbin,/bin,/sbin,/boot`, default ignore list |
| `rootcheck` | enabled, every 43,200 s, ignores `/var/lib/containerd` and `/var/lib/docker/overlay2` |
| `sca` | enabled, scan on start (policies selected by the manager for Ubuntu 24.04) |
| `syscollector` | enabled, scan on start, all ports, groups |
| `cis-cat`, `osquery` | disabled |
| `logcollector` | `journald`, `/var/log/dpkg.log`, `/var/ossec/logs/active-responses.log`, two `full_command` probes every 360 s (Wazuh defaults) |

## Centralized configuration (`mediane-prod` group)

The manager pushes `shared/mediane-prod/agent.conf`; the agent stores the merged result in
`/var/ossec/etc/shared/agent.conf`. Observed content, summarized:

```xml
<agent_config>
  <syscheck>
    <frequency>43200</frequency> <scan_on_start>yes</scan_on_start>
    <process_priority>10</process_priority> <max_eps>50</max_eps>
    <!-- scheduled, integrity only -->
    <directories check_all="yes" report_changes="no">/opt/mediane/deploy/Caddyfile,/opt/mediane/deploy/compose.prod.yaml,/opt/mediane/deploy/.env</directories>
    <!-- real time, integrity only -->
    <directories realtime="yes" check_all="yes" report_changes="no">/opt/mediane/deploy/secrets</directories>
    <directories realtime="yes" check_all="yes" report_changes="no">/opt/mediane/observability/alloy</directories>
    <directories realtime="yes" check_all="yes" report_changes="no">/etc/ssh,/etc/sudoers.d,/etc/ufw,/etc/fail2ban,/etc/docker</directories>
    <directories realtime="yes" check_all="yes" report_changes="no">/etc/systemd/system</directories>
    <directories realtime="yes" check_all="yes" report_changes="no">/var/lib/mediane-fim-test</directories>
    <nodiff>/etc/shadow</nodiff> <nodiff>/etc/ssh</nodiff>
    <nodiff>/opt/mediane/deploy/secrets</nodiff> <nodiff>/opt/mediane/deploy/.env</nodiff>
  </syscheck>
</agent_config>

<agent_config name="^mediane-production-vps$">
  <localfile>
    <log_format>json</log_format>
    <location>/var/log/mediane/api/security.jsonl</location>
    <label key="mediane_stream">api-security</label>
  </localfile>
  <localfile>
    <log_format>json</log_format>
    <location>/var/log/mediane/caddy/access.jsonl</location>
    <label key="mediane_stream">caddy-access</label>
  </localfile>
</agent_config>
```

Notes:

- The two `<localfile>` blocks are scoped with an agent-name filter, not to the whole group. The
  repository fragment [`deploy/wazuh/agent.conf.fragment.xml`](../../deploy/wazuh/agent.conf.fragment.xml)
  holds the same two blocks.
- `report_changes="no"` and `nodiff` keep file contents (secrets, `.env`) out of FIM alerts: only
  hashes, sizes, owners and permissions are reported.
- `/var/lib/mediane-fim-test` is a controlled directory used to test FIM alerts.

## Procedure used to add the log sources

From the former `deploy/wazuh/README.md` (Repository, HEAD), applied on the manager:

1. Back up the group file: `cp -a /var/ossec/etc/shared/<group>/agent.conf <same>.bak-<UTC timestamp>`.
2. Paste the `<localfile>` blocks inside the agent configuration, after `</syscheck>`, without
   touching `<syscheck>` and without adding any `<active-response>`.
3. Validate: `/var/ossec/bin/verify-agent-conf -f /var/ossec/etc/shared/<group>/agent.conf`.
4. On the VPS, check `/var/ossec/logs/ossec.log` for `Analyzing file:` lines for both paths. The agent
   is restarted only in a planned window.

Prerequisites on the VPS: `sudo deploy/siem/prepare-host.sh`, then `SIEM_ENABLED=true` and
`deploy/deploy.sh` (see [log-collection-and-rotation.md](log-collection-and-rotation.md)).

## Verification commands (read-only)

```bash
sudo /var/ossec/bin/wazuh-control info                      # version
sudo grep -E '^(status|last_ack|msg_buffer)' /var/ossec/var/run/wazuh-agentd.state
sudo grep -A3 'mediane_stream' /var/ossec/etc/shared/agent.conf
sudo grep -E '^(/var/log/mediane|.*events|.*drops)' /var/ossec/var/run/wazuh-logcollector.state  # refreshed every 60 s
```

`wazuh-logcollector.state` proves that the agent **read** a file. It does not prove that the manager
received or alerted on the events.

## Security considerations

- The agent runs as root on the host and can read every file. Its configuration directory
  (`/var/ossec/etc/shared`, mode `0770 root:wazuh`) and the FIM of `/etc` cover tampering only after
  the fact.
- The centralized configuration can add log sources and commands to a production host. Changes are
  made on the manager only, with a backup and `verify-agent-conf`.
- Active Response stays disabled: no rule can block an address or stop a service on the VPS.

## Gaps

- Enrollment method: the manager's `authd` accepts enrollment without a password, but its port 1515
  is not published outside the SOC's Docker network (SOC export of 2026-12-06), so new agents cannot
  enroll from the network. The agent's own key was not inspected.

Seen from the manager (SOC export of 2026-12-06): agent 001 is active, version 4.14.11, member of the
groups `default` and `mediane-prod`, and its shared configuration is synchronized.

## Related documentation

[SIEM architecture](siem-architecture.md) · [Endpoint security](endpoint-security.md) ·
[Log source inventory](log-source-inventory.md) · [Tailscale architecture](../12-infrastructure/tailscale-architecture.md)
