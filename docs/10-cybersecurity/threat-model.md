---
title: Threat model (STRIDE)
document_id: MED-SEC-002
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: n/a
deployment_status: production and prototype
validation_scope: controls verified in code and configuration; residual risks link to the risk register
classification: public-sanitized
---

# Threat model (STRIDE)

## Scope and assumptions

In scope: the NestJS API and its database, the web console, the mobile app, the cabin unit (Python
gateway on a laptop), the car gateway and drive ECUs (ESP32), the production VPS, the SOC link.

Assumptions:

- Attackers can reach the public API, the console and the public repositories (source code is public).
- Attackers may come within radio range of a vehicle (Wi-Fi, BLE, ESP-NOW).
- Physical access to the cabin unit or the ESP32 boards is possible for a prototype vehicle.
- Supabase, Vercel, GitHub, Let's Encrypt and Tailscale are trusted providers.
- The project handles health data of drivers; it does not claim conformity with any regulation
  ([privacy](../11-privacy-and-compliance/README.md)).

## Assets

| Asset | Why it matters |
| --- | --- |
| Medical events, incidents, vitals, location | Special-category personal data; drives emergency escalation |
| Emergency contacts and family links | Personal data of third parties |
| Accounts, sessions, MFA secrets, recovery codes | Account takeover leads to every other asset |
| Device and car secrets | Forge detections, SOS or car commands |
| Car commands (`EMERGENCY`, `RESET`) | Physically move or stop the robot car |
| Audit trail and security event log | Accountability and detection |
| Deployment pipeline and images | Code execution in production |

## Trust boundaries and data flows

```mermaid
flowchart LR
  subgraph Internet
    BR[Browser]
    MA[Mobile app]
  end
  subgraph Vehicle
    CU[Cabin unit: Python gateway + AI]
    GW[Car gateway ESP32]
    DE[Drive ECU ESP32]
  end
  subgraph Vercel
    WEB[Next.js console]
  end
  subgraph VPS
    CAD[Caddy]
    API[NestJS API]
  end
  DB[(Supabase)]
  SOC[Wazuh SOC]
  BR -- TB1 cookies + CSRF --> WEB -- rewrite --> CAD
  MA -- TB2 Bearer --> CAD
  CU -- TB3 HMAC unit key --> CAD
  GW -- TB4 HMAC car key, signed replies --> CAD
  GW -- TB5 ESP-NOW PMK/LMK --> DE
  CAD --> API -- TB6 TLS verify-full --> DB
  API -. logs .-> SOC
```

| Boundary | Crossing | Authentication | Integrity / confidentiality |
| --- | --- | --- | --- |
| TB1 | Browser → console → API | Session cookies (`__Host-`/`__Secure-`, `HttpOnly`, `SameSite=Strict`), optional TOTP MFA | HTTPS, CSRF Origin check + signed double-submit token |
| TB2 | Mobile app → API | Bearer access token (15 min) + rotating refresh token | HTTPS; tokens in platform secure storage |
| TB3 | Cabin unit → API | HMAC-SHA256 over method, path, timestamp, nonce, body hash | ±300 s window, nonce stored once, HTTPS required in production |
| TB4 | Car gateway → API | HMAC with a car key derived one-way from the unit secret, accepted on one route only | Server certificate verified on the board; replies signed with the car key |
| TB5 | Car gateway → drive ECU | ESP-NOW encryption with a shared PMK/LMK | CRC-8, alive counter, command whitelist (not authentication) |
| TB6 | API → database | Database credentials (Docker secret / `.env`) | TLS `verify-full` with a pinned CA |

## STRIDE analysis

### Spoofing

| Threat | Controls in place | Residual risk |
| --- | --- | --- |
| Credential stuffing or brute force on sign-in | Argon2id; 5 attempts per minute per IP and route; account lock after 5 failures for 15 min; generic error; TOTP MFA available to every account | MFA is optional for every role, administrators included ([R-16](risk-register.md)); per-IP limit shared behind Vercel (R-11); no breached-password check (R-15) |
| Stolen refresh token | Rotation on every use; reuse after the 10 s grace revokes the whole session and raises a critical alert | Window of the access token (15 min) |
| Web session used from another channel | Session channel bound at sign-in: a web session cannot be used with a Bearer token, and administrators must use the web console | — |
| Forged device request | HMAC signature, unknown serials rejected, nonce replay rejected, address lock-out after 20 bad signatures in 5 min | Device secret stored in clear on the laptop ([R-33](risk-register.md)) |
| Forged car status or acknowledgement | Separate one-way car key, accepted only on `/device/car/status`; a forged acknowledgement is not audited as a delivery | Car key readable from ESP32 flash without flash encryption (R-31) |
| Spoofed ESP-NOW frame to the drive ECU | Encryption with PMK/LMK | Keys are public in the repository ([R-30](risk-register.md)): **spoofing is feasible within radio range** |

