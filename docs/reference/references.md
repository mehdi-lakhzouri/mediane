---
title: References
document_id: MED-REF-005
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: reference
deployment_status: not applicable
validation_scope: sources named in the code and this documentation; the bibliography of the team's papers is not reproduced here
classification: public-sanitized
---

# References

## Challenge

- IEEE EMBS and VTS Tunisia, *CabinGuard-ADI, TSYP14 Technical Challenge* (brief, 2026): scope,
  phases, deliverables and scoring. Final submission deadline: 12 December 2026.

## Datasets used by the cabin unit

| Dataset | Use | Source named in the code |
| --- | --- | --- |
| PhysioNet/CinC Challenge 2015, *Reducing False Arrhythmia Alarms in the ICU*, v1.0.0 | Cardiac scenarios (VT, VF, asystole, bradycardia) | `https://physionet.org/files/challenge-2015/1.0.0/training` (`get_data.py`) |
| PhysioNet *Pulse Transit Time PPG Dataset*, v1.1.0 | Healthy volunteers: ECG, PPG, accelerometer | `https://physionet.org/files/pulse-transit-time-ppg/1.1.0` (`get_data.py`) |
| Open Seizure Database (OSDB) | Seizure scenarios: accelerometer and heart rate | Copied by hand into `data/` |
| NeuroFace | Stroke scenario: face videos and speech | Licensed; copied by hand into `data/`, never published |

## Standards and frameworks referred to

Their use and status are in [standards and regulations](../11-privacy-and-compliance/standards-and-regulations.md):
GDPR; Tunisian Organic Law 2004-63 on personal data protection; ISO/SAE 21434; ISO 26262;
ISO 21448 (SOTIF); ISO/TS 23793-1; AUTOSAR SecOC; OWASP ASVS; EU MDR 2017/745; IEC 62304.

## Main tools

NestJS, Prisma, PostgreSQL (Supabase), Next.js, Flutter, ESP32 Arduino core, scikit-learn and
LightGBM, Caddy, Prometheus, Alertmanager, Loki, Grafana Alloy, Grafana, Wazuh, Tailscale, GitHub
Actions, CodeQL, Semgrep, Gitleaks, Trivy, OWASP ZAP, Syft (anchore SBOM action), cosign.

## Team papers

The Phase 1 paper (up to 5 pages) and the Phase 2 paper (up to 6 pages) are not stored in this
repository. Figures quoted from them in `docs/` are marked as *reported*.
