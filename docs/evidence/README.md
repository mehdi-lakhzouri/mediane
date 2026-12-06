---
title: Evidence register
document_id: MED-EVD-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: register
deployment_status: not applicable
validation_scope: sanitized index of the evidence used by this documentation; raw artifacts stay outside the repository
classification: public-sanitized
---

# Evidence register

This register lists the evidence behind the documentation. Raw artifacts (logs, host outputs,
campaign files) may contain addresses, identifiers or personal data, so they are **kept outside the
repository** by the project owner. Only sanitized summaries are published in `docs/`.

| ID | Date | Kind | Evidence class | Content (sanitized) | Used in |
| --- | --- | --- | --- | --- | --- |
| E-01 | 2026-12-05 | GitHub Actions runs on `741523d` | CI | Test counts (backend 293 unit, 151 e2e; web 34; mobile 162), lint, scanners, container build, signature self-verification | [Testing](../16-testing-and-validation/README.md), [DevSecOps](../13-devsecops/README.md) |
| E-02 | 2026-12-06 | Code-scanning API export | CI | 216 open alerts by tool and severity | [Security scanning](../13-devsecops/security-scanning.md) |
| E-03 | 2026-12-06 | GitHub repository settings (API) | Observed | `main` unprotected, no ruleset, secret scanning and push protection on, Dependabot security updates off | [Risk register](../10-cybersecurity/risk-register.md) |
| E-04 | 2026-12-06 | Read-only SSH review of the production VPS | Observed | OS, resources, firewall, SSH settings, containers, networks, volumes, Wazuh agent configuration | [Infrastructure](../12-infrastructure/README.md), [agent deployment](../15-siem-and-soc/wazuh-agent-deployment.md) |
| E-05 | 2026-12-06 | Read-only SSH review of the SOC VM (dedicated unprivileged account, no sudo, no Docker socket) | Observed | Listening sockets, Wazuh port exposure; inaccessible files listed | [SOC platform](../15-siem-and-soc/wazuh-soc-platform.md) |
| E-06 | 2026-12-05 | Production deployment report | Historical | Signature checks, 7.1 s unavailability, 15-minute watch without 5xx, first log rotation | [Deployment runbook](../17-operations/deployment-runbook.md), [SIEM validation](../15-siem-and-soc/siem-validation-report.md#deployment-of-2026-12-05-historical) |
| E-07 | 2026-12-06 | SIEM end-to-end campaign report | Historical | Lab 50/50, production 14/15, infrastructure 8 pass and 2 skipped; masking canaries | [SIEM validation](../15-siem-and-soc/siem-validation-report.md) |
| E-08 | 2026-11-16 | AI synthetic baseline | Repository | `docs/ai-synthetic-baseline.json`: 8 scenarios, 0 errors, 9 quality findings | [Model validation](../08-ai/model-validation.md) |
| E-09 | 2026-12-06 | Vercel project metadata (API) | Observed | Project and deployment status of the console; no environment values read | [Deployment runbook](../17-operations/deployment-runbook.md#console-vercel) |
| E-10 | 2026-12-03 | Android release 1.2.0 | Repository | GitHub Release with APK SHA-256 and signer fingerprint | [Mobile release](../17-operations/mobile-release.md) |
| E-11 | 2026-12-06 | SOC evidence export `20261206T144355Z`, run by the SOC owner and read by the documentation account | Observed | 154 sanitized files, self-check passed: manager version, daemons and configuration, agents and groups, the 9 deployed rule files, 74/74 synthetic test results, campaign alert reception, alert counts per rule, dashboard pack v1, working-copy tailnet policy. Certificates, keys, `.env`, internal users and dashboard API credentials excluded by the script | [Validation report](../15-siem-and-soc/siem-validation-report.md#manager-reception-2026-12-06), [SOC platform](../15-siem-and-soc/wazuh-soc-platform.md), [rule catalog](../15-siem-and-soc/custom-rules-catalog.md) |

## Rules for adding evidence

1. Store the raw artifact outside the repository; record here its date, kind and what it proves.
2. Publish only summaries with placeholders (`<vps-public-ip>`, `<soc-tailnet-ip>`, `<api-domain>`).
3. Never publish secrets, tokens, keys, personal data, medical data or real phone numbers.
4. A screenshot or log excerpt published in `docs/assets/` must be reviewed for the same items first.
