---
title: Authentication and authorization
document_id: MED-BE-002
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: unit and e2e tests; lab campaign 2026-12-06
classification: public-sanitized
---

# Authentication and authorization

## Request pipeline

Global guards run in this order for every route (`app.module.ts`):

```mermaid
flowchart LR
  T[ThrottlerGuard] --> C[CsrfGuard] --> J[JwtAuthGuard] --> R[RolesGuard] --> A[AccountStateGuard] --> H[Handler]
```

| Guard | Decision | Opt-out |
| --- | --- | --- |
| `ThrottlerGuard` | Default 100 requests / 60 s, or the route's named policy | — |
| `CsrfGuard` | State-changing cookie requests need an allowed `Origin`/`Referer` and a valid signed double-submit token | `@SkipCsrf()`; Bearer-only and device requests are exempt |
| `JwtAuthGuard` | Valid access token from the `__Host-cg_at` cookie (web) or `Authorization: Bearer` (mobile), bound to an active session of the matching channel | `@Public()` |
| `RolesGuard` | `@Roles(ADMIN)` or `@Roles(DRIVER)` on the route or controller | No decorator = any authenticated role |
| `AccountStateGuard` | Only `ACTIVE` accounts, unless `@AllowAccountStates(...)` lists onboarding states | `@AllowAnyAuthenticatedState()` |

Device routes use `@DeviceAuth(credential)`, which combines `@Public()`, `@SkipCsrf()` and the
`DeviceAuthGuard` (HMAC signatures). Every route's guards are listed in the generated
[API reference](api-reference.md).

## Clients and channels

| Client | Credential | Session channel |
| --- | --- | --- |
| Web console (administrators) | Cookies `__Host-cg_at` (access), `__Secure-cg_rt` (refresh, path `/api/v1/auth`), `__Host-cg_csrf`; `HttpOnly`, `Secure`, `SameSite=Strict` | `WEB` |
| Mobile app (drivers) | Bearer access token; refresh token in platform secure storage | `MOBILE` |
| Cabin unit, car gateway | HMAC signature with a unit key or a car key | none (stateless) |

A session is bound to its channel at sign-in: a web session cannot be used with a Bearer token and a
mobile token cannot be sent as a cookie. Each role has exactly one client: administrators sign in on
the web console, drivers in the mobile app (`USE_WEB_CONSOLE` / `USE_MOBILE_APP`, returned only after a
correct password). The rule is enforced at sign-in, on refresh and on every authenticated request.

## Sign-in

1. Credentials are checked against the Argon2id hash (64 MiB, 3 iterations, parallelism 4). Passwords
   are 12 to 128 characters.
2. Failures return the same `INVALID_CREDENTIALS` error whatever the cause. After 5 consecutive
   failures the account is locked for 15 minutes (`failedLoginAttempts`, `lockedUntil`); the route is
   also limited to 5 requests per minute per address (block 300 s).
3. With MFA enabled, the response is an MFA challenge (5 minutes, 5 attempts) to complete with a TOTP
   code or one of 10 single-use recovery codes.
4. Success opens a refresh session and issues a JWT access token (HS256, 15 minutes).

MFA is available to every account and optional for every role, including administrators (risk
[R-16](../10-cybersecurity/risk-register.md)). An administrator can reset another user's MFA.

## Sessions

| Property | Value |
| --- | --- |
| Refresh rotation | Every refresh issues a new token; the previous hash is kept |
| Reuse detection | Presenting a rotated token more than 10 s after rotation revokes the whole session (`TOKEN_REUSE_DETECTED`) and emits `security.refresh_token_reuse_detected` |
| Idle limits | 7 days; 30 minutes for web sessions |
| Absolute limit | 30 days |
| "Keep me signed in" off | Browser-session cookies; server-side limits still apply |
| Revocation | Sign-out, sign-out everywhere, revoke one session, password change, suspension, deletion, administrator action |

## Account states

`AccountState` is derived from stored facts (`modules/users/domain/account-state.ts`):
`PASSWORD_CHANGE_REQUIRED` (temporary password), `MFA_SETUP_REQUIRED` (for roles in
`MFA_REQUIRED_ROLES`, currently none), `PROFILE_SETUP_REQUIRED` (drivers without a completed profile),
`ACTIVE`, plus `INVITED`, `SUSPENDED` and `DELETED`. Onboarding routes allow the intermediate states;
everything else requires `ACTIVE`.

## Device authentication

| Element | Value |
| --- | --- |
| Canonical string | `METHOD\nPATH\nTIMESTAMP\nNONCE\nsha256(body)` |
| Signature | HMAC-SHA256 with the unit secret (or the car key), constant-time comparison |
| Window | ±300 s (`DEVICE_SIGNATURE_WINDOW_SECONDS`) |
| Replay | Nonce stored per device until the window ends; a second use is `nonce_replayed` |
| Car key | `HMAC(unit secret, "cabinguard/car-link/v1")`, accepted only on `POST /device/car/status` |
| Signed replies | `x-reply-signature = HMAC(car key, "cabinguard/car-reply/v1\n<nonce>\n<command id>\n<kind>")` |
| Transport | HTTPS required in production (`iot.insecure_transport` otherwise) |
| Abuse limits | 600 requests/min per address, 240 per unit, 120 per car; 20 bad signatures in 5 min block the address for 15 min |

## Rate-limit policies

The 18 named policies (sign-in, refresh, password reset and change, invitations, CSRF token, profile,
avatar, MFA, family join, device, safety actions) are listed with their limits in the
[API reference](api-reference.md#rate-limit-policies). The `TODO` about account lockout in
`rate-limit.policies.ts` is outdated: lockout is implemented in the authentication and MFA services.

## Verification

`auth.service.spec.ts`, `sessions.service.spec.ts`, `totp.spec.ts`, `account-state.spec.ts`,
`device-signature.spec.ts`, `device-authenticator.spec.ts`, `device-auth.guard.spec.ts`,
`device-rate-limiter.spec.ts`; e2e suites `auth`, `mfa`, `mobile-onboarding`, `vehicle`; SIEM
campaign scenarios IAM-01 to IAM-15 and IOT-00 to IOT-16.
