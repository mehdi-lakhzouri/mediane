---
title: Engineering review and verification gaps
document_id: MED-ASR-004
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: review
deployment_status: not applicable
validation_scope: documentation audit of 2026-12-06 across the repository, CI, the VPS and the SOC VM (read-only)
classification: public-sanitized
---

# Engineering review and verification gaps

This review was written while rebuilding the documentation on 2026-12-06. Every statement in `docs/`
carries an evidence class ([conventions](../reference/documentation-conventions.md)); this page
collects what could **not** be verified, and the corrections found on the way.

## Strengths

- One consistent backend architecture with global guards, strict validation and an error envelope.
- Device and car links signed end to end, with nonces, expiries and route-bound keys, covered by
  real-database e2e tests.
- Replay-safe detection path: research models cannot call a driver's contacts.
- Supply chain: SHA-pinned actions, digest-pinned base images, signed images with SBOM and provenance.
- Observability and SIEM configuration tested in CI (`promtool`, `amtool`, Loki and Alloy validation,
  generated Wazuh rules with their tests).
- Generated references (API, data dictionary, ER diagram, rule catalogue) with a `--check` mode, so
  they cannot drift silently.

## Corrections made during the audit

| Former statement | Fact on `741523d` |
| --- | --- |
| Two-step verification is mandatory for administrators | Optional for every role since commit `5f75f0c` (`MFA_REQUIRED_ROLES` is empty) |
| The app shows the latest available version | Only `minimumSupportedVersion` is enforced; `latestVersion` is parsed but unused |
| Redis backs the rate limiter | Counters are in memory; Redis is started locally but unused |
| Detection and vehicle response are outside the implementation (old root README) | Both exist as a replay prototype and a robot car |
| 233 open code-scanning alerts with one critical | 216 open, no critical, after the rebuild following `0be7245` |

## Verification gaps

| # | Gap | Why it matters | How to close it |
| --- | --- | --- | --- |
| G-01 | Wazuh manager reception and rule firing for the 2026-12-06 campaign are not evidenced (**PENDING_SOC**) | No rule can be called validated end to end | Run the SOC export script and update the [validation report](../15-siem-and-soc/siem-validation-report.md) |
| G-02 | SOC components, versions, dashboard panels and index retention are reported, not observed | The SOC description rests on statements | Same export (`components/`, `dashboard/`, `indexer/`) |
| G-03 | No model baseline on real datasets; reported AUCs not reproduced | Detection claims rest on the papers | Run `check_scenarios.py --json-report` with the datasets and commit the report |
| G-04 | Firmware bench tests have no recorded results; firmware is not compiled in CI | Fail-safe timings are design values | Record runs; add an Arduino CLI build job |
| G-05 | Third ESP32 board has no firmware in the repository | Hardware cannot be documented beyond its existence | Version its sketch or mark it not integrated |
| G-06 | Python AI tests do not run in CI | Gateway regressions would go unnoticed | Add a job with `requirements.lock` |
| G-07 | No backup restore test; Supabase plan and point-in-time recovery not documented | Recovery time is unknown | Restore drill on a scratch project ([backup and recovery](../17-operations/backup-and-recovery.md)) |
| G-08 | No load or soak test; `iot.quota_exceeded` never triggered | Capacity of the single VPS is unknown | A short k6 or autocannon run on a staging copy |
| G-09 | Tailnet access policy not exported | Who can reach the SOC and the VPS over Tailscale is not documented | Export the policy without keys |
| G-10 | Real SMS delivery is not evidenced in the repository (tests use simulated channels) | The alert path to contacts is unproven end to end | A dated, consented test to a team phone, recorded in [evidence](../evidence/README.md) |
| G-11 | Vercel project settings (environment variables, protection) observed through the API only for project metadata | Console configuration rests on the repository | Export non-secret project settings |
| G-12 | Detection latency on target hardware not measured | The brief asks for latency | Time the four models on the demo laptop |
| G-13 | `SECURITY.md` asks for private vulnerability reporting, but the feature is disabled on the deployment repository (GitHub API, 2026-12-06) | Reporters have no private channel | Enable private vulnerability reporting in the repository settings |

## Documentation migration

The 25 Markdown files deleted from the former layout were migrated into this set; the mapping is in the
[documentation inventory](../reference/documentation-inventory.md). Code comments and configuration
files that linked to removed files now point to their new location; those non-Markdown edits change
no behaviour.
