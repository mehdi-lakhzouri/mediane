---
title: Security risk register
document_id: MED-SEC-003
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: n/a
deployment_status: production, SOC VM, embedded prototype
validation_scope: findings from repository review, read-only host inspection and the GitHub code-scanning API on 2026-12-06
classification: public-sanitized
---

# Security risk register

Rating = likelihood × impact on a three-level scale (Low, Medium, High). Each entry names its
evidence. Status: **Open** (no treatment yet), **Planned**, **Accepted** (see
[risk-acceptances.md](risk-acceptances.md)), **Mitigated**.

No entry in this register is a confirmed exploitation. Code-scanning findings marked "to triage" have
not been confirmed or dismissed by the team.

## Governance and supply chain

| ID | Risk | Evidence | L | I | Rating | Treatment | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R-01 | Changes can reach `main` of the deployment repository without passing CI or review: no branch protection, no ruleset | GitHub API, 2026-12-06 | M | H | **High** | Ruleset on `main`: pull request required, `ci-success` and security jobs required, no force push | Open |
| R-02 | The security gate runs in audit mode; 216 code-scanning alerts are open and untriaged (Trivy 148, ZAP 30, Semgrep 17, CodeQL 15, Gitleaks 6) | `SECURITY_GATE_MODE` unset; code-scanning API, 2026-12-06 | M | M | **Medium** | Triage, dismiss false positives with a reason, then set `SECURITY_GATE_MODE=enforce` | Open |
| R-03 | OS packages in the published images carry high-severity CVEs (zlib `gz_vacate` heap overflow, zstd information disclosure, OpenSSL QUIC denial of service) | Trivy daily rescan, 2026-12-06 | M | M | **Medium** | Rebuild on the patched base image; the API does not use QUIC | Open |
| R-04 | `effect` ReDoS through the Prisma CLI | RA-2026-01 | L | M | Low | Upgrade or override before 2027-01-31 | Accepted |
| R-05 | Dependabot security updates are disabled | GitHub API | M | L | Low | Enable, or document the manual update cadence | Open |

## Application

