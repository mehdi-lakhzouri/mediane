---
title: Cybersecurity
document_id: MED-SEC-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
classification: public-sanitized
---

# Cybersecurity

Mediane protects health data of drivers and can make a robot car pull over. Security work therefore
covers the API and its clients, the cabin unit and the embedded boards, the hosting, and detection.

## Security posture in one table (2026-12-06)

| Area | Strengths (verified) | Main gaps (open risks) |
| --- | --- | --- |
| Identity | Argon2id, lockout, rotating refresh tokens with reuse detection, channel binding, TOTP MFA | MFA optional for administrators (R-16) |
| API | CSRF, strict cookies, validation, 18 rate-limit policies, production configuration guard, uniform errors | Console CSP allows inline scripts (R-10) |
| Devices | HMAC signatures with nonces, encrypted secrets, separate car key, signed replies, TLS verified on the board | ESP-NOW keys public (R-30), no secure boot (R-31), no message authentication between ECUs (R-32) |
| Platform | Distroless non-root containers, signed images pinned by digest, key-only SSH, fail2ban, UFW | No branch protection (R-01), no backups (R-20), API without memory limit (R-22) |
| Detection | Structured security events, masking verified, SIEM over Tailscale, Prometheus security alerts | Single SOC VM (R-23); no index retention (R-25); scanner and invitation-enumeration rules incomplete |

## Documents

| Document | Content |
| --- | --- |
| [threat-model.md](threat-model.md) | Assets, trust boundaries, STRIDE analysis, abuse scenarios |
| [risk-register.md](risk-register.md) | Rated risks with evidence and treatment |
| [risk-acceptances.md](risk-acceptances.md) | Temporary, owned risk acceptances (RA-2026-01) |
| [security-controls-matrix.md](security-controls-matrix.md) | Controls, implementation, verification, status |
| [../19-project-assurance/security-test-report.md](../19-project-assurance/security-test-report.md) | Results of the security tests and scans |
| [../../SECURITY.md](../../SECURITY.md) | Vulnerability disclosure policy |

## Wording rules

- CRC-8, alive counters and command whitelists detect corruption, loss and invalid commands. They are
  not cryptographic controls and are never described as authentication.
- Standards (ISO/SAE 21434, ISO 26262, ISO 21448, OWASP ASVS) are used as **references**. Mediane
  claims no certification and no conformity assessment.
