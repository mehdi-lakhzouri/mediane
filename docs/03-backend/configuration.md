---
title: Backend configuration
document_id: MED-BE-004
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production and local
validation_scope: backend/src/config/env.validation.ts and its unit tests
classification: public-sanitized
---

# Backend configuration

All configuration comes from environment variables, validated at start-up by
`backend/src/config/env.validation.ts` (class-validator). The API refuses to start when a value is
missing, malformed or unsafe for production. Templates: `backend/.env.example` (local) and
`deploy/production.env.example` (VPS). Values are never committed; this page lists **names and
defaults only**.

## Groups

| Group | Variables (default) |
| --- | --- |
| Runtime | `NODE_ENV` (development), `PORT` (3000), `LOG_LEVEL` (info), `LOG_FILE` |
| HTTP | `CORS_ORIGINS` (required), `FRONTEND_URL` (required), `API_PUBLIC_URL`, `TRUST_PROXY` (0), `SWAGGER_ENABLED` (false); request body limit fixed at 100 kB in `app.config.ts` |
| Database | `DATABASE_URL` (required) |
| Tokens and sessions | `JWT_ACCESS_SECRET`, `TOKEN_HASH_SECRET` (required, must differ), `JWT_ACCESS_TTL_SECONDS` (900), `JWT_ISSUER`, `JWT_AUDIENCE`, `REFRESH_SESSION_IDLE_TTL_SECONDS` (7 days), `WEB_SESSION_IDLE_TTL_SECONDS` (30 min), `REFRESH_SESSION_ABSOLUTE_TTL_SECONDS` (30 days), `COOKIE_SECURE` (true), `COOKIE_SAME_SITE` (strict) |
| Encryption | `MFA_ENCRYPTION_KEY` (32 bytes, must not reuse another secret), `DEVICE_ENCRYPTION_KEY` (32 bytes; derived from the MFA key when absent), `MFA_ISSUER` |
| Devices | `DEVICE_SIGNATURE_WINDOW_SECONDS` (300) |
| Safety | `SAFETY_CRITICAL_RESPONSE_SECONDS` (20), `SAFETY_URGENT_RESPONSE_SECONDS` (20), `SAFETY_WORKER_ENABLED` (true), `SAFETY_WORKER_INTERVAL_MS` (2,000), `SAFETY_AUTO_CLOSE_HOURS` (24), `SAFETY_EVENT_RETENTION_DAYS` (90), `SAFETY_INCIDENT_RETENTION_DAYS` (365, ≥ event retention), `SAFETY_DEMO_REPLAY_ACTIONABLE` (false; demonstration only, lets a replayed detection raise a real alert — see [ADR-0005](../18-architecture-decisions/ADR-0005-server-decided-severity-and-non-actionable-replay.md)) |
| Invitations and links | `INVITATION_TTL_SECONDS` (72 h), `PASSWORD_RESET_TTL_SECONDS` (30 min), `MOBILE_LINK_URL`, `FAMILY_INVITE_URL` |
| Mobile bootstrap | `MOBILE_MINIMUM_SUPPORTED_VERSION`, `MOBILE_LATEST_VERSION`, `MOBILE_MAINTENANCE` (+ message, end time), terms and privacy versions and URLs, `MOBILE_SELF_REGISTRATION` (false), `MOBILE_BIOMETRIC_UNLOCK` (true), `MOBILE_FAMILY_JOIN` (true) |
| E-mail | `MAIL_HOST`, `MAIL_FROM` (required), `MAIL_PORT` (587), `MAIL_SECURE`, `MAIL_USER`, `MAIL_PASSWORD` |
| SMS | `TEXTBEE_API_KEY` (empty = SMS only logged), `TEXTBEE_DEVICE_ID`, `TEXTBEE_API_URL` |
| Storage | `STORAGE_DRIVER` (local), `STORAGE_LOCAL_DIR`, `STORAGE_LOCAL_IN_PRODUCTION` (false), `S3_*` |
| Rate limiting | `THROTTLE_DEFAULT_TTL_SECONDS` (60), `THROTTLE_DEFAULT_LIMIT` (100) |
| Observability | `METRICS_ENABLED` (true), `METRICS_HOST` (127.0.0.1), `METRICS_PORT` (9464, must differ from `PORT`) |
| Security log | `SECURITY_LOG_FILE` (set by the SIEM overlay) |
| Push notifications | `PUSH_FCM_ENABLED` (false), `FIREBASE_PROJECT_ID` (required when enabled), `GOOGLE_APPLICATION_CREDENTIALS` (absolute path; required when enabled in production, set by `compose.push.yaml`), `PUSH_IDENTIFIER_ENCRYPTION_KEY` (32 bytes; derived from the MFA key when absent). See [Firebase integration](../FIREBASE_INTEGRATION.md) |

## Production guard

With `NODE_ENV=production` the API also requires:

- `COOKIE_SECURE=true` and `SWAGGER_ENABLED=false`;
- `https://` for every `CORS_ORIGINS` entry, `FRONTEND_URL` and `API_PUBLIC_URL`;
- `TRUST_PROXY` ≥ 1 (the API runs behind Caddy);
- `STORAGE_DRIVER=s3`, or an explicit `STORAGE_LOCAL_IN_PRODUCTION=true` (the production VPS uses the
  local driver with this flag, observed).

Cross-checks in every environment: idle session lifetimes ≤ absolute lifetime; distinct JWT and token
hash secrets; 32-byte encryption keys; `TEXTBEE_DEVICE_ID` needs `TEXTBEE_API_KEY`; S3 settings
complete when S3 is selected; push enabled needs `FIREBASE_PROJECT_ID`, and in production a credential path. Tests: `env.validation.spec.ts`.

## Secrets in production

On the VPS the values live in `deploy/.env` (mode 600, outside Git). `deploy.sh` writes the
observability secrets into `deploy/secrets/` as Docker secret files. Rotating `JWT_ACCESS_SECRET` ends
all access tokens; rotating `TOKEN_HASH_SECRET` invalidates every refresh session, invitation and reset
link; rotating `MFA_ENCRYPTION_KEY` or `DEVICE_ENCRYPTION_KEY` makes stored MFA and device secrets
unreadable, so they cannot be rotated without a re-encryption step (not implemented).
