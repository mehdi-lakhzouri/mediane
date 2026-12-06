---
title: Data classification
document_id: MED-PRV-002
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented (classification applied in the data dictionary)
deployment_status: n/a
validation_scope: every database column is classified by docs/tools/generate-reference.mjs
classification: public-sanitized
---

# Data classification

Every database column carries one class in the [data dictionary](../04-database/data-dictionary.md).
The mapping is maintained in `docs/tools/generate-reference.mjs` (`SENSITIVITY`); a column that is
not listed is **Internal**.

| Class | Meaning | Handling rules | Examples |
| --- | --- | --- | --- |
| Health data | Special-category data about a person's health | Access by the person, by family members who opted in, by administrators; every read and write emits a `privacy.*` event; purged after the retention period; never in logs, tokens, metrics or notifications | Medical event type, severity, confidence, detection details, vitals; incident trigger, severity, status, timeline detail |
| Location data | Position of a driver or vehicle | Same as health data; incident locations cleared after the event retention period | Event and incident latitude, longitude, accuracy; car status |
| Personal data | Identifies or contacts a person | Not logged, not in tokens or audit metadata; shown only to authorized users | E-mail, names, phone, date of birth, gender, avatar key, emergency contacts, notification text, family name |
| Network identifier | Technical data linkable to a person | Kept for security (sessions, audit, password reset) | IP address and user agent of sessions and audit entries |
| Secret (one-way hash) | Verifier of a secret | Argon2id or HMAC-SHA256 only; the raw value is never stored | Password hash, token hashes, recovery code hashes |
| Secret (AES-256-GCM) | Secret that must be recovered | Encrypted with a key from the environment, bound to the owner's ID as associated data | TOTP secrets, device secrets |
| Credential (readable by design) | Grants a limited capability | Stored readable for re-sharing; the capability is limited (a family join request still needs the owner's approval) | Family invitation code |
| Internal | Everything else | Normal access control | Status flags, timestamps, foreign keys |

## Data outside the database

| Data | Location | Class | Notes |
| --- | --- | --- | --- |
| Avatars | `uploads` volume, served through signed links | Personal data | — |
| Security event log | `/var/log/mediane/api/security.jsonl`, SIEM | Network identifier + opaque IDs | No health values, no names, no e-mail ([schema](../15-siem-and-soc/application-security-events.md)) |
| Caddy access log | `/var/log/mediane/caddy/access.jsonl`, SIEM, Loki | Network identifier | Query strings, invitation codes and file names removed |
| AI replay data and models | Cabin-unit laptop | Health data (public research datasets and synthetic scenarios) | Not real drivers' data in the demonstration |
| Device signing secret | Cabin-unit laptop (`.gateway/dashboard.json`) | Secret | Stored in clear ([R-33](../10-cybersecurity/risk-register.md)) |
| Car key, Wi-Fi credentials, root certificates | ESP32 flash | Secret | Flash not encrypted (R-31) |
