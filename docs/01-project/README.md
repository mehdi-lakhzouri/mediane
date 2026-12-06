---
title: Project overview
document_id: MED-PRJ-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: prototype in production for the platform; research models for detection
deployment_status: production (API on a VPS, console on Vercel, Android APK); cabin unit and robot car in demonstration
validation_scope: repository, CI on 741523d, production observations of 2026-12-05 and 2026-12-06
classification: public-sanitized
---

# Mediane: project overview

Mediane (product name **CabinGuard**) is the team's answer to the **CabinGuard-ADI** technical
challenge of TSYP14 (IEEE EMBS and VTS). The challenge asks for an in-cabin system that detects acute
medical events in a driver (seizure, cardiac arrhythmia or arrest, stroke) early and with few false
alarms, and links that decision to a secure, minimum-risk vehicle response and a privacy-preserving
emergency message.

## Problem

A driver who suddenly loses the capacity to drive endangers themselves and others. The challenge is
not to screen people with a medical history, but to recognise a dangerous deterioration early enough
to reduce harm, without unsafe false alarms, while protecting biometric data and refusing tampered or
unauthorised commands.

## What the team built

| Part | Role | Status | Documentation |
| --- | --- | --- | --- |
| Backend API (NestJS) | Accounts, families, cabin units, detections, incidents, emergency notifications, car link | Production | [03-backend](../03-backend/README.md) |
| Database | PostgreSQL schema with 13 migrations | Production (Supabase) | [04-database](../04-database/README.md) |
| Web console (Next.js) | Administration, incident register, cabin unit management, APK download | Production (Vercel) | [05-frontend](../05-frontend/README.md) |
| Driver app (Flutter) | Onboarding, safety status, incident countdown, SOS, family, robot car | Android APK 1.2.0 | [06-mobile](../06-mobile/README.md) |
| Cabin unit (Python) | Four research models replaying public datasets, signed gateway to the API | Laptop demonstration | [08-ai](../08-ai/README.md) |
| Robot car (two ESP32) | Sensor and gateway ECU, drive ECU with pull-over and fail-safes | Bench prototype | [07-iot-and-vehicle](../07-iot-and-vehicle/README.md) |
| Observability | Prometheus, Alertmanager, Loki, Alloy, Grafana | Production (VPS) | [14-observability](../14-observability/README.md) |
| SIEM | Wazuh agent on the VPS, manager on a separate SOC VM over Tailscale | Deployed 2026-12-05; end-to-end detection verified on 2026-12-06 | [15-siem-and-soc](../15-siem-and-soc/README.md) |
| DevSecOps | CI, SAST, SCA, secrets, containers, DAST, signed images with SBOM | Running on GitHub Actions | [13-devsecops](../13-devsecops/README.md) |

## Medical events covered

| Event | Detector | Data used | Sent to the backend as |
| --- | --- | --- | --- |
| Cardiac (VT, VF, asystole, extreme bradycardia) | LightGBM on steering-wheel ECG and PPG | PhysioNet CinC 2015, PTT volunteers | `CARDIAC_EMERGENCY` |
| Seizure (and type) | Accelerometer and heart rate models | Open Seizure Database, PTT volunteers | `SEIZURE` |
| Stroke | Face landmarks and voice | NeuroFace | `STROKE` |
| Normal driving | Absence of alarm | PTT volunteers | — |
| Driver-raised emergency | SOS button in the app | — | `SOS` |

## Honest status

- The models are research models. Their accuracy on real drivers is **not established**, and the
  stored synthetic baseline fails its quality gate ([model validation](../08-ai/model-validation.md)).
- Sensors are replayed from public recordings; no live in-car sensor acquisition exists
  (`GatewaySource.read()` is not implemented). Detections from the dashboard are `REPLAY` and never
  open an emergency incident.
- The three-ECU CAN design with SecOC, presented in Phase 1, is **not implemented**; the implemented
  vehicle link is ESP-NOW between two ESP32 boards, and the in-car integrity checks are not
  cryptographic authentication.
- No certification or regulatory compliance is claimed
  ([standards and regulations](../11-privacy-and-compliance/standards-and-regulations.md)).
- Main open risks: optional MFA for administrators (R-16), unprotected `main` branch (R-01),
  ESP-NOW keys in public sources (R-30), no automated off-host backup (R-20), single VPS without swap or API memory limit (R-22)
  ([risk register](../10-cybersecurity/risk-register.md)).

## Challenge mapping

The official scoring (Phase 1: 55 points, Phase 2: 50 points, plus bonus) is mapped to evidence in
the [challenge evidence matrix](../19-project-assurance/challenge-evidence-matrix.md).

## Where to go next

- Architecture: [02-architecture](../02-architecture/README.md)
- Journeys: [09-business-workflows](../09-business-workflows/README.md)
- Security: [10-cybersecurity](../10-cybersecurity/README.md)
- Documentation conventions and evidence classes:
  [documentation-conventions.md](../reference/documentation-conventions.md)
