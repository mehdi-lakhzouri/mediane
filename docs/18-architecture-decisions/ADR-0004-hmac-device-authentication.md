---
title: "HMAC request signatures for cabin units"
document_id: MED-ADR-0004
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0004: HMAC request signatures for cabin units

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-10-03 (`20261003212329_safety_events`) | `backend/src/modules/devices`, [device authentication](../03-backend/authentication-and-authorization.md#device-authentication) |

## Context

Cabin units are unattended machines without a user session. Mutual TLS would need a private PKI and client-certificate handling at the proxy; the units only need to prove possession of a per-unit secret.

## Decision

Each unit signs every request with HMAC-SHA256 over method, path, timestamp, nonce and body hash. The server accepts a ±300 s clock window, stores each nonce once, and keeps the unit secret encrypted with AES-256-GCM so it can verify signatures. HTTPS is required in production.

## Consequences

- Replay of a captured request fails (nonce) and old requests expire (timestamp).
- The secret is shown once at registration or renewal; a leaked secret is revoked by renewing it from the console.
- Anyone holding the secret can sign: the laptop that stores `.gateway/units/` must be protected.
