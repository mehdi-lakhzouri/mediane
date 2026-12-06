---
title: SIEM and SOC
document_id: MED-SIEM-000
last_reviewed: 2026-12-06
verified_against_commit: 741523d
classification: public-sanitized
---

# SIEM and SOC

Mediane sends security-relevant application events and sanitized HTTP access logs from the production
VPS to a Wazuh SOC running on a separate virtual machine, reached only through Tailscale.

| Status | Item |
| --- | --- |
| Verified | The API writes structured security events; Caddy writes a sanitized access log; the Wazuh agent reads both with no drop; masking holds (campaign of 2026-12-06) |
| Observed | Agent configuration, FIM scope, Tailscale link, SOC VM network exposure |
| Reported | 56 custom rules (8 correlation), 74/74 synthetic tests, an 18-panel dashboard, rules 100110 and 100171 confirmed, 100180 and 100186 seen |
| Pending | Manager reception per campaign event, rule XML, dashboard saved objects, SCA and vulnerability results (SOC export) |

## Documents

| Document | Content |
| --- | --- |
| [siem-architecture.md](siem-architecture.md) | Components, data flow, trust boundaries, design decisions |
| [application-security-events.md](application-security-events.md) | `mediane.security/1` schema, catalog, emission rules |
| [caddy-security-logs.md](caddy-security-logs.md) | Second Caddy logger and URI sanitization |
| [log-collection-and-rotation.md](log-collection-and-rotation.md) | Files, permissions, rotation, storage bounds |
| [log-source-inventory.md](log-source-inventory.md) | Every source read by the agent |
| [wazuh-agent-deployment.md](wazuh-agent-deployment.md) | Agent on the VPS, centralized configuration |
| [endpoint-security.md](endpoint-security.md) | FIM, SCA, rootcheck, syscollector |
| [wazuh-soc-platform.md](wazuh-soc-platform.md) | SOC VM, manager, indexer, dashboard |
| [detection-engineering.md](detection-engineering.md) | Rule inputs, correlation, false positives, testing |
| [siem-validation-report.md](siem-validation-report.md) | Campaign and deployment results, pending confirmations |
| [siem-troubleshooting.md](siem-troubleshooting.md) | Step-by-step diagnosis, evidence collection, switch-off |

A generated `custom-rules-catalog.md` will be added from the SOC export
([generator](../tools/generate-wazuh-rule-catalog.mjs)).

## Generated inputs in the repository

[`deploy/wazuh/CATALOG.md`](../../deploy/wazuh/CATALOG.md) and
[`deploy/wazuh/MATRIX.md`](../../deploy/wazuh/MATRIX.md) are generated from the backend code by
`npm run siem:artifacts` (in `backend/`) and checked by an end-to-end test. Do not edit them by hand.

## Out of scope

No SOAR, threat-intelligence platform or case-management tool is deployed. Active Response is
disabled ([ADR-0012](../18-architecture-decisions/ADR-0012-active-response-disabled.md)).
