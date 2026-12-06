---
title: Standards and regulations — status matrix
document_id: MED-PRV-004
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: n/a
deployment_status: n/a
validation_scope: self-assessment by the team; no audit, certification or legal review
classification: public-sanitized
---

# Standards and regulations — status matrix

The challenge presentation cites the frameworks below. This page states, for each, how the project
uses it today. **No certification, conformity assessment or legal review has been performed.** A
"Partially addressed" status means that some practices inspired by the framework exist in the system;
it does not mean partial compliance.

## Status scale

| Status | Meaning |
| --- | --- |
| Reference used | The framework guided design choices; no systematic mapping |
| Partially addressed | Some requirements have a matching control with evidence in this documentation |
| Planned | Cited as future work, nothing implemented |
| Not assessed | Applicability and gaps not analyzed |

## Privacy regulations

| Framework | Status | What exists | Main gaps |
| --- | --- | --- | --- |
| GDPR (EU 2016/679) — health data is special-category data (Art. 9) | Partially addressed | Minimization in messages, opt-in family sharing with consent timestamps, retention purges, access audit, encryption in transit, data classification | No privacy notice, no DPIA, no record of processing, no data export, no self-service erasure, no processor agreements documented, legal basis not documented |
| Tunisian Organic Law 2004-63 on personal data protection | Not assessed | The same technical controls | Prior declaration or authorization with the national authority (INPDP) for health data not documented |

## Automotive safety and security

| Framework | Status | What exists | Main gaps |
| --- | --- | --- | --- |
| ISO/SAE 21434 (road vehicle cybersecurity engineering) | Reference used | Threat model with assets and STRIDE analysis, risk register, controls matrix | No TARA in the 21434 format (damage scenarios, attack feasibility ratings), no cybersecurity case, no vehicle-level item definition |
| ISO 26262 (functional safety) | Not assessed | Fail-safe behaviours in firmware (keep-alive timeout, command whitelist, CRC-8 and alive counter) | No hazard analysis and risk assessment, no ASIL allocation, no safety case |
| ISO 21448 (SOTIF) | Reference used | False-alarm handling: driver acknowledgement window, 5 s cancel window before a pull-over, replay never triggers emergencies | No systematic analysis of triggering conditions or of AI performance limits |
| ISO 23793-1 (minimal risk manoeuvre) | Reference used | Pull-over sequence of the robot car (hazards, roadside check, move to the curb, stop) | Prototype scale only; no validation against the standard |
| AUTOSAR SecOC (secure onboard communication) | Planned | — | No message authentication between ECUs ([R-32](../10-cybersecurity/risk-register.md)); no CAN implementation |

## Application security

| Framework | Status | What exists | Main gaps |
| --- | --- | --- | --- |
| OWASP ASVS 5.0 | Reference used | Controls in the [security controls matrix](../10-cybersecurity/security-controls-matrix.md) cover authentication, session management, access control, validation, cryptography at rest, logging | No requirement-by-requirement verification; MFA optional for administrators; CSP with inline scripts |
| OWASP Top 10 (web) / API Security Top 10 | Reference used | DAST nightly (0 high findings on 2026-12-06), SAST and dependency scanning | 216 open code-scanning alerts to triage |

## Medical software

| Framework | Status | Note |
| --- | --- | --- |
| Medical device regulations (EU MDR 2017/745, IEC 62304) | Not assessed | Software that detects cardiac arrest, seizures or strokes may qualify as a medical device in a real product. The prototype makes no clinical claim; its models are research models ([AI](../08-ai/README.md)) |

## What would be needed for a real product

1. A data protection impact assessment and a record of processing; a privacy notice; the national
   authority's procedure for health data in each country of use.
2. A TARA and a cybersecurity case under ISO/SAE 21434; a hazard analysis under ISO 26262; a SOTIF
   analysis of the detection models.
3. A regulatory qualification of the detection software as a medical device or not.
