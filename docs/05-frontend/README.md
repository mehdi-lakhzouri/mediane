---
title: Web console (Next.js)
document_id: MED-FE-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production (Vercel)
validation_scope: source code; CI lint, types, build and 34 Playwright tests
classification: public-sanitized
---

# Web console (Next.js)

The web console is the administrators' client. It also hosts the public pages: landing page, Android
download page, and the landing pages of links meant for the mobile app.

## Stack

| Concern | Choice |
| --- | --- |
| Framework | Next.js 16.4 (App Router), React 19.3, TypeScript |
| Styling | Tailwind CSS 4, shared components in `frontend/packages/ui` (`@repo/ui`) |
| Monorepo | pnpm workspace with Turborepo (`apps/web`, `packages/ui`, `packages/eslint-config`, `packages/typescript-config`) |
| Tables, forms | TanStack Table, `input-otp`, `react-phone-number-input`, `qrcode` |
| Motion, icons | Framer Motion, Lucide |
| Languages | English (default) and French, chosen by the reader and kept for one year |
| Metrics | `prom-client` at `/api/internal/metrics`, only with `METRICS_ENABLED=1` (local) |
| Output | `standalone` server (container image `cabinguard-web`); production runs on Vercel |

## Routes (`frontend/apps/web/app`)

| Route | Audience | Purpose |
| --- | --- | --- |
| `/` (marketing) | Public | Landing page |
| `/mobile-download` | Public | Android APK download with SHA-256 and signer fingerprint |
| `/sign-in`, `/forgot-password`, `/reset-password` | Administrators | Authentication |
| `/mfa/setup`, `/mfa/verify` | Administrators | TOTP setup and challenge |
| `/accept-invitation`, `/change-password` | Invited users | Onboarding |
| `/mobile/[...path]` | Drivers without the app | Fallback for Android App Links (not indexed; the fragment may carry a one-time token) |
| `/dashboard` | Administrators | Overview |
| `/dashboard/drivers`, `/dashboard/invitations` | Administrators | Accounts and invitations |
| `/dashboard/families` | Administrators | Families and members |
| `/dashboard/health` | Administrators | Cabin units: registration, pairing, secrets, monitoring |
| `/dashboard/incidents` | Administrators | Incidents and their timeline |
| `/dashboard/audit` | Administrators | Audit trail |
| `/dashboard/profile`, `/dashboard/settings` | Administrators | Own profile, security settings (MFA, sessions) |

`/.well-known/assetlinks.json` declares the Android package `com.cabinguard.mobile` and its signing
certificate for App Links.

## API access

- In production the browser calls `/api/v1` on the console's own origin; a Vercel rewrite forwards to
  `API_PROXY_TARGET` (the VPS). The build fails if `NEXT_PUBLIC_API_BASE_URL=/api/v1` is set without a
  valid HTTPS `API_PROXY_TARGET` (origin only, no path or credentials).
- Session cookies are `HttpOnly`: JavaScript never sees the access or refresh token. The CSRF token is
  read from its cookie, or fetched from `GET /auth/csrf` when missing, and sent in a header.
- A 401 triggers one silent `POST /auth/refresh` and one retry (`lib/api/client.ts`), except on the
  authentication endpoints themselves.
- API error codes are translated for the reader (`lib/i18n/api-errors.ts`).

## Security headers (`next.config.js`)

| Header | Value |
| --- | --- |
| Content-Security-Policy | `default-src 'self'`; scripts `'self' 'unsafe-inline'`; styles `'self' 'unsafe-inline'`; `connect-src 'self'` (+ API origin when direct); `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'` |
| X-Frame-Options | `DENY` |
| Referrer-Policy | `strict-origin-when-cross-origin` |
| Permissions-Policy | camera, microphone, geolocation, payment, USB disabled |
| Cross-Origin-Opener-Policy | `same-origin` |
| Strict-Transport-Security | 2 years, subdomains (outside development) |
| `X-Powered-By` | Removed |

`'unsafe-inline'` scripts remain because Next.js streams inline scripts and the root layout sets the
theme inline; a nonce-based policy needs dynamic rendering of every page
([R-10](../10-cybersecurity/risk-register.md)).

## Build and deployment

See the [deployment runbook](../17-operations/deployment-runbook.md#console-vercel). Locally:

```bash
cd frontend && pnpm install && pnpm dev       # http://localhost:3000, API at http://localhost:4000/api/v1
```

## Tests

Playwright specs in `apps/web/e2e/specs` (34 tests in CI), plus manual checks and screenshot scripts
(`*.check.mjs`, `*.shots.mjs`). Lint and type checks run in CI.
