---
title: SIEM log source inventory
document_id: MED-SIEM-006
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: production (read-only inspection 2026-12-06)
classification: public-sanitized
---

# SIEM log source inventory

Sources collected by the Wazuh agent 001 on the production VPS (Observed 2026-12-06 in
`/var/ossec/etc/ossec.conf` and the merged shared `agent.conf`).

| # | Source | Format | Configured in | Content | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | `/var/log/mediane/api/security.jsonl` | `json`, label `mediane_stream=api-security` | shared `agent.conf` (agent filter) | Application security events `mediane.security/1` | [application-security-events.md](application-security-events.md) |
| 2 | `/var/log/mediane/caddy/access.jsonl` | `json`, label `mediane_stream=caddy-access` | shared `agent.conf` (agent filter) | Sanitized HTTP access log | [caddy-security-logs.md](caddy-security-logs.md) |
| 3 | `journald` | `journald` | local `ossec.conf` | All systemd units: `ssh.service` authentication, `sudo`, PAM, `fail2ban`, Docker daemon, timers | Ubuntu 24.04 runs OpenSSH as `ssh.service` |
| 4 | `/var/log/dpkg.log` | `syslog` | local `ossec.conf` | Package installation and removal | |
| 5 | `/var/ossec/logs/active-responses.log` | `syslog` | local `ossec.conf` | Active Response actions | Active Response is disabled: expected empty |
| 6 | Two `full_command` probes, every 360 s | `full_command` | local `ossec.conf` | `netstat -tulpn` (alias "netstat listening ports") and `last -n 20` | Wazuh default probes; detect new listening ports and recent logins |
| 7 | File integrity monitoring | `syscheck` | local + shared | See [endpoint-security.md](endpoint-security.md) | Real-time on security-sensitive directories |
| 8 | Security Configuration Assessment | `sca` | local | CIS policy for Ubuntu selected by the manager | Results pending SOC export |
| 9 | Rootcheck | `rootcheck` | local | Rootkit and anomaly checks every 12 h | |
| 10 | Syscollector | `syscollector` | local | Hardware, OS, packages, ports, processes, groups inventory | Feeds vulnerability detection on the manager |

## Not collected

| Source | Where it goes instead | Reason |
| --- | --- | --- |
| Container stdout (API Pino logs, Caddy stdout, observability stack) | Docker `local` driver → Alloy → Loki | Operational troubleshooting, not security detection |
| Prometheus alerts | Alertmanager e-mail | Separate operational alerting |
| Vercel (web console) | Vercel | No log drain configured (needs a paid plan) |
| Supabase PostgreSQL | Supabase | Managed database; no audit log export configured |
| AI dashboard and gateway on the developer laptop | Local stdout and Prometheus scrape when run locally | Not a production host |
| ESP32 boards | — | No logging transport from the vehicle |

Backend IoT detections (`iot.*`) describe signed HTTP requests reaching the API. They give **no
visibility into ESP-NOW frames, UART commands or any CAN traffic** inside the vehicle.

## Volumes (Observed)

Agent counters on 2026-12-06 after the production campaign: `security.jsonl` 15 events read,
`access.jsonl` 112 events read, 0 drops (logcollector state, refreshed every 60 s). On 2026-12-06 at
13:47 UTC, the live `access.jsonl` held about 760 KB and `security.jsonl` about 5.6 KB: production
traffic is low.
