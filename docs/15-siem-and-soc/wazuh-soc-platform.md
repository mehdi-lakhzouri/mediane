---
title: Wazuh SOC platform (manager, indexer, dashboard)
document_id: MED-SIEM-009
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: SOC VM
validation_scope: host and network observed 2026-12-06; configuration and runtime state from the SOC evidence export of 2026-12-06
classification: public-sanitized
---

# Wazuh SOC platform

## Scope and evidence

The SOC runs on a separate Ubuntu virtual machine under VMware Workstation, with Docker Compose and
the Wazuh single-node deployment. The documentation account (`soc-docs`, read-only, no sudo, no
Docker access) can observe the host and its listening sockets, but not the SOC working directory
(`/home/<owner>/mediane-soc`, mode 0750) or the containers. The SOC owner ran the evidence export on
2026-12-06 at 14:43 UTC ([procedure](siem-troubleshooting.md#collecting-soc-evidence)); its sanitized
content (154 files, self-check passed) backs the sections marked **Observed (export)**. The raw export
is kept outside the repository ([evidence register](../evidence/README.md)).

## Host (Observed 2026-12-06)

| Item | Value |
| --- | --- |
| OS | Ubuntu 24.04.3 LTS, kernel 7.0.0-44-generic |
| Resources | 6 vCPU, 10 GiB RAM (about 5 GiB used at inspection) |
| Docker | 29.10.1 (socket `root:docker 0660`) |
| Tailscale | 1.106.3; node is a tailnet peer of the production VPS (`active; direct`) |
| Other services | Desktop environment (GDM), CUPS, Avahi, ModemManager: a workstation-class VM, not a hardened server image |

## Network exposure (Observed 2026-12-06)

| Socket | Binding | Meaning |
| --- | --- | --- |
| TCP 1514 | the VM's **Tailscale address only** | Agent event channel, reachable only through the tailnet |
| TCP 443 | `127.0.0.1` | Wazuh dashboard, local access only |
| TCP 1515 | not listening | Enrollment port closed after the agent was enrolled |
| TCP 55000 (manager API) | not listening on the host | Not published |
| TCP 9200 (indexer) | not listening on the host | Not published |
| TCP 22 | `0.0.0.0` and `[::]` | SSH on the VM's networks (VMware NAT and tailnet) |
| TCP 631 | `127.0.0.1` / `::1` | CUPS, local only |

These bindings support the documented design: the manager accepts agent traffic only from the
tailnet, and the dashboard, API and indexer are not reachable from other hosts.

## Components (Observed (export), 2026-12-06)

| Component | Image | Published port | Notes |
| --- | --- | --- | --- |
| Wazuh manager | `wazuh/wazuh-manager:4.14.11` | 1514/tcp on the Tailscale address only | 1515 (enrollment), 1516 (cluster) and 55000 (API) stay inside the Docker network |
| Wazuh indexer | `wazuh/wazuh-indexer:4.14.11` | none | Single node, JVM heap 1 GiB, TLS 1.2 on HTTP and transport |
| Wazuh dashboard | `wazuh/wazuh-dashboard:4.14.11` | `127.0.0.1:443` → 5601 | TLS, sessions expire after 15 min, multitenancy off |

All three containers use `restart: always`, are not privileged and have **no memory limit**. Data lives
in 14 named Docker volumes (manager configuration, logs, queues, indexer data, dashboard settings).
TLS certificates come from the Wazuh certificate generator; they were excluded from the export.

### Manager

| Setting | Value |
| --- | --- |
| Version | Wazuh v4.14.11 |
| Daemons running | analysisd, remoted, logcollector, syscheckd, modulesd, monitord, execd, wazuh-db, authd, apid |
| Daemons stopped | clusterd (single node), maild (`email_notification` off), integratord, csyslogd, agentlessd |
| Agent channel | `remote`: secure connection, TCP 1514 |
| Enrollment | `authd` enabled without a password, but port 1515 is not published outside the container network |
| Alerts | JSON and plain alert logs; minimum alert level 3; `logall` off (no archive of every event) |
| Vulnerability detection | Enabled |
| Active Response | No `<active-response>` block configured on the manager (the template stays commented out); disabled on the agent as well |
| Custom rules | 9 Mediane files, 56 rules, 8 correlation rules ([catalog](custom-rules-catalog.md)); no custom decoder (the native JSON decoder is used) |

### Agents

| ID | Name | Status | Version | Groups |
| --- | --- | --- | --- | --- |
| 000 | Manager (local) | Active | 4.14.11 | — |
| 001 | Production VPS agent | Active, configuration synchronized | 4.14.11 | `default`, `mediane-prod` |

The shared configuration of the `mediane-prod` group holds two blocks:

- the file integrity monitoring settings listed in [endpoint security](endpoint-security.md#file-integrity-monitoring-fim);
- an `<agent_config>` restricted to the production agent's name with the two `<localfile>` entries of
  [`deploy/wazuh/agent.conf.fragment.xml`](../../deploy/wazuh/agent.conf.fragment.xml) (API security
  log and Caddy access log, labelled `api-security` and `caddy-access`).

### Tailnet policy (SOC working copy)

The policy file kept in the SOC working directory grants one flow only: production node → SOC node,
`tcp:1514`. Whether the policy applied in the Tailscale admin console is identical is not evidenced
(the console is outside the export). Two peers are listed on the SOC node: itself and the production
VPS.

### Index retention

No index lifecycle (ISM) policy is present in the exported configuration. Alerts are kept in
`wazuh-alerts-*` until someone deletes them ([R-25](../10-cybersecurity/risk-register.md#infrastructure-and-operations)).

## Dashboards

| Item | Evidence | Status |
| --- | --- | --- |
| Dashboard pack v1 (`detection-engineering/dashboards/v1`) | Observed (export) | 7 dashboards: SOC Command Center, Identity and Access, IoT and Vehicle, API and Web, Medical Data Privacy, Threat Detection and Correlation, Endpoint Security. Two variants: 62 visualizations, or 55 without the dynamic `data.mediane_stream` and `data.event.reason` aggregations. Generated offline by `build_dashboards.py`; its README states that it was structurally validated, not exported from the live instance |
| "SOC Command Center V2" (18 panels) | Reported by the project owner | Imported and rendered on the SOC; its saved objects are not in the export |

Exported alert counts for the Mediane rules on 2026-12-06 (manager alert files, each alert counted
once):

| Rule | Level | Description | Alerts |
| --- | --- | --- | --- |
| 100110 | 5 | Authentication failure | 6 |
| 100131 | 8 | IoT authentication failed | 4 |
| 100151 | 8 | CSRF validation rejected | 2 |
| 100152 | 5 | HTTP rate limit reached | 2 |
| 100171 | 4 | Caddy: HTTP unauthorized response | 20 |
| 100172 | 6 | Caddy rate limit response | 2 |
| 100173 | 6 | Caddy request to known scanner path | 4 |
| 100175 | 5 | Caddy forbidden response | 2 |
| 100180 | 10 | Repeated authentication failures (correlation) | 1 |
| 100186 | 10 | Repeated scanner path requests (correlation) | 1 |

Total: 44 alerts, 2 of them correlation alerts at level 10, 4 IoT alerts. This matches the figures the
project owner reported from the dashboard after the campaign (44 application alerts, 2 correlation,
4 IoT). The export script read both the daily archive and the current `alerts.json`, which hold the
same alerts for the current day; the raw file lists each alert twice, and the counts above are halved
accordingly.

How to read these numbers:

- An alert count is not a count of attacks, of HTTP requests or of incidents. One brute-force attempt
  produces several base alerts and one correlation alert.
- The alerts of 2026-12-06 come from the synthetic validation campaign (10:43–10:44 UTC,
  `data.request_id` starting with `cmp-`) and from earlier checks the same morning (from 10:15 UTC).
- IoT panels show signed-HTTP authentication events seen by the API. They give no visibility into
  ESP-NOW, UART or CAN traffic in the vehicle.

## Access and operations

- The dashboard is opened on the VM console or through an SSH tunnel to `127.0.0.1:443`.
- Agent traffic depends on the VM being powered on. When it is off, the agent keeps up to 5,000
  events in its client buffer and reconnects every 60 s; there is no standby manager.
- No automated response is configured: Active Response is disabled on the agent and no response is
  defined on the manager.

## Gaps

| Gap | How to close it |
| --- | --- |
| No index retention policy | Define an ISM policy (for example 90 days) and export it |
| No memory limits on the SOC containers | Set limits in the Compose file once the steady-state usage is measured |
| Saved objects of the dashboard in use (V2) | Export them from Dashboard Management and add them to the evidence |
| Tailnet policy applied in the admin console | Export it without keys and compare it with the working copy |
| Live indexer configuration not captured (the script read a path that does not exist; the working copy `config/wazuh_indexer/wazuh.indexer.yml` was used) | Read `/usr/share/wazuh-indexer/config/opensearch.yml` in the next export |
| Endpoint results (SCA score, vulnerability list, FIM test alerts) | Add them to the export ([endpoint security](endpoint-security.md#gaps)) |
| UFW state of the SOC VM | `sudo ufw status verbose`, reviewed by the owner |

The export script is described in [siem-troubleshooting.md](siem-troubleshooting.md#collecting-soc-evidence).
