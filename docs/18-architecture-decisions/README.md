---
title: Architecture decision records
document_id: MED-ADR-000
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: retrospective records
deployment_status: not applicable
validation_scope: repository and its history
classification: public-sanitized
---

# Architecture decision records

These records were written retrospectively on 2026-12-06 from the code, the commits and the
deployment history. Each one states the context, the decision and its consequences, and points to the
evidence. A decision that changes later gets a new record that supersedes the old one.

| Record | Decision | Status | Decided |
| --- | --- | --- | --- |
| [ADR-0001](ADR-0001-modular-monolith-api.md) | One modular NestJS API with layered modules | Accepted | 2026-10-01 |
| [ADR-0002](ADR-0002-postgresql-on-supabase-session-pooler.md) | PostgreSQL on Supabase through the session pooler with verify-full TLS | Accepted | 2026-12-01 |
| [ADR-0003](ADR-0003-one-client-channel-per-role.md) | One client channel per role | Accepted | 2026-10-02 |
| [ADR-0004](ADR-0004-hmac-device-authentication.md) | HMAC request signatures for cabin units | Accepted | 2026-10-03 |
| [ADR-0005](ADR-0005-server-decided-severity-and-non-actionable-replay.md) | Severity decided by the server; replayed detections never open incidents | Accepted | 2026-11-16 |
| [ADR-0006](ADR-0006-emergency-dispatch-outbox-with-lease.md) | Emergency dispatch through an outbox with a lease | Accepted | 2026-10-03 |
| [ADR-0007](ADR-0007-polling-instead-of-push.md) | Polling instead of push notifications | Accepted, partly superseded by FCM (2026-12-08) | 2026-12-03 |
| [ADR-0008](ADR-0008-api-on-vps-console-on-vercel.md) | API on a VPS, console on Vercel with a same-origin rewrite | Accepted | 2026-11-17 |
| [ADR-0009](ADR-0009-car-link-through-the-gateway-ecu.md) | Robot car linked through the gateway ECU with a derived key | Accepted | 2026-12-03 |
| [ADR-0010](ADR-0010-structured-security-event-log.md) | Structured security event log for the SIEM | Accepted | 2026-12-05 |
| [ADR-0011](ADR-0011-separate-soc-vm-over-tailscale.md) | Separate SOC VM reached over Tailscale | Accepted | 2026-12-05 |
| [ADR-0012](ADR-0012-active-response-disabled.md) | Wazuh Active Response disabled | Accepted | 2026-12-05 |
| [ADR-0013](ADR-0013-signed-container-supply-chain.md) | Signed container images with SBOM and provenance | Accepted | 2026-10-17 |
| [ADR-0014](ADR-0014-ai-service-off-the-production-host.md) | AI service removed from the production host | Accepted | 2026-12-03 |
