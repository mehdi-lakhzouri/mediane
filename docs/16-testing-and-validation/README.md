---
title: Testing and validation
document_id: MED-TST-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: CI and local
validation_scope: CI run on 741523d; local and lab campaigns as dated
classification: public-sanitized
---

# Testing and validation

## Test inventory

| Component | Framework | Location | Count (latest evidence) | Runs in CI |
| --- | --- | --- | --- | --- |
| Backend unit | Jest | `backend/src/**/*.spec.ts` | 293 tests, 41 suites (CI, `741523d`) | Yes |
| Backend e2e (real PostgreSQL) | Jest + Supertest | `backend/test/*.e2e-spec.ts` | 151 passed, 1 skipped, 13 suites (CI) | Yes |
| SIEM artifacts consistency | Jest | `backend/test/siem/` | Included in e2e | Yes |
| Web console e2e | Playwright | `frontend/apps/web/e2e/specs` | 34 passed (CI) | Yes |
| Web console manual checks and screenshots | Node scripts (`*.check.mjs`, `*.shots.mjs`) | `frontend/apps/web/e2e` | — | No |
| Mobile | `flutter test` (unit, widget) | `driver_health_app/test` | 162 passed (CI) | Yes |
| AI dashboard and gateway | pytest | `AI module/dashboard_ai_models/tests` | 55 test functions (static count) | **No** |
| Observability rules | `promtool test rules` | `observability/prometheus/tests` | SIEM rule group | Yes |
| Firmware | Bench sketches (`test_espnow_comm`, `test_espnow_motor`, `test_front_follow`, `test_pullover`, `test_right_side`, `test_tls`, `test_ultrasonic`) | `firmware/` | Manual, results not recorded | No |
| Security | Gitleaks, CodeQL, Semgrep, Trivy, ZAP | `.github/workflows/` | See [security scanning](../13-devsecops/security-scanning.md) | Yes (audit mode) |
| SIEM end to end | Campaign scripts | Outside the repository | Lab 50/50, production 14/15 (2026-12-06) | No |

## What the backend e2e suites cover

`admin-incidents`, `admin-users`, `app`, `auth`, `families`, `mfa`, `mobile-dashboard`,
`mobile-onboarding`, `notifications`, `safety`, `security-events`, `vehicle`, plus the SIEM artifacts
check. They run against a real PostgreSQL database (`TEST_DATABASE_URL`), with simulated mail and SMS
channels: no real message is sent.

## Running the tests locally

```bash
cd backend && npm test && npm run test:e2e          # needs TEST_DATABASE_URL
cd frontend && pnpm lint && pnpm typecheck && pnpm build
cd frontend/apps/web && pnpm exec playwright test
cd driver_health_app && flutter test
cd "AI module/dashboard_ai_models" && python -m pytest tests
```

## Validation beyond unit tests

| Activity | Evidence | Document |
| --- | --- | --- |
| SIEM end-to-end campaign (lab and production) | 2026-12-06 report | [siem-validation-report.md](../15-siem-and-soc/siem-validation-report.md) |
| SIEM rule testing | Reported 74/74 synthetic tests | [siem-detection-testing.md](siem-detection-testing.md) |
| Production deployment with downtime measurement | 2026-12-05 report | [deployment-runbook.md](../17-operations/deployment-runbook.md) |
| DAST | Nightly ZAP | [security-scanning.md](../13-devsecops/security-scanning.md) |
| AI detection on synthetic scenarios | Baseline of 2026-11-16 with failing quality checks | [../08-ai/model-validation.md](../08-ai/model-validation.md) |
| Vehicle pull-over and fail-safes | Bench sketches, demonstrations | [../07-iot-and-vehicle/](../07-iot-and-vehicle/README.md) |

## Gaps

1. Python AI tests are not in CI.
2. Firmware is neither compiled nor tested in CI; bench results are not recorded.
3. No load or soak test of the API; the device quota scenario `iot.quota_exceeded` has never been run.
4. No restore test of backups.
5. No benchmark of detection latency on target hardware is recorded in the repository.
