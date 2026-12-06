---
title: Change management
document_id: MED-OPS-004
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: partially implemented
deployment_status: production
validation_scope: repository settings observed through the GitHub API on 2026-12-06
classification: public-sanitized
---

# Change management

## Repositories

| Remote | Visibility | Role |
| --- | --- | --- |
| Team repository (`origin`) | Private | Team collaboration |
| Deployment repository (`mediane`) | Public | CI, signed images, GitHub Releases; production deploys from its `main` |

Production images are built only from the deployment repository. A change reaches production through
a pull request merged into its `main`, then the [deployment runbook](deployment-runbook.md).

## Controls on a change

| Control | Where | Blocking? |
| --- | --- | --- |
| Pre-commit hooks: gitleaks (staged), private-key detection, merge conflicts, large files, YAML, whitespace, actionlint, hadolint, ESLint and Prettier (backend, frontend), `dart format`, Conventional Commits | Developer machine (`.pre-commit-config.yaml`) | Locally, if installed |
| CI: backend unit and e2e tests, frontend, mobile, Playwright e2e, observability configuration; aggregated by `ci-success` | GitHub Actions `ci.yml` | Fails the run |
| Security workflow: Gitleaks, CodeQL, Semgrep, Trivy filesystem, pre-commit | `security.yml` | Gate in **audit mode** (`SECURITY_GATE_MODE` not set): findings are reported, not blocking |
| Dependency review on pull requests: fails on a new high-severity vulnerability or a denied copyleft license | `security.yml` | Fails the job, independent of the gate mode |
| Containers: build, Trivy image scan, SBOM, cosign signature and SBOM attestation; daily rescan | `containers.yml` | Build and signing failures block; the Trivy scan follows the same audit-mode gate |
| DAST: OWASP ZAP nightly | `dast.yml` | Report only |
| Secret scanning and push protection | GitHub repository settings | Push protection blocks known secret formats |

Observed gaps (2026-12-06, recorded in the [risk register](../10-cybersecurity/risk-register.md)):

- The deployment repository's `main` has **no branch protection and no ruleset**: CI success and
  review are not enforced before a merge.
- Dependabot security updates are disabled.
- The security gate is in audit mode, and 233 code-scanning alerts are open and untriaged.

## Production changes outside Git

Changes made directly on the VPS or the SOC VM follow these rules:

- Back up the file first (`cp -a file file.bak-<UTC timestamp>`), never print secrets.
- `deploy/.env` stays on the VPS (mode 600); only variable **names** appear in documentation.
- Do not change the kernel, Tailscale, UFW, FIM or Active Response settings as a side effect of
  another task. Such a change is its own change, with a rollback.
- Service restarts happen in a maintenance window; `api` and `caddy` recreation costs about 7–10 s of
  unavailability.
- Record what was changed, when, and the verification result (see the [evidence register](../evidence/README.md)).

## Documentation with the change

A pull request that changes behaviour updates the affected documentation in `docs/`
([code-to-documentation map](../reference/code-to-documentation-map.md)). Generated documents are
regenerated, never edited by hand ([conventions](../reference/documentation-conventions.md)).
