---
title: "Wazuh Active Response disabled"
document_id: MED-ADR-0012
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0012: Wazuh Active Response disabled

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-12-05 | `deploy/wazuh/agent.conf.fragment.xml`, [agent deployment](../15-siem-and-soc/wazuh-agent-deployment.md) |

## Context

Automatic blocking on a single production host can lock out administrators, the Vercel rewrite or cabin units after a false positive, during a demonstration with no on-call rotation.

## Decision

Keep Active Response disabled. Alerts inform an analyst; no rule can block an address or stop a service. Blocking stays with UFW, fail2ban (SSH) and the API rate limits.

## Consequences

- No self-inflicted outage from a detection rule.
- Response time depends on a person reading the alert ([C-DET-04](../10-cybersecurity/security-controls-matrix.md)).
