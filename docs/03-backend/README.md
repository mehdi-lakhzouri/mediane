---
title: Backend (NestJS API)
document_id: MED-BE-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production (VPS, image cabinguard-backend)
validation_scope: source code; CI unit and e2e tests on 741523d
classification: public-sanitized
---

# Backend (NestJS API)

The API is the single source of truth for accounts, families, devices, detections, incidents,
emergency notifications and the robot car link. It serves the web console, the mobile app, the cabin
unit and the car gateway under `/api/v1`.

## Stack

| Concern | Choice |
| --- | --- |
| Framework | NestJS 11 on Express, TypeScript |
| Database | PostgreSQL through Prisma 7 (`@prisma/adapter-pg`); Supabase in production |
| Authentication | `@nestjs/jwt` + Passport JWT, Argon2id, TOTP, HMAC for devices |
| Rate limiting | `@nestjs/throttler` with named policies |
| HTTP security | Helmet, explicit CORS allow-list, cookie parser, CSRF guard |
| Logs | Pino (`nestjs-pino`), JSON, redaction in serializers |
| Metrics | `prom-client` on a separate listener |
| E-mail | `@nestjs-modules/mailer` + Nodemailer, Handlebars templates |
| SMS | TextBee HTTP API |
| Files | Local disk or S3 (`@aws-sdk/client-s3`), avatars re-encoded with `sharp` |
| CLI | `nest-commander`: `admin:create`, `device:register`, `device:simulate` |

## Code organisation

Each module under `backend/src/modules/` follows the same layers:

| Layer | Content |
| --- | --- |
| `domain` | Entities, value objects, policies, repository interfaces; no framework code |
| `application` | Use cases (services), jobs, ports |
| `infrastructure` | Prisma repositories, ciphers, external adapters |
| `presentation` | Controllers, DTOs, guards, decorators |

| Module | Responsibility |
| --- | --- |
| `auth`, `sessions`, `mfa`, `security` | Sign-in, tokens and sessions, TOTP and recovery codes, password hashing, CSRF, rate-limit policies |
| `users`, `invitations`, `profiles` | Accounts and account states, e-mail invitations, driver profile and emergency contacts |
| `admin` | Administrator console endpoints (users, devices, families, incidents) |
| `families` | Families, join codes, join requests, sharing consents |
| `devices` | Cabin units: registration, pairing, secrets, signatures, heartbeats, runtime health |
| `safety` | Medical events, incidents, escalation worker, emergency notifications, retention |
| `vehicle` | Car status, car commands, car timeline, retention |
| `notifications` | In-app notification center and preferences, retention |
| `mobile` | Mobile bootstrap (versions, features, maintenance) and dashboard |
| `audit` | Append-only audit trail |
| `mail`, `storage`, `health` | E-mail adapter, file storage and signed links, health check |

Cross-cutting code: `src/common/` (errors, response envelope, validation, request context),
`src/infrastructure/` (Pino logging, metrics, Prisma, security event log), `src/config/` (validated
environment).

## Background work (in the API process)

| Job | Interval | Purpose |
| --- | --- | --- |
| Safety worker | `SAFETY_WORKER_INTERVAL_MS` (2 s) | Escalates unanswered incidents, delivers alerts and all-clears through the outbox with a lease |
| Safety retention | Hourly | Purges medical event details, incident locations, old incidents, expired nonces |
| Car retention | Hourly | Purges the car timeline and settled commands |
| Notification retention | Hourly | Purges notifications older than 90 days |

Only one API instance should run the safety worker (`SAFETY_WORKER_ENABLED`).

Rate-limit counters are kept **in memory**: they reset when the API restarts and are not shared
between instances. Production runs a single instance. The local Compose file starts a Redis container,
but the API does not use it yet (a Redis throttler storage is the documented path to several
instances).

## Documents

| Document | Content |
| --- | --- |
| [api-reference.md](api-reference.md) | Generated: 115 routes in 26 controllers with authentication, roles, states, CSRF, rate limit and privacy event |
| [authentication-and-authorization.md](authentication-and-authorization.md) | Guards, channels, sign-in, sessions, device signatures |
| [validation-and-error-handling.md](validation-and-error-handling.md) | Validation pipe, response envelope, error codes |
| [configuration.md](configuration.md) | Environment variables and the production guard |
| [../15-siem-and-soc/application-security-events.md](../15-siem-and-soc/application-security-events.md) | Security event log |

## Run locally

```bash
cd docker && docker compose up -d          # PostgreSQL, Redis (unused by the API), Mailpit
cd backend && cp .env.example .env         # fill the secrets
npm ci && npx prisma migrate deploy && npm run start:dev
npm run cli -- admin:create                # first administrator
```

Swagger UI is available locally when `SWAGGER_ENABLED=true`; it is refused in production.
