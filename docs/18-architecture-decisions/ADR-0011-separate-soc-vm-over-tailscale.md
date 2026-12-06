---
title: "Separate SOC VM reached over Tailscale"
document_id: MED-ADR-0011
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production (since 2026-12-05)
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0011: Separate SOC VM reached over Tailscale

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-12-05 | [SIEM architecture](../15-siem-and-soc/siem-architecture.md), [Tailscale](../12-infrastructure/tailscale-architecture.md) |

## Context

The VPS has 3.8 GiB of RAM and no swap, already shared by the API and the observability stack, so it is not a place for a Wazuh indexer. An attacker who controls the VPS should also not control the alert store.

## Decision

Run the Wazuh manager, indexer and dashboard on a separate Ubuntu VM. The VPS agent reaches the manager on TCP 1514 over the tailnet only; the enrollment and API ports do not listen, and the dashboard listens on loopback.

## Consequences

- No Wazuh port is exposed on the Internet.
- The SOC VM runs on a workstation: when it is off, the agent buffers and events beyond the buffer are lost.
- Manager-side evidence must be exported from the VM ([validation report](../15-siem-and-soc/siem-validation-report.md)).
