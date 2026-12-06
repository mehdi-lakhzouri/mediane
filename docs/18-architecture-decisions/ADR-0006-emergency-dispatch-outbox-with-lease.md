---
title: "Emergency dispatch through an outbox with a lease"
document_id: MED-ADR-0006
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0006: Emergency dispatch through an outbox with a lease

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-10-03 (`20261003213757_incident_dispatch`) | `safety/application/escalation.service.ts`, `emergency-dispatcher.ts` |

## Context

An escalation must reach the contacts exactly once even if the API crashes or restarts during delivery, and an all-clear must reach only the people who received the alert.

## Decision

Incidents carry outbox markers. A worker running every 2 s claims pending alerts and all-clears with a 60 s lease, delivers them to emergency contacts (SMS, or a local log when TextBee is not configured) and to family members who receive the driver's shared incidents (e-mail), records every attempt and completes the dispatch.

## Consequences

- A delivery interrupted by a crash is claimed again after the lease expires, so the alert is not lost; messages already sent before the crash can then be sent twice.
- Delivery acceptance by a provider is recorded, not proof of reception.
- Only one API instance may run the worker.
