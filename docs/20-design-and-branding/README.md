---
title: Design and branding
document_id: MED-DSN-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: brand applied in the app and the console; mockups are concept material
deployment_status: production (app 1.2.0, console)
validation_scope: design folder, app theme code, console layout
classification: public-sanitized
---

# Design and branding

## Name

The product was renamed from **CabinGuard** to **Mediane** on 2026-11-16 (commit `5ebecf3`) across
all surfaces. Technical identifiers keep the former name: the Android package
`com.cabinguard.mobile`, image names (`cabinguard-backend`, `cabinguard-web`) and some code
identifiers. Changing them would break installed apps, App Links and deployments.

## Assets (`design/`)

| Folder | Content | Status |
| --- | --- | --- |
| `design/brand/source` | Mediane wordmark on dark and on light, blue app icon | Current |
| `design/brand` | Former CabinGuard mark and app icon master | Historical |
| `design/brand/previews` | Mobile (alert, family, home, notifications, sharing) and web (dashboard, landing) previews | Current previews |
| `design/mobile-app` | 25 PNG mockups (853 × 1844): screens 01 to 24 of the authentication, family and dashboard flows, plus a second onboarding variant | Concept, see below |
| `design/architecture` | Two 1920 × 1080 architecture images, prompts, logo references | **Outdated**: inspected on 2026-12-01, they still show the AI service and PostgreSQL on the VPS |
| `design/promo`, `marketing/promo-video` | Promotional video and audio sources | Marketing material |

The mockups and architecture images were generated with an image model from written prompts
(recorded in `design/architecture/generation-prompts.txt`). Logos of third-party technologies in those
images are rendered reproductions, not the original vector artwork.

### Mobile mockups versus the implementation

The mockups were made before or alongside the backend. Where they differ, the implementation is the
reference:

| Mockup | Implementation |
| --- | --- |
| Register screen and sign-up OTP | No self-registration: accounts come from an administrator invitation |
| Family of eight members | At most 10 members |
| Accept or decline a family invitation | A driver sends a join request with a code or QR code; the owner approves |
| Screens 13 to 24 (password change, profile, contacts, photo, authenticator, recovery codes, family) | Implemented with their backend operations ([mobile app](../06-mobile/README.md)) |

Design direction kept from the mockup notes: decorative road and vehicle artwork, native controls, a
single accessible field behind the six OTP cells, explicit loading and error states, and a
confirmation gesture for SOS.

## Mobile visual system (`driver_health_app/lib/core/theme`)

| Token | Value |
| --- | --- |
| Navy 950 / 900 / 800 | `#031222` / `#071B30` / `#0D2947` |
| Cobalt | `#1268F3` |
| Cyan | `#16D9FF` |
| Mint | `#2EE6B8` |
| Coral | `#FF626B` |
| Amber | `#FFB020` |
| Ice | `#EAF4FF` |
| Slate | `#9EB3CC` |

Typography, bundled in the app (SIL Open Font License, nothing fetched at run time):

| Role | Typeface | Rule |
| --- | --- | --- |
| Interface text, alerts, instructions, SOS | Atkinson Hyperlegible Next | Designed so similar characters (I, l, 1, O, 0) cannot be confused |
| Codes to copy or type (recovery codes, authenticator keys) | Atkinson Hyperlegible Mono | — |
| Large titles of non-critical screens, greetings | Instrument Serif Italic | Never for alerts, instructions or SOS |

## Web console

Fonts Geist, Geist Mono and Manrope (`next/font`), Tailwind CSS 4 and shared components in
`frontend/packages/ui`. English is the default language; French is available
([web console](../05-frontend/README.md)).
