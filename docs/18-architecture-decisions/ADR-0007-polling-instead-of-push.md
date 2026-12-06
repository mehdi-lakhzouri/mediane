---
title: "Polling instead of push notifications"
document_id: MED-ADR-0007
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0007: Polling instead of push notifications

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-12-03 (Firebase declined) | `driver_health_app` providers; [mobile app](../06-mobile/README.md#data-refresh) |

## Context

Push notifications need Firebase (FCM) or APNs credentials, a token lifecycle and a third-party processor for alert content. The demonstrator runs with the app in the foreground.

## Decision

The app polls: active incident every 2 s, remote car state every 2 s, home dashboard every 15 s (5 s during an incident). No push provider is integrated.

## Consequences

- No additional processor receives health or incident data.
- Alerts are not received while the app is closed; emergency contacts are reached by SMS instead.
- Polling load grows with the number of open apps; acceptable for a single instance at demonstration scale.
