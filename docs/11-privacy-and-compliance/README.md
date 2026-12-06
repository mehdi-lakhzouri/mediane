---
title: Privacy and compliance
document_id: MED-PRV-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: partial
deployment_status: production
validation_scope: privacy controls verified in code and tests; no legal assessment performed
classification: public-sanitized
---

# Privacy and compliance

Mediane processes health data of drivers (detections, incidents, vitals), their location during an
incident, and personal data of third parties (emergency contacts, family members). This section
describes what the system does. It is **not** a legal opinion, a data protection impact assessment or
a conformity statement.

## Processing overview

| Purpose | Data | People | Retention (default) |
| --- | --- | --- | --- |
| Detect a medical emergency and alert | Detections, vitals, confidence, location | Driver | Medical event details 90 days (`SAFETY_EVENT_RETENTION_DAYS`) |
| Escalate to contacts and family | Incident status and timeline, last known position, names and phone numbers | Driver, emergency contacts, family members | Incident summaries 365 days (`SAFETY_INCIDENT_RETENTION_DAYS`); incident locations cleared after 90 days |
| Show the car state | Car status and timeline | Driver | Same as medical events |
| Accounts and security | Identity, credentials, sessions, audit trail | Drivers, administrators | No purge job: expired sessions, tokens and the audit trail stay until the account is deleted (audit trail: kept after deletion) |
| In-app notifications | Title and body (never medical details) | Recipient | 90 days |
| Security monitoring | Security events, access logs | Everyone using the API | 14 days on the VPS; SIEM per its own policy |

Retention jobs run hourly in the API process and record each purge as `privacy.medical_data_purged`.

## Privacy controls (implemented)

| Control | Implementation |
| --- | --- |
| Data minimization in outbound messages | Emergency SMS: name, time, driver's phone number, last known position; **no diagnosis, no readings, no model score**; in-app notifications never carry medical details; lock-screen names off by default |
| Opt-in sharing inside a family | `sharePhone`, `shareIncidents`, `shareHealth` per member, off by default, with the time of consent recorded |
| Access audit | `privacy.*` events on 19 routes ([sensitive-data-access-audit.md](sensitive-data-access-audit.md)) |
| Classification | Every column classified ([data-classification.md](data-classification.md)) |
| Logs without personal data | Serializers strip secrets and personal fields; Caddy URIs sanitized; masking verified on 2026-12-06 |
| Encryption | TLS in transit everywhere; MFA and device secrets encrypted at rest; database at rest per the provider |
| Separation of a driver's history | A driver sees the car timeline only from their pairing date |
| Demonstration data | The AI replay uses public research datasets and synthetic scenarios; replayed scenarios never create emergency incidents or SMS |

## Rights of the people concerned

| Right | Current support | Gap |
| --- | --- | --- |
| Access | The driver sees their profile, events and incidents in the app | No complete export of all data held |
| Rectification | Profile and emergency contacts editable by the driver | — |
| Erasure | Soft delete and hard delete by an administrator; cascades remove owned data; the audit trail is kept | No self-service account deletion |
| Portability | — | Not implemented |
| Withdraw consent to family sharing | Per-member toggles | — |
| Information | Not documented in the repository | Privacy notice to be written |

## Processors and transfers

| Provider | Role | Data |
| --- | --- | --- |
| Supabase | Managed PostgreSQL (EU region, session pooler) | All application data |
| VPS hosting provider | Runs the API | Data in transit, uploads, logs |
| Vercel | Hosts the console; proxies `/api/v1/*` | Data in transit through the rewrite |
| TextBee (SMS through an Android phone) | Emergency SMS | Driver's name and phone number, position link, contact's phone number |
| SMTP provider | E-mail | Recipient address, invitation and reset links |

Contracts, data processing agreements and transfer assessments are **not documented** in the
repository.

## Documents

| Document | Content |
| --- | --- |
| [data-classification.md](data-classification.md) | Classes and handling rules |
| [sensitive-data-access-audit.md](sensitive-data-access-audit.md) | Audit of reads and writes of sensitive data |
| [standards-and-regulations.md](standards-and-regulations.md) | Status against the regulations and standards cited by the project |
| [../19-project-assurance/privacy-report.md](../19-project-assurance/privacy-report.md) | Privacy assessment summary for the challenge |
