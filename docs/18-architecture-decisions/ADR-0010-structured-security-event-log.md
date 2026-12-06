---
title: "Structured security event log for the SIEM"
document_id: MED-ADR-0010
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production (since 2026-12-05)
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0010: Structured security event log for the SIEM

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-12-05 (`08c2d79`, `c688229`) | `backend/src/infrastructure/security-events`, [application security events](../15-siem-and-soc/application-security-events.md) |

## Context

Detection rules that parse free-text application logs break when wording changes, and application logs may contain personal data.

## Decision

The API writes one JSON object per security fact (versioned schema, stable `event.action` and `event.reason`) to an append-only file on a bind mount, with identifiers masked or hashed. The Wazuh agent ships that file and the Caddy access log.

## Consequences

- Rules match stable fields and are generated with their tests.
- The file is outside the container, readable by root only.
- Coverage is limited to the events the code emits ([log source inventory](../15-siem-and-soc/log-source-inventory.md)).
