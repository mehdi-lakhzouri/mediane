---
title: Challenge evidence matrix (CabinGuard-ADI)
document_id: MED-ASR-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: assessment
deployment_status: not applicable
validation_scope: official challenge brief (scoring: 105 points + 4 bonus) against repository evidence; no score is predicted
classification: public-sanitized
---

# Challenge evidence matrix (CabinGuard-ADI)

This matrix maps each scoring criterion of the TSYP14 CabinGuard-ADI brief to the evidence available
in the repository on `741523d`. It is a self-assessment for the team, not a score. Evidence levels:

- **Strong**: implemented and verified by CI, tests or observation;
- **Partial**: implemented, but verification or scope is incomplete;
- **Weak**: designed or reported, little or no implementation evidence;
- **Not evidenced**: nothing in the repository.

The Phase 1 and Phase 2 papers are not stored in the repository; statements taken from them are marked
*reported*.

## Phase 1: research and concept (55 points)

| Criterion (points) | Evidence in the repository | Level | Gap to close before 12 December 2026 |
| --- | --- | --- | --- |
| Detection reliability and robustness (10) | Four exported models with SHA-256 manifest; isolated model workers; quality gate `check_scenarios.py`; signed, queued delivery ([AI](../08-ai/README.md)) | Partial | The only stored baseline (simulated signals) fails 9 quality checks; reported AUCs are not reproduced ([model validation](../08-ai/model-validation.md)). Run and commit a baseline on the real datasets |
| Multi-etiology differentiation (10) | Cardiac (VT, VF, asystole, bradycardia), seizure with type, stroke, and normal driving; explicit decision rule with tie order | Partial | Stroke false alarm overrides other decisions on simulated data; probabilities not calibrated against each other |
| Clinical and epidemiological grounding (10) | Public clinical datasets (CinC 2015, Open Seizure Database, NeuroFace, PTT); limits stated per scenario | Weak in the repository | Grounding lives in the paper (*reported*); add the bibliography to [references](../reference/references.md) |
| Vehicle architecture (10) | Robot car: sensor and gateway ECU, drive ECU, two command paths, signed backend link ([embedded](../07-iot-and-vehicle/README.md)) | Partial | Third ESP32 board without firmware in the repository; three-ECU design not implemented |
| CAN/V2X message design and real-vehicle integrability (10) | ESP-NOW frames with magic, counter and CRC-8; commands with TTL and de-duplication | Weak | No CAN code, no SecOC, no DBC or message catalogue for a real bus ([R-35](../10-cybersecurity/risk-register.md#embedded-and-vehicle)) |
| Fail-safe and fault handling design (5) | Drive ECU reactions to link loss (300 ms), keep-alive loss (1 s), sensor fault, blocked roadside (10 s); replay never actionable; outbox with lease | Partial | Bench results not recorded; firmware not compiled in CI |

## Phase 2: full-system prototype (50 points)

| Criterion (points) | Evidence in the repository | Level | Gap to close |
| --- | --- | --- | --- |
| Cybersecurity and privacy design (15) | [Threat model](../10-cybersecurity/threat-model.md), [risk register](../10-cybersecurity/risk-register.md), [controls matrix](../10-cybersecurity/security-controls-matrix.md); HMAC with nonces, derived car key, signed replies, CSRF, channel separation; SIEM with application security events; [security tests](security-test-report.md); [privacy report](privacy-report.md) | Strong for the platform, Weak for the in-car link | ESP-NOW keys in public sources (R-30); MFA optional (R-16); two SIEM rule coverage gaps |
| Code quality and benchmarking reproducibility (15) | CI: 293 backend unit, 151 e2e, 34 Playwright, 162 Flutter tests; lint and type checks; generated API and data references with `--check`; `requirements.lock`; scenario gate with JSON report | Partial | Python tests and firmware not in CI; no recorded latency benchmark on target hardware; 216 scanner alerts untriaged |
| Report quality and architecture documentation (10) | This documentation set (architecture, ADRs, generated references, evidence classes) | Partial | The 6-page Phase 2 paper is not in the repository; its figures must match [model validation](../08-ai/model-validation.md) |
| Live pitch (5) | — | Not applicable | Prepare the 2-minute demo: detection → countdown → SMS → pull-over, plus one attack rejected |
| Innovation and creativity (5) | Replay-safe detection path; minimal emergency SMS; car key derived from the unit secret; SOC isolated over Tailscale | Not assessed | Judged by the jury |

## Phase 2 mandatory requirements

| Requirement from the brief | Status | Evidence |
| --- | --- | --- |
| At least two medical-event classes plus normal driving | Met in replay | Cardiac, seizure, stroke, normal |
| Real sensors and an approved physical, robotic or simulated environment | **Partial**: robot car with real ultrasonic sensors; physiological signals are replayed recordings | `GatewaySource.read()` not implemented |
| Real-time or near-real-time operation | Met in replay (real sampling rate, 200 ms loop) | [AI pipeline](../08-ai/README.md#pipeline) |
| Detection latency | Measured on simulated signals only: 10 to 15 s after onset for cardiac and seizure | [Baseline](../08-ai/model-validation.md#historical-baseline-2026-11-16-simulated-signals) |
| Confidence or uncertainty | Model probabilities and thresholds shown; not calibrated | Dashboard |
| Secure emergency communication with minimal information | Met | Signed API, minimal SMS ([workflows](../09-business-workflows/README.md#emergency-sms-content)) |
| Controlled failure and adversarial scenarios | Met in automated tests; live demonstration to prepare | [Security test report](security-test-report.md) |
| Privacy and ethics of datasets | Public de-identified datasets; licensed NeuroFace kept out of Git | [Privacy report](privacy-report.md) |

## Bonus (up to 4 points)

| Item | Status |
| --- | --- |
| IEEE VTS member in the team (+1) | Not documented in the repository |
| IEEE EMBS member in the team (+1) | Not documented in the repository |
| Documented engagement with a clinical, EMS, cybersecurity or automotive contact (+2) | Not documented in the repository; store the evidence in [evidence](../evidence/README.md) if it exists |

## Priorities before the final deadline

1. Commit a real-dataset baseline of the four models and align the paper's figures with it.
2. Version the third ESP32 board's firmware, or describe it as hardware not yet integrated.
3. Record the fail-safe bench results (link loss, keep-alive loss, sensor fault, roadside blocked).
4. Rehearse one attack in the demo (replayed or tampered request rejected and visible in the SIEM); the
   brute-force path (rule 100110, then correlation 100180) is already validated end to end in production.
5. Close R-16 (administrator MFA) and R-01 (branch protection), which are configuration changes.
