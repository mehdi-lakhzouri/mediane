---
title: Security controls matrix
document_id: MED-SEC-005
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: n/a
deployment_status: production and prototype
validation_scope: each row names its implementation and the test, CI job or observation that verifies it
classification: public-sanitized
---

# Security controls matrix

Status: **Implemented** (in code or configuration, with verification), **Partial**, **Planned**,
**Not implemented**. "Verification" names the automated test, CI job or observation; a control with no
verification is marked as such.

## Identity and access

| ID | Control | Implementation | Verification | Status |
| --- | --- | --- | --- | --- |
| C-IAM-01 | Password hashing with Argon2id (64 MiB, t=3, p=4), length 12–128 | `modules/auth` | `auth.service.spec.ts`, `auth.e2e-spec.ts` | Implemented |
| C-IAM-02 | Sign-in rate limit (5/60 s, block 300 s) and account lockout (5 failures, 15 min) | `rate-limit.policies.ts`, `auth.service` | `auth.e2e-spec.ts`; campaign 2026-12-06 (P-IAM-05, IAM-13) | Implemented |
| C-IAM-03 | TOTP MFA with encrypted secrets, 5-minute challenges, 5 attempts, 10 recovery codes | `modules/mfa` | `totp.spec.ts`, `mfa.e2e-spec.ts` | Implemented |
| C-IAM-04 | MFA mandatory for administrators | `MFA_REQUIRED_ROLES` | — | **Not implemented** (optional since `5f75f0c`, R-16) |
| C-IAM-05 | Short access tokens (JWT HS256, 900 s) and rotating refresh tokens with reuse detection | `modules/sessions` | `sessions.service.spec.ts`; campaign IAM-09 | Implemented |
| C-IAM-06 | Session idle (7 days; web 30 min) and absolute (30 days) limits | `modules/sessions` | `sessions.service.spec.ts` | Implemented |
| C-IAM-07 | Channel binding: web sessions by cookie only, mobile by Bearer only; administrators on the web console only | `SessionChannel`, channel policy | `auth.e2e-spec.ts` | Implemented |
| C-IAM-08 | Role-based authorization and account-state gating (global guards) | `RolesGuard`, `AccountStateGuard` | `account-state.spec.ts`, `admin-users.e2e-spec.ts` | Implemented |
| C-IAM-09 | Breached-password check | — | — | Not implemented (R-15) |

## Web and API

| ID | Control | Implementation | Verification | Status |
| --- | --- | --- | --- | --- |
| C-WEB-01 | Cookies `__Host-`/`__Secure-`, `HttpOnly`, `Secure`, `SameSite=Strict`; refresh cookie scoped to `/api/v1/auth` | `auth-cookie.service.ts` | `auth.e2e-spec.ts` | Implemented |
| C-WEB-02 | CSRF: Origin/Referer allow-list and signed double-submit token; Bearer and device requests exempt | `CsrfGuard` | `auth.e2e-spec.ts`; campaign P-API-03 | Implemented |
| C-WEB-03 | Input validation (whitelist, forbid unknown properties and values, explicit transformation only, no input echoed in errors) | `common/http/validation/validation.pipe.ts` | e2e suites | Implemented |
| C-WEB-04 | Uniform error envelope without stack traces or internals | `AllExceptionsFilter` | `all-exceptions.filter.spec.ts` | Implemented |
| C-WEB-05 | API security headers (CSP `default-src 'none'`, HSTS 1 year, nosniff, frame and referrer policies) | Helmet in `main.ts`, Caddy | Observed with `curl -I` 2026-12-06 | Implemented |
| C-WEB-06 | Console CSP without `'unsafe-inline'` scripts | `next.config.js` | ZAP | **Partial** (R-10) |
| C-WEB-07 | Rate limiting: global 100/60 s plus 18 named policies | `ThrottlerModule`, policies | e2e suites; campaign | Implemented |
| C-WEB-08 | Production configuration guard (secure cookies, Swagger off, HTTPS origins, trusted proxy, storage driver) | `env.validation.ts` | `env.validation.spec.ts` | Implemented |
| C-WEB-09 | Signed, expiring links for stored files | `local-files.controller.ts` | `mobile-onboarding.e2e-spec.ts` (link format, unsigned request refused) | Implemented |

## Devices and vehicle

