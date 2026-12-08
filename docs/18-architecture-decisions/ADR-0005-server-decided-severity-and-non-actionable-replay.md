---
title: "Severity decided by the server; replayed detections never open incidents"
document_id: MED-ADR-0005
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0005: Severity decided by the server; replayed detections never open incidents

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-11-16 (`20261115000000_ai_gateway`, `20261116000000_remove_ai_shadow_mode`) | `safety/domain/safety.ts`, `safety/domain/ai-detection.ts` |

## Context

Detections come from research models replaying public recordings. A sender must not be able to make an event more urgent than its type, and a demonstration must never call a driver's emergency contacts.

## Decision

The server maps each event type to a fixed severity. AI detections carry their input kind: `REPLAY` and `DELAYED` detections are recorded in the driver's history only; a `SENSOR` detection is actionable only within 60 s and from the currently paired unit with an approved model hash. The former `SHADOW` mode was removed.

## Update (2026-12-08): demonstration switch

Live medical crises cannot be staged for a jury, so a demonstration switch
`SAFETY_DEMO_REPLAY_ACTIONABLE` (off by default) lets a `REPLAY` detection open
an incident, escalate and send real SMS/e-mail, like a `SENSOR` detection. The
detection is still stored as `REPLAY`, and an opened incident's audit entry
carries `demoReplay: true`, so the history stays truthful. It is meant only for
a controlled demonstration with consenting recipients and must be turned off
afterwards; in normal operation replayed or spoofed data still raises no alert.

## Consequences

- Demonstrations exercise the full chain without real alerts.
- A real in-car deployment would need live sensor input, which is not implemented.
- The administrator projection never includes scores or readings.
