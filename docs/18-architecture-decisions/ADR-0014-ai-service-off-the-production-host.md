---
title: "AI service removed from the production host"
document_id: MED-ADR-0014
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0014: AI service removed from the production host

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-12-03 (`f368fc7`) | Commit `f368fc7`, [AI module](../08-ai/README.md) |

## Context

The AI service ran on the VPS for two days (`be30b29`, 2026-12-01). The models replay public datasets, and the demonstration needs them on the laptop that also drives the robot car over USB.

## Decision

Remove the AI service, its image, its Prometheus target and its log stage from the production deployment. The cabin unit runs on a laptop and talks to the API through the signed gateway. Local monitoring (`job="ai"`) is kept.

## Consequences

- Less memory pressure and attack surface on the VPS.
- The production Prometheus has no `ai` job; AI health reaches the console through signed heartbeats.