| ID | Control | Implementation | Verification | Status |
| --- | --- | --- | --- | --- |
| C-DEV-01 | HMAC-SHA256 request signatures with timestamp window (300 s) and single-use nonces | `device-signature.ts`, `device-authenticator` | `device-signature.spec.ts`, `device-authenticator.spec.ts`; campaign IOT-01..05 | Implemented |
| C-DEV-02 | Device secrets encrypted at rest (AES-256-GCM, device ID as associated data) | `device-secret.cipher.ts` | `device-secret.cipher.spec.ts` | Implemented (tag length not pinned, R-12) |
| C-DEV-03 | Device quotas and address lock-out (20 bad signatures / 5 min → 15 min) | `device-rate-limiter` | `device-rate-limiter.spec.ts`; campaign IOT-16 | Implemented |
| C-DEV-04 | HTTPS required for device requests in production | Device guard | Campaign IOT-06 | Implemented |
| C-DEV-05 | Separate one-way car key, accepted on the car status route only | `DeviceCredential.CAR` | `device-auth.guard.spec.ts`, `vehicle.e2e-spec.ts` | Implemented |
| C-DEV-06 | Signed replies to the car; at most one pending command; 30 s command lifetime | `vehicle` module | `car.service.spec.ts`, `vehicle.e2e-spec.ts` | Implemented |
| C-DEV-07 | Server certificate and host-name verification on the ESP32 | `firmware/sensor_ecu` (`cloud_link.h`) | `firmware/test_tls` bench sketch (manual) | Implemented (manual test) |
| C-DEV-08 | ESP-NOW encryption with keys kept out of source control | `firmware/*` | — | **Not implemented** (keys in Git, R-30) |
| C-DEV-09 | ESP32 secure boot and flash encryption | — | — | Not implemented (R-31) |
| C-DEV-10 | Authenticated messages between ECUs (SecOC-style) | — | — | Not implemented (R-32) |
| C-DEV-11 | BLE provisioning only over an encrypted, MITM-protected link (static PIN) | `firmware/sensor_ecu` | Manual | Implemented |

## Data protection

| ID | Control | Implementation | Verification | Status |
| --- | --- | --- | --- | --- |
| C-DAT-01 | Secrets in logs removed by serializers; no personal data in metrics labels | `pino-options`, `app-metrics` | `pino-options.spec.ts`, `app-metrics.spec.ts` | Implemented |
| C-DAT-02 | Audit trail append-only, metadata sanitized | `audit` module | `audit.service.spec.ts`, `sanitize-metadata.spec.ts` | Implemented |
| C-DAT-03 | Sensitive-data access events (`privacy.*`) | `SensitiveDataAccessInterceptor` | `sensitive-data-access.spec.ts`; campaign PRV-01..07 | Implemented |
| C-DAT-04 | Retention purge of medical events, car timeline and notifications | `safety-retention.service`, `car-retention.job` | `safety-retention.service.spec.ts`, `car-retention.job.spec.ts` | Implemented |
| C-DAT-05 | Database connection over TLS `verify-full` with a pinned CA | `deploy/supabase-ca.crt`, `DATABASE_URL` | Observed configuration | Implemented |
| C-DAT-06 | Backups with tested restore | — | — | Not implemented (R-20) |

## Platform and supply chain

| ID | Control | Implementation | Verification | Status |
| --- | --- | --- | --- | --- |
| C-PLT-01 | Distroless API image, uid 65532, read-only root, all capabilities dropped, `no-new-privileges` | `backend/Dockerfile`, Compose | Observed `docker inspect` 2026-12-06 | Implemented |
| C-PLT-02 | Images pinned by digest, signed with cosign, SBOM attested | `containers.yml` | `cosign verify` at deployment 2026-12-05 | Implemented |
| C-PLT-03 | SAST, secrets, dependency and image scanning in CI | `security.yml`, `containers.yml` | Workflow runs | **Partial** (audit mode, R-02) |
| C-PLT-04 | DAST nightly | `dast.yml` | ZAP report 2026-12-06 (0 high) | Implemented (two scheduled failures on 2026-12-04/05) |
| C-PLT-05 | Branch protection on the deployment repository | — | GitHub API | Not implemented (R-01) |
| C-PLT-06 | Host firewall, SSH keys only, fail2ban, AppArmor, unattended upgrades | VPS | Observed 2026-12-06 | Implemented (root login by key allowed, R-21) |
| C-PLT-07 | Private SIEM transport (Tailscale), no public SOC port | Tailscale, Wazuh | Observed 2026-12-06 | Implemented |
| C-PLT-08 | File integrity monitoring of deployment files, secrets and system configuration without content capture | Wazuh shared `agent.conf` | Configuration observed; alerts pending export | Implemented (results pending) |

## Detection and response

| ID | Control | Implementation | Verification | Status |
| --- | --- | --- | --- | --- |
| C-DET-01 | Structured security event log (`mediane.security/1`, 74 actions) | `security-events` | `security-event.spec.ts`, `security-events.e2e-spec.ts`, `siem-artifacts.e2e-spec.ts` | Implemented |
| C-DET-02 | Volume alerts on authentication, device and access failures | Prometheus `security.yml` | `promtool check rules` | Implemented |
| C-DET-03 | SIEM rules and correlation on the SOC | Wazuh custom rules ([catalog](../15-siem-and-soc/custom-rules-catalog.md)) | 74/74 synthetic tests; 9 rules validated on production events (SOC export of 2026-12-06) | Implemented (gaps: scanner path list, invitation enumeration without session) |
| C-DET-04 | Automated response | Wazuh Active Response | — | Not implemented by decision ([ADR-0012](../18-architecture-decisions/ADR-0012-active-response-disabled.md)) |