| ID | Risk | Evidence | L | I | Rating | Treatment | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R-16 | Two-step verification is optional for every role: an administrator, who can read every driver's health data, can sign in with a password alone | `MFA_REQUIRED_ROLES = []` in `account-state.ts` (commit `5f75f0c`, a deliberate product choice) | M | H | **High** | Require MFA for `ADMIN` again, or record a risk acceptance with an owner and a review date | Open |
| R-10 | Web console CSP keeps `'unsafe-inline'` for scripts, which weakens XSS containment | `frontend/apps/web` headers; ZAP (10 alerts) | M | M | **Medium** | Nonce-based CSP for Next.js | Open |
| R-11 | Per-IP rate limits group all browser traffic under Vercel egress addresses (`TRUST_PROXY=1`): one abusive client can exhaust a limit shared with others; per-IP SIEM rules lose precision | Code and lab measurement 2026-12-06 | M | M | **Medium** | Trust Vercel's forwarded client address for the console route only, or rate-limit per account | Open |
| R-12 | AES-256-GCM decryption of MFA and device secrets does not pin the tag length; a truncated tag would be accepted | Semgrep `gcm-no-tag-length`, `mfa-secret.cipher.ts`, `device-secret.cipher.ts` | L | M | Low | Pass `authTagLength: 16` and reject other lengths (needs database write access to exploit) | Open |
| R-13 | An administrator's phone number is cached in browser `localStorage` | CodeQL `js/clear-text-storage-of-sensitive-data`, `security-settings.tsx` | L | L | Low | Keep it in memory or fetch it on demand | Open |
| R-14 | Audit metadata sanitizer copies arbitrary keys into a plain object (a `__proto__` key changes that object's prototype) | CodeQL `js/remote-property-injection`, `sanitize-metadata.ts` | L | L | Low (to triage) | Build the output with `Object.create(null)` or skip `__proto__` | Open |
| R-15 | Breached-password check (HIBP) is not implemented | TODO in the password policy | M | L | Low | Add a k-anonymity range check | Open |
| — | CodeQL path injection in `local-files.controller.ts`; `remote-property-injection` in `prisma-user.repository.ts`; clear-text cookie storage in `auth-cookie.service.ts`; Semgrep hard-coded secret in `device-signature.ts` | Code review | — | — | Likely false positives | Key validated by `STORAGE_KEY_PATTERN` and an HMAC signature; `sortBy` restricted by `@IsIn`; tokens are in `HttpOnly` cookies by design; the flagged line compares computed signatures | Dismiss with justification |

## Infrastructure and operations

| ID | Risk | Evidence | L | I | Rating | Treatment | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R-20 | No automated, off-host backup of uploads and server configuration; database backup plan and restores not documented | [backup-and-recovery.md](../17-operations/backup-and-recovery.md) | M | H | **High** | Scheduled encrypted copies and one restore test | Open |
| R-21 | SSH allows key-based root login and X11 forwarding on the VPS | `sshd -T`, 2026-12-06 | L | H | **Medium** | `PermitRootLogin no`, `X11Forwarding no`, `MaxAuthTries 3` | Open |
| R-22 | The API container has no memory limit and the VPS has no swap: a leak ends in an OOM kill of any process | Compose file; host observed | M | M | **Medium** | `mem_limit` on `api`; small swap file | Open |
| R-23 | The SOC is a single VM on a team workstation: when it is off, detection stops (events are buffered up to 5,000, then kept only on the VPS) | SOC VM observed | H | M | **Medium** | Document the availability expectation; alert when the agent disconnects | Open |
| R-24 | The tailnet policy applied in the admin console is not evidenced (the SOC working copy grants only production → SOC `tcp:1514`); SSH on the SOC VM listens on all interfaces | SOC VM sockets observed; working-copy policy in the SOC export of 2026-12-06 | M | M | **Medium** | Export the applied policy and compare; bind SSH to the needed interface | Open |
| R-25 | Alert retention on the Wazuh indexer is not defined | No lifecycle (ISM) policy in the SOC export of 2026-12-06 | M | L | Low | Define retention (for example 90 days) | Open |

## Embedded and vehicle

| ID | Risk | Evidence | L | I | Rating | Treatment | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R-30 | The ESP-NOW primary and local master keys (PMK, LMK) are hard-coded in the public firmware sources of both ECUs: anyone in radio range who reads the repository can forge or read frames between the sensor ECU and the drive ECU | `firmware/sensor_ecu`, `firmware/drive_ecu` | M | H | **High** | Per-pair keys generated at provisioning and kept out of Git; rotate the current keys | Open |
| R-31 | No secure boot and no flash encryption on the ESP32 boards: physical access gives the firmware and its keys | Firmware build configuration | M | M | **Medium** | Enable both for any deployment beyond the prototype | Open |
| R-32 | CRC-8, alive counters and the command whitelist on the serial and ESP-NOW frames detect corruption and loss; they do **not** authenticate the sender | Firmware sources | M | M | **Medium** | Message authentication (for example a truncated HMAC with a counter, SecOC-style) | Open |
| R-33 | The cabin unit is a laptop; its device signing secret is stored in clear in an ignored local JSON file | `gateway/configure.py`, `.gitignore` | M | M | **Medium** | OS keyring or an encrypted store; full-disk encryption on the laptop | Open |
| R-34 | AI models are Python pickles: replacing a model file executes code on the cabin unit | `models/manifest.json` (SHA-256 per model), `gateway/replay.py` | L | H | **Medium** | The gateway verifies the manifest before importing the unpickling code. The manifest sits next to the models, so it detects corruption and accidental replacement, not an attacker who can write to `models/`. Restrict write access; sign the manifest | Partially mitigated |
| R-35 | The vehicle-bus design (three ECUs on CAN, SecOC) is not implemented; only two ESP32 boards over ESP-NOW exist in code | [../07-iot-and-vehicle/](../07-iot-and-vehicle/README.md) | — | — | Gap | Do not claim CAN security controls until implemented | Open |

## Informational

- `observability/alertmanager/local-smtp-password.txt` is tracked on purpose: it is the local Mailpit
  password used only by `docker/compose.observability.yaml`. It must never be reused elsewhere.
- Gitleaks alerts (6) point to test files, a firmware test sketch with a placeholder Wi-Fi password and a
  removed deployment document; none was found to be a real credential.

## Review

Review this register at each release and before the 12 December 2026 challenge deadline. Close an
entry only with evidence (commit, configuration output, test).
