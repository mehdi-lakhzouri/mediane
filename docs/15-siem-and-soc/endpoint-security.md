---
title: Endpoint security on the production VPS (FIM, SCA, rootcheck, inventory)
document_id: MED-SIEM-007
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented (agent side)
deployment_status: production
validation_scope: configuration observed on the VPS and in the SOC export of 2026-12-06; results not exported
classification: public-sanitized
---

# Endpoint security on the production VPS

The Wazuh agent provides four host-level controls. Their **configuration** is observed on the VPS,
and the shared FIM settings below match the `mediane-prod` group configuration exported from the
manager on 2026-12-06. Their **results** (alerts, SCA score, vulnerability list) live on the manager
and were not part of that export.

## File integrity monitoring (FIM)

| Scope | Mode | Reports content changes | Source |
| --- | --- | --- | --- |
| `/etc`, `/usr/bin`, `/usr/sbin`, `/bin`, `/sbin`, `/boot` | Scheduled, every 12 h and at start | Default | Local `ossec.conf` |
| `/opt/mediane/deploy/Caddyfile`, `compose.prod.yaml`, `.env` | Scheduled | No (`report_changes="no"`, `.env` in `nodiff`) | Shared `mediane-prod` |
| `/opt/mediane/deploy/secrets` (Docker secret files) | Real time | No (`nodiff`) | Shared |
| `/opt/mediane/observability/alloy` | Real time | No | Shared |
| `/etc/ssh`, `/etc/sudoers.d`, `/etc/ufw`, `/etc/fail2ban`, `/etc/docker` | Real time | No (`/etc/ssh` in `nodiff`) | Shared |
| `/etc/systemd/system` (units and timers) | Real time | No | Shared |
| `/var/lib/mediane-fim-test` | Real time | No | Shared (controlled test directory) |

Additional shared settings: `max_eps 50`, `process_priority 10`, `/etc/shadow` in `nodiff`.
`report_changes="no"` everywhere it matters means FIM alerts carry hashes, size, owner and
permissions, never file contents: a change to `.env` or a secret file is detected without copying
the secret into the SIEM.

Not covered: Docker volumes, container root filesystems, `/var/log/mediane` (append-only logs would
be noisy), the application code checkout outside the listed files.

## Security Configuration Assessment (SCA)

Enabled with scan on start (Observed). The policy is the CIS benchmark for the detected OS (Ubuntu
24.04), selected by the manager. **The SCA score and failed checks are not documented**: pending the
SOC export. An enabled SCA module is not CIS compliance; failing checks are expected on a
general-purpose VPS and must be triaged.

Hardening that is observed directly on the host (independent of SCA):

| Control | Observed value (2026-12-06) |
| --- | --- |
| SSH password authentication | `passwordauthentication no`, `kbdinteractiveauthentication no` |
| SSH root login | `permitrootlogin without-password` (key-based root login is **allowed**) |
| SSH X11 forwarding | `x11forwarding yes` |
| SSH max auth tries | 6 |
| Firewall | UFW active, default deny incoming; 22/tcp `LIMIT`, 80 and 443 allowed |
| fail2ban | jail `sshd`: 5 failures in 600 s → ban 3,600 s; 159 bans in total at inspection time |
| AppArmor | loaded, 118 profiles |
| Unattended upgrades | enabled (`Update-Package-Lists 1`, `Unattended-Upgrade 1`) |

The SSH root-login and X11 settings are recorded in the [risk register](../10-cybersecurity/risk-register.md).

## Rootcheck

Enabled every 12 h, ignoring `/var/lib/containerd` and `/var/lib/docker/overlay2` (container layers
otherwise produce false positives). Results pending export.

## Syscollector and vulnerability detection

Syscollector is enabled (packages, ports, processes, groups) and feeds the manager's vulnerability
detection. **Vulnerability detection results are not documented yet.** A package listed as vulnerable
by Wazuh is a candidate finding, not a confirmed exploitable vulnerability: exposure (listening
service, reachable from the Internet, used by the application) has to be assessed per finding.

Container images are scanned separately by Trivy in CI and every day after publication (see
[../13-devsecops/security-scanning.md](../13-devsecops/security-scanning.md)); Wazuh syscollector
does not inventory packages inside containers.

## Gaps

| Gap | How to close it |
| --- | --- |
| SCA policy id, score and failed checks | Export from the manager (`sca` API or dashboard) through the SOC export script |
| FIM alert test evidence (`/var/lib/mediane-fim-test`) | Export the alerts of the controlled test |
| Vulnerability detection summary | Export counts by severity, then triage exposure |
