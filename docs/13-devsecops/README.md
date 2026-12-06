---
title: DevSecOps pipeline
document_id: MED-DSO-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: GitHub Actions on the deployment repository
validation_scope: workflow files; runs of 2026-12-05 and 2026-12-06 observed through the GitHub API
classification: public-sanitized
---

# DevSecOps pipeline

Four GitHub Actions workflows run on the deployment repository. Third-party actions are pinned to a
commit SHA. Composite actions in `.github/actions/` set up the backend and frontend toolchains,
detect repository features and publish SARIF reports.

```mermaid
flowchart LR
  PR[Pull request / push to main] --> CI[ci.yml]
  PR --> SEC[security.yml]
  PR --> CON[containers.yml]
  CI --> OK{ci-success}
  CON -->|main only| PUB[Publish, sign, attest images]
  PUB --> DEP[Manual deployment with pinned digests]
  CRON1[Weekly] --> SEC
  CRON2[Daily] --> RESCAN[containers.yml rescan]
  CRON3[Nightly] --> DAST[dast.yml ZAP]
```

## Workflows

| Workflow | Triggers | Jobs |
| --- | --- | --- |
| `ci.yml` | Pull request, push to `main`, manual | `changes` (path filter) → `backend` (lint, types, unit and e2e tests, build), `frontend` (lint, types, build), `mobile` (format, analyze, tests), `e2e-playwright`, `observability` → `ci-success` |
| `security.yml` | Pull request, push to `main`, Monday 03:17 UTC, manual | Gitleaks, CodeQL, Semgrep, Trivy filesystem (dependencies and IaC), dependency review, pre-commit |
| `containers.yml` | Changes under `backend/` or `frontend/`, tags `v*`, daily schedule | Build `backend`, `migrate` and `web` images, Trivy image scan, SBOM, cosign signature and attestation; re-scan of the published images |
| `dast.yml` | Nightly 02:00 UTC, manual | OWASP ZAP against the stack built from the commit, in production mode on an isolated network, destroyed afterwards |

## Latest results on commit `741523d` (CI, Observed)

| Check | Result |
| --- | --- |
| Backend unit tests | 293 passed (41 suites) |
| Backend e2e tests | 151 passed, 1 skipped (13 suites) |
| Mobile (Flutter) tests | 162 passed |
| Web e2e (Playwright) | 34 passed |
| CI, Security, Containers workflows | Success on 2026-12-05; Containers rescan success on 2026-12-06 |
| DAST | Success on 2026-12-05 and 2026-12-06: 0 high; scheduled runs of 2026-12-04 and 2026-12-05 had failed |

Workflow success does not mean "no findings": the security gate runs in audit mode
([security-scanning.md](security-scanning.md)).

## Not in CI

- The Python AI tests (55 test functions by static count) are not run by any workflow.
- Firmware is not compiled in CI.
- The SOC rules are not tested in CI (they are not in the repository).

## Documents

| Document | Content |
| --- | --- |
| [security-scanning.md](security-scanning.md) | Scanners, gate mode, open alerts, triage procedure |
| [supply-chain-security.md](supply-chain-security.md) | Pinning, SBOM, signatures, verification at deployment |
