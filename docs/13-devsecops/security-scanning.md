---
title: Security scanning and vulnerability management
document_id: MED-DSO-002
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented (audit mode)
deployment_status: GitHub Actions
validation_scope: code-scanning API, 2026-12-06
classification: public-sanitized
---

# Security scanning and vulnerability management

## Scanners

| Scanner | Scope | Configuration | Output |
| --- | --- | --- | --- |
| Gitleaks | Git history and changes | `.gitleaks.toml` (default rules + narrow allowlist) | SARIF → code scanning |
| CodeQL | JavaScript/TypeScript (and other detected languages) | `.github/codeql/codeql-config.yml` | Code scanning |
| Semgrep OSS | Source code | `.semgrepignore` | Code scanning |
| Trivy filesystem | Lock files, IaC (Dockerfiles, Compose) | `.trivyignore` | Code scanning |
| Trivy image | Published `backend`, `migrate`, `web` images (HIGH, CRITICAL) | `.trivyignore` | Code scanning (`trivy-published-*`) |
| Dependency review | New dependencies in a pull request | Fails on high severity or denied copyleft licenses | Pull request check |
| OWASP ZAP | Running API and console: OpenAPI import, spider, passive rules, time-boxed active scan (20 min) | `.github/dast/` (`zap-alert-filters.json`) | SARIF → code scanning, report artifact |
| GitHub secret scanning | Pushes | Repository setting, push protection on | Security tab |

## Gate mode

`SECURITY_GATE_MODE` (repository variable) switches Gitleaks, CodeQL, Semgrep, Trivy and ZAP between
`audit` (report, exit 0) and `enforce` (fail the job). It is **not set** on 2026-12-06, so every one of
them runs in audit mode. Dependency review always fails on a high-severity finding.

## Open alerts (code-scanning API, 2026-12-06)

| Tool | Open | By severity |
| --- | --- | --- |
| Trivy | 148 | high 16, medium 103, low 26, note 3 — no critical |
| ZAP | 30 | warning 10 (CSP `unsafe-inline`), informational 20 |
| Semgrep | 17 | error 5, warning 12 |
| CodeQL | 15 | high 14, medium 1 |
| Gitleaks | 6 | warning 6 |
| **Total** | **216** | |

Earlier the same day the total was 233, including one critical (`cross-spawn` in the published
`migrate` image). It was closed by the rescan of the images rebuilt after the dependency update of
2026-12-05 (commit `0be7245`). Counts change with every rescan: quote them with their date.

Notes for triage:

- Most Trivy alerts are counted once per image: the same OS package CVE (zlib, zstd, OpenSSL QUIC)
  appears in `backend`, `migrate` and `web`. The `migrate` image also carries build-time npm packages
  (glob, minimatch, nodemailer, fast-uri).
- Alerts under `trivy-image-ai` belong to an AI image that is no longer built (the AI service was
  removed from the VPS on 2026-12-02); they should be closed as obsolete.
- The Gitleaks alert on a removed deployment document disappears with its deletion.
- The CodeQL and Semgrep findings are triaged in the [risk register](../10-cybersecurity/risk-register.md#application):
  several are likely false positives with a code reference, five are true positives of low impact.

## Triage procedure

1. For each alert: confirm reachability (is the code or package used at run time, from untrusted
   input?).
2. True positive → issue with an owner and a due date; link it in the risk register.
3. False positive → dismiss in code scanning with the reason (`false positive` / `used in tests`) and a
   one-line justification.
4. Accepted risk → entry in [risk-acceptances.md](../10-cybersecurity/risk-acceptances.md) and, for
   Trivy, a `.trivyignore` line with `exp:` date.
5. When no high or critical alert is open without a decision, set `SECURITY_GATE_MODE=enforce`.

## Base-image updates

Image CVEs in OS packages are fixed by rebuilding on an updated base image: bump the base image digest
in the Dockerfile, let the Containers workflow rebuild, verify, deploy. The daily rescan reports new
CVEs in already-published images.