### Tampering

| Threat | Controls in place | Residual risk |
| --- | --- | --- |
| Modified request body in transit | TLS everywhere; device signatures cover the body hash | — |
| Man-in-the-middle on the car link | Certificate and host name verified by the ESP32 (tested by `firmware/test_tls`); replies signed with the car key, so a party past TLS still cannot inject or replay a command | — |
| Tampered stored MFA or device secret | AES-256-GCM with the user or device ID as associated data | Tag length not pinned (R-12) |
| Tampered AI model file | SHA-256 manifest checked before loading on the gateway path | Manifest is not signed (R-34) |
| Tampered deployment | Images signed with cosign, SBOM attested, deployment pinned to verified digests | No branch protection on `main` (R-01) |

### Repudiation

| Threat | Controls in place | Residual risk |
| --- | --- | --- |
| A user or administrator denies an action | Append-only `audit_logs` without foreign keys (survives hard deletes), with actor, outcome, request ID; sensitive-data reads logged as `privacy.*` events | Audit rows live in the same database as the data; no external write-once copy beyond the SIEM |
| A device denies sending an event | Signed requests; idempotency keys per sender | — |

### Information disclosure

| Threat | Controls in place | Residual risk |
| --- | --- | --- |
| Broken object-level authorization (another driver's incident) | Ownership checks in services; failures logged (`privacy.medical_data_read` with `incident_not_found`); family sharing opt-in per member | SIEM correlation on repeated failures reported, not exported |
| Secrets or health data in logs | Pino serializers strip secrets and personal data; Caddy URI sanitized; security events carry identifiers only; masking verified (0 canary occurrences) | — |
| Health data in notifications | Notifications never carry medical details; lock-screen names off by default | — |
| File URL guessing | Avatars served only through signed, expiring links | — |
| Data in the browser | Tokens in `HttpOnly` cookies | Administrator phone in `localStorage` (R-13); CSP allows inline scripts (R-10) |
| Metrics leaking identities | Labels are bounded enumerations (unit test) | — |

### Denial of service

| Threat | Controls in place | Residual risk |
| --- | --- | --- |
| Request floods | Global throttler (100 per 60 s) and 18 named policies; device quotas per address, unit and car | Single VPS, no CDN in front of the API |
| Memory exhaustion | Observability containers limited | API without a memory limit, no swap (R-22) |
| Disk exhaustion by logs | Every log bounded; disk forecast alert | — |
| Loss of SIEM visibility | Agent buffer, files kept 14 days | Single SOC VM (R-23) |

### Elevation of privilege

| Threat | Controls in place | Residual risk |
| --- | --- | --- |
| Driver calling administrator routes | Global `RolesGuard`; denials logged as `http.access_denied` | — |
| Suspended or unfinished account using the API | `AccountStateGuard` (password change, profile, MFA setup required) | — |
| Container escape from the API | Distroless image, uid 65532, read-only root, all capabilities dropped, `no-new-privileges` | — |
| Car key used on other device routes | Credential type checked per route | — |
| Code execution on the cabin unit through a model file | Manifest check | See R-34 |

## Abuse scenarios specific to Mediane

| Scenario | Path | Main controls | Status |
| --- | --- | --- | --- |
| False emergency to trigger a pull-over | Forge a detection from the cabin unit → backend queues `EMERGENCY` | Unit HMAC, 5 s cancel window on the dashboard, signed command delivery | Requires the unit secret |
| Direct pull-over by radio | Inject an ESP-NOW frame into the drive ECU | ESP-NOW encryption with public keys | **Feasible** (R-30) |
| Suppress a real emergency | Block the car's Wi-Fi or the unit's network | Car stays in its last state; commands expire after 30 s and are never delivered late | Availability risk, not mitigated by design |
| Read a driver's medical history | Account takeover (an administrator account reads every driver) or IDOR | Optional MFA, session controls, ownership checks, privacy events | MFA not enforced for administrators (R-16) |
| Enumerate family invitation codes | Guess codes on `/families/invites/:code` | 10 lookups per hour per address, owner approval for every join | — |

## Related

[Risk register](risk-register.md) · [Security controls matrix](security-controls-matrix.md) ·
[Detection engineering](../15-siem-and-soc/detection-engineering.md)
