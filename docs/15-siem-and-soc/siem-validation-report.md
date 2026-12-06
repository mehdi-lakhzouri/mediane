---
title: SIEM validation report
document_id: MED-SIEM-010
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production (agent side) and SOC VM (manager side)
validation_scope: application, agent and manager side verified for the campaign of 2026-12-06 (manager alerts from the SOC evidence export)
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
| The manager receives the events and the expected rule fires | **Verified** for the 11 API events (matched by `request_id`) and for the Caddy 429, 403 and scanner cases (matched by time); partial for Caddy 401 | Observed: SOC evidence export of 2026-12-06 (see [Manager reception](#manager-reception-2026-12-06)) |

Nine Mediane rules are **validated end to end** on production events: 100110, 100180, 100152, 100151,
100131 (API stream) and 100172, 100175, 100173, 100186 (Caddy stream). Rule 100171 received production
lines but cannot be tied to a given request from the export. The other 46 rules are validated only by
the synthetic tests (74 of 74 pass).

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
  expected-detection column). They are now filled from the manager in
  [Manager reception](#manager-reception-2026-12-06).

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

## Manager reception (2026-12-06)

Source: SOC evidence export `20261206T144355Z` (manager alert files of December 2026, reduced to rule,
level, `request_id`, action and reason; no full log, no address). Each alert appears twice in the raw
extract because the script read both the daily archive and `alerts.json`; the tables count each alert
once.

### API events (matched by `request_id`)

| Test | `request_id` suffix | Event | Rule | Level | Alert time (UTC) | Result |
| --- | --- | --- | --- | --- | --- | --- |
| P-IAM-01 | `P-IAM-01` | `security.login_failed` / `unknown_account` | 100110 | 5 | 10:43:58.495 | Validated |
| P-IAM-02 | `P-IAM-02` | same | 100110 | 5 | 10:44:00.495 | Validated |
| P-CAD-06 | `P-CAD-06` | same | 100110 | 5 | 10:44:00.502 | Validated |
| P-IAM-03 | `P-IAM-03` | same | 100110 | 5 | 10:44:00.502 | Validated |
| P-IAM-04 | `P-IAM-04` | same (fifth failure from the same address in 60 s) | **100180** (correlation, T1110) | 10 | 10:44:02.495 | Validated: the correlation alert replaces 100110 for that event |
| P-API-04 | `P-API-04` | `http.rate_limited` | 100152 | 5 | 10:44:02.502 | Validated |
| P-IAM-05 | `P-IAM-05` | `http.rate_limited` | 100152 | 5 | 10:44:02.502 | Validated |
| P-API-03 | `P-API-03` | `http.csrf_rejected` / `csrf_validation_failed` | 100151 | 8 | 10:44:04.498 | Validated |
| P-IOT-01 | `P-IOT-01` | `iot.auth_failed` / `malformed` | 100131 | 8 | 10:44:04.502 | Validated |
| P-IOT-03 | `P-IOT-03` | `iot.auth_failed` / `unknown_device` | 100131 | 8 | 10:44:04.571 | Validated |
| P-IOT-04 | `P-IOT-04` | `iot.auth_failed` / `stale_timestamp` | 100131 | 8 | 10:44:06.498 | Validated |

11 events written by the API, 11 alerts on the manager, all on agent 001 and the `api-security` stream,
with the expected action and reason.

### Caddy lines (matched by time)

Caddy alerts carry no `request_id` in the export, so they are matched by rule and timestamp (exact
first and last alert times per rule and day).

| Test | Caddy status | Expected rule | Alerts on 2026-12-06 | Result |
| --- | --- | --- | --- | --- |
| P-IAM-05, P-API-04 | 429 | 100172 | 2, both at 10:44:02.504 | Validated |
| P-API-03 | 403 | 100175 | 2: 10:21:12 (earlier check) and 10:44:04.502 | Validated |
| P-CAD-04 (11 scanner requests) | 404 | 100173, then 100186 | 100173: 4 and 100186: 1, between 10:44:06 and 10:44:10 | Validated for the 5 requests whose path is in the rule's list; 6 paths are not covered ([gap](detection-engineering.md#gaps-found-with-the-export)) |
| P-API-01, P-CAD-05, sign-in 401s | 401 | 100171 | 20 between 10:15:48 and 10:44:14 | Received; not attributable per request from the export |
| P-CAD-03 (unknown route) | 404 | none | — | As expected: no rule targets a generic 404 |
| P-CAD-05 (invitation enumeration) | 401 | 100174, 100187 expected by the design | none | **Not detected**: these rules need a 404, the unauthenticated lookup gets 401 ([gap](detection-engineering.md#gaps-found-with-the-export)) |

### Rule totals for 2026-12-06

44 alerts from 10 Mediane rules, 2 of them correlation alerts at level 10 and 4 IoT alerts. Per-rule
counts are in [wazuh-soc-platform.md](wazuh-soc-platform.md#dashboards). These figures match the
dashboard summary the project owner reported after the campaign (44 application alerts, 2 high,
2 correlation, 4 IoT).

## Related documentation

[Detection engineering](detection-engineering.md) · [Rule catalog](custom-rules-catalog.md) · [SOC platform](wazuh-soc-platform.md) ·
[Log collection and rotation](log-collection-and-rotation.md) · [Troubleshooting](siem-troubleshooting.md) ·
[SIEM detection testing](../16-testing-and-validation/siem-detection-testing.md)
