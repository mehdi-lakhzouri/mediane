---
title: "One modular NestJS API with layered modules"
document_id: MED-ADR-0001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0001: One modular NestJS API with layered modules

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-10-01 (first backend commits) | `backend/src/modules/*/{domain,application,infrastructure,presentation}` |

## Context

A small team had to deliver accounts, families, devices, detections, incidents and a car link to three kinds of clients within one challenge season, with security controls applied consistently.

## Decision

Build a single NestJS application. Each business module keeps the same four layers: `domain` (rules without framework code), `application` (use cases and jobs), `infrastructure` (Prisma and external adapters) and `presentation` (controllers, DTOs, guards). Cross-cutting controls are global guards, a global validation pipe and one exception filter.

## Consequences

- One deployable image, one database schema, one place to enforce authentication, CSRF, rate limits and account state.
- Background jobs (safety worker, retention) run in the API process; only one instance may run the safety worker.
- Scaling out needs shared rate-limit storage first: counters are in memory, and the Redis storage is not implemented.
