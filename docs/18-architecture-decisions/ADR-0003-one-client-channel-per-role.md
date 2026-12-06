---
title: "One client channel per role"
document_id: MED-ADR-0003
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0003: One client channel per role

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-10-02 (`79749a5`) | `backend/src/modules/auth/domain/channel-policy.ts` |

## Context

Administrators and drivers have different risks: administrators see every account, drivers only their own data. Browser sessions need cookies and CSRF protection; a mobile app needs bearer tokens in secure storage.

## Decision

Bind each role to one channel: `ADMIN` uses the web console (`USE_WEB_CONSOLE`, `HttpOnly` cookies, CSRF), `DRIVER` uses the mobile app (`USE_MOBILE_APP`, bearer tokens). The channel is returned only after a correct password and is checked at sign-in, at refresh and on every request.

## Consequences

- A stolen driver token cannot open the console, and an administrator cannot use the mobile API.
- Family members are drivers: there is no separate family portal.
- Two-step verification is available to both roles but not required (`MFA_REQUIRED_ROLES` is empty, [R-16](../10-cybersecurity/risk-register.md#application)).
