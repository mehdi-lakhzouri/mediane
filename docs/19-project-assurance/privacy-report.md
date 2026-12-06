---
title: Privacy report
document_id: MED-ASR-003
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: report
deployment_status: covers production and the demonstration cabin unit
validation_scope: repository, generated data dictionary, e2e tests, SIEM campaign masking checks; no data protection impact assessment
classification: public-sanitized
---

# Privacy report

Mediane processes health-related data (detections, vitals sent with a detection, incidents) and
location (last reported position) about drivers, and contact data about third parties (emergency
contacts). This report summarises how the implementation limits that processing and where it falls
short. It is not a legal assessment: no data protection impact assessment has been performed and no
compliance is claimed ([standards and regulations](../11-privacy-and-compliance/standards-and-regulations.md)).

## Data in scope

| Category | Examples | Where | Protection |
| --- | --- | --- | --- |
| Health | Event type, score, optional heart rate, SpO₂, rhythm | `medical_events` | Owner-only routes; access events; details purged after 90 days |
| Location | Last reported position of an incident | `incidents` | Cleared after 90 days; sent only in the alert SMS |
| Personal | Name, phone, date of birth, photo, emergency contacts | `users`, `user_profiles`, `emergency_contacts` | Role and owner checks; photos re-encoded |
| Secrets | Passwords, TOTP, recovery codes, device secrets | Several tables | Argon2id or HMAC hashes; AES-256-GCM for recoverable secrets |
| Raw signals | ECG, PPG, accelerometer, face, voice | Cabin unit only | Never sent to the backend; licensed datasets kept out of Git |

Full column-level classification: [data classification](../11-privacy-and-compliance/data-classification.md)
and the generated [data dictionary](../04-database/data-dictionary.md).

## Minimisation measures

| Measure | Implementation | Verification |
| --- | --- | --- |
| Raw signals stay in the car | The gateway sends alarm episodes only: event type, score, model provenance, window times | `gateway/dashboard.py`; Python tests |
| Severity cannot be inflated | Decided by the server from the type | `safety.ts` |
| Emergency SMS carries no medical content | Name, time, reason in plain words, driver's phone, last position; no diagnosis, score or reading | `emergency-sms.spec.ts` |
| Administrators see operations, not health | Incident register and unit monitoring exclude event types, scores, readings, location and contacts | `admin-incidents.e2e-spec.ts` |
| Family sharing is opt-in and granular | Phone, incidents and health shared separately, off by default, timestamped | Schema; `families.e2e-spec.ts` |
| Reads of sensitive data are logged without the data | 19 routes emit an access event with category, scope and row count | [Sensitive data access audit](../11-privacy-and-compliance/sensitive-data-access-audit.md) |
| Logs carry no personal values | Pino redaction; security events whitelist keys and mask identifiers | `security-events.e2e-spec.ts`; campaign canaries: 0 occurrences |
| Query strings removed from proxy logs | Caddy log filter (invite codes, file names) | [Caddy security logs](../15-siem-and-soc/caddy-security-logs.md) |
| Retention | Medical event details and incident locations 90 days; incidents 365 days; notifications 90 days; car timeline purged hourly by age | Hourly jobs in the API |

## Rights and processors

Access, rectification and erasure paths, and the processors (Supabase, the VPS host, Vercel, TextBee,
the SMTP provider), are listed in [privacy and compliance](../11-privacy-and-compliance/README.md).

## Findings

| # | Finding | Impact | Recommendation |
| --- | --- | --- | --- |
| P-1 | No purge of expired sessions or of the audit trail | Data kept longer than needed | Add retention jobs with documented periods |
| P-2 | Administrator two-step verification is optional (R-16) | An administrator account protects every driver's personal data | Require MFA for `ADMIN` |
| P-3 | Administrator phone number cached in `localStorage` (R-13) | Readable by any script on the console origin | Keep it in memory only |
| P-4 | No documented legal basis, consent text or DPIA for health data | Required before any real deployment | Write them with a data protection adviser |
| P-5 | Processors outside Tunisia (Supabase, Vercel) without documented transfer safeguards | Cross-border transfer of health data | Document the regions and contractual safeguards |
| P-6 | The SMS includes a map link to the last position and the driver's phone | Necessary for rescue, but leaves through a third-party gateway | Keep; state it in the consent text |
| P-7 | Cabin unit secrets stored in clear on the laptop (R-33) | Anyone with the laptop can send detections for a driver | Use the OS keystore |

## Synthetic and research data

The demonstration uses public de-identified datasets (PhysioNet, Open Seizure Database) and the
licensed NeuroFace dataset, which is kept in the ignored `data/` folder and never published. The SIEM
campaign used synthetic requests only, with no medical data, SOS, SMS or vehicle command.
