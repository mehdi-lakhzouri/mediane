---
title: SIEM validation report
document_id: MED-SIEM-010
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production (agent side) and SOC VM (manager side)
validation_scope: application and agent side verified 2026-12-06; manager reception pending SOC export
classification: public-sanitized
---

# SIEM validation report

## Summary

| Layer | Status | Evidence |
| --- | --- | --- |
| The API writes the expected `mediane.security/1` event | **Verified** (lab 50/50, production 14/15) | Historical: campaign of 2026-12-06 |
| Sensitive values never reach the logs | **Verified** (0 canary occurrences, 0 query strings) | Historical: campaign of 2026-12-06 |
| The agent reads every line, no drop | **Verified** (logcollector counters) | Historical + Observed |
| Rotation keeps every event, once | **Verified in the lab**; one real rotation observed in production | Historical |
| The manager receives the events and the expected rule fires | **PENDING_SOC** | Reported only (see [Reported detections](#reported-detections)) |

**No Wazuh rule is declared validated end-to-end in this document.** End-to-end validation needs the
manager-side alert for each campaign `request_id`, which the SOC evidence export provides
(`runtime/campaign-alert-reception.tsv`).

## Campaign of 2026-12-06

- Build under test: commit `741523d` (PR #12), `SIEM_ENABLED=true`.
- Two runs: a **lab run** (the production Compose stack plus the SIEM overlay, built from the same
  commit, in production mode) and a **production run** (about 34 unauthenticated synthetic requests).
- Every request carried a `request_id` starting with `cmp-<run>-<test id>`, so its events can be found
  in the API log, the Caddy log, Loki and the SIEM.
- Constraints: synthetic data only; no medical data, SOS, SMS, call or vehicle command; no control
  disabled; no load test; no 5xx provoked; Wazuh, Tailscale, UFW, FIM and Active Response not
  modified; no production service restarted. Every production burst stayed under the Prometheus alert
  thresholds.
- The raw campaign files (results, handoff list, replayable lab events) are kept outside the
  repository by the project owner.

### Results

| Scope | Evaluated | PASS | FAIL | SKIPPED |
| --- | --- | --- | --- | --- |
| Production (events really produced and shipped) | 15 | 14 | 1 | 35 |
| Lab only (not shipped to Wazuh) | 50 | 50 | 0 | 1 |
| Infrastructure | 10 | 8 | 0 | 2 |

The only FAIL (P-IAM-05) is a **test-plan error**, not a product defect: the masking test P-CAD-06 is
also a sign-in and used one of the five login slots per minute, so the "fifth failure" was in fact the
sixth request and was correctly rate-limited (429 and `http.rate_limited`). The rate-limit test
P-API-04 passed.

Lab results prove that the application produces the expected event. They say nothing about Wazuh: the
lab logs are not read by any agent.

### Production scenarios

| Test | Request | HTTP | Event written | Stream |
| --- | --- | --- | --- | --- |
| P-IAM-01..04 | Mobile sign-in, unknown account | 401 | `security.login_failed` / `unknown_account` | api-security |
| P-CAD-06 | Same, with a fake e-mail and token in the query string, fake `Authorization`, `Cookie` and password | 401 | `security.login_failed` / `unknown_account` | api-security |
| P-IAM-05 | Sixth sign-in in 60 s | 429 | `http.rate_limited` | api-security |
| P-API-04 | Sign-in over the limit | 429 | `http.rate_limited` | api-security |
| P-API-03 | Web sign-in without CSRF token | 403 | `http.csrf_rejected` / `csrf_validation_failed` | api-security |
| P-API-01 | Protected route without token | 401 | none (by design) | caddy-access |
| P-CAD-03 | Unknown route | 404 | none | caddy-access |
| P-CAD-04 | Ten scanner paths (`/.env`, `/.git/config`, `/wp-login.php`, …) | 404 | none | caddy-access |
| P-CAD-05 | Eight invitation lookups | 401 | none | caddy-access (path masked as `:code`) |
| P-IOT-01 / 03 / 04 | Device heartbeat: malformed, unknown device, stale timestamp | 401 | `iot.auth_failed` with the matching reason | api-security |

Production-side evidence (read-only):

- `security.jsonl` grew by 11 lines; the Prometheus counter `events_written` grew by 11;
  `events_dropped` stayed at 0. No duplicate, no loss, no unrelated event in the window.
- Caddy wrote a line for every campaign request, with masked paths and no query string.
- **Masking**: occurrences of the canary value in both production logs = 0; Caddy lines with `?` in
  the URI = 0; no Bearer token or cookie value in either log.
- Wazuh logcollector (agent side): `security.jsonl` events 4 → 15, drops 0; `access.jsonl` drops 0.
  This proves that the agent **read** the lines. It does not prove reception by the manager.
- Loki was ready and received the API and Caddy streams during the run.

### Lab-only scenarios

Lab coverage that cannot be reproduced in production without accounts, devices or medical routes:

| Domain | Scenarios (all PASS) |
| --- | --- |
| IAM (16) | Login success and failure, MFA challenge, MFA failure, recovery code, refresh, refresh-token reuse, password change failure, session revocation, revoke all sessions, account lockout, exhausted MFA challenge, rate limit |
| IoT (17) | Valid heartbeat, malformed, invalid signature, unknown device, stale timestamp, nonce replay, insecure transport, register, pair, rotate secret, unpair, revoke, delete, address lock-out |
| API (4) | 401 without event, 403 `http.access_denied`, CSRF rejection, rate limit |
| Privacy (7) | Medical data read and write, incident read and list, administrator user read and bulk read, denied reads |
| Caddy (6) | 401, 403, 404, scanner paths, invitation lookups rate-limited, query-string masking |

Scenario IOT-17 (`iot.quota_exceeded`, more than 240 authenticated heartbeats per minute) was not run
in either environment: it is a load test.

### Infrastructure checks

| Check | Result |
| --- | --- |
| API available before and after | PASS |
| Event counters, no drop, no alert fired | PASS |
| Loki ready, streams present | PASS |
| Request-bound events: 11 expected, 11 found, 0 duplicates | PASS |
| Logcollector counters after the 60 s state refresh | PASS (agent read only) |
| Caddy lines present and masked | PASS |
| Lab: real rotation under traffic, 60/60 API and 60/60 Caddy lines, new file keeps `0640 65532:65532` | PASS |
| Lab: `events_written` equals the number of request-bound lines | PASS |
| Production rotation | SKIPPED (forcing it would change production files); the scheduled rotation ran at 00:01 UTC the same day |
| Lab Caddy size-based roll | SKIPPED (needs about 100 MiB of traffic) |

### Detection-relevant observations

The campaign recorded eight observations (OBS-01 to OBS-08). Those that constrain detection rules are
listed in [detection-engineering.md](detection-engineering.md#application-behaviour-that-constrains-the-rules).
Two more apply to the validation procedure:

- **OBS-07**: logcollector counters are refreshed once a minute. Take agent-side evidence at least
  60 s after the traffic.
- **OBS-08**: the expected Wazuh rule IDs are not in the repository (`MATRIX.md` has an empty
  expected-detection column). The rule ID per scenario has to be filled from the manager.

## Deployment of 2026-12-05 (Historical)

The release that enabled the security event log was deployed on 2026-12-05 with the procedure in
[../17-operations/deployment-runbook.md](../17-operations/deployment-runbook.md). Summary of the
deployment report:

| Item | Result |
| --- | --- |
| Image signature and provenance | `cosign verify` and attestation verification passed before the switch |
| Unavailability during the switch | 7.1 s (25 probe timeouts and three 502 responses); 9.7 s in the rehearsal |
| 15-minute watch after the switch | 15/15 health checks 200, 0 5xx |
| First scheduled log rotation | Succeeded the same evening |

## Reported detections

Reported by the project owner from the SOC dashboard, not yet backed by an exported alert extract:

| Item | Reported status |
| --- | --- |
| Rule 100110 | Confirmed on production events |
| Rule 100171 | Confirmed on production events |
| Correlation rule 100180 (repeated IAM failures) | Seen in the dashboard after the campaign |
| Correlation rule 100186 (repeated scanner activity) | Seen in the dashboard after the campaign |
| Synthetic rule tests | 74/74 passed |
| Dashboard after the campaign | 44 application alerts, 2 high, 2 correlation, 4 IoT |

The actions matched by rules 100110 and 100171 are not named in the repository, so they cannot be
mapped to a campaign scenario yet.

## Manager reception: what remains to confirm

| Request (`request_id` suffix) | Expected event | Status |
| --- | --- | --- |
| P-IAM-01, P-IAM-02, P-CAD-06, P-IAM-03, P-IAM-04 | `security.login_failed` / `unknown_account` | PENDING_SOC |
| P-IAM-05, P-API-04 | `http.rate_limited` | PENDING_SOC |
| P-API-03 | `http.csrf_rejected` | PENDING_SOC |
| P-IOT-01, P-IOT-03, P-IOT-04 | `iot.auth_failed` (malformed, unknown_device, stale_timestamp) | PENDING_SOC |
| P-API-01, P-CAD-03, P-CAD-04, P-CAD-05 | Caddy 401 / 404 lines | PENDING_SOC |

Procedure: for each API event, search the manager alerts for `data.request_id`; for Caddy lines,
search by time, path and status (Caddy does not keep request headers). Record the rule ID for each
scenario. A rule becomes **validated end-to-end** only when its alert is found for the campaign event
that should trigger it.

## Related documentation

[Detection engineering](detection-engineering.md) · [SOC platform](wazuh-soc-platform.md) ·
[Log collection and rotation](log-collection-and-rotation.md) · [Troubleshooting](siem-troubleshooting.md) ·
[SIEM detection testing](../16-testing-and-validation/siem-detection-testing.md)
