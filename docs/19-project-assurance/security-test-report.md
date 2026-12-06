---
title: Security test report
document_id: MED-ASR-002
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: report
deployment_status: covers production (API, VPS, SIEM agent) and the prototype (cabin unit, robot car)
validation_scope: automated tests in CI, scanners, SIEM campaign of 2026-12-06, read-only host observations; no third-party penetration test
classification: public-sanitized
---

# Security test report

## Scope and method

| Method | What it covers | Evidence class |
| --- | --- | --- |
| Backend e2e tests against a real PostgreSQL | Authentication, sessions, CSRF, device signatures, car link, authorization, security events | CI on `741523d` |
| Python tests of the cabin unit | Gateway signing, outbox, quarantine, model integrity counters, robot link | Repository (not in CI) |
| Static and dependency scanning | CodeQL, Semgrep, Gitleaks, Trivy, dependency review | CI; code-scanning API on 2026-12-06 |
| Dynamic scanning | OWASP ZAP baseline | CI (nightly) |
| SIEM campaign | Synthetic attacks against production and a lab copy | Historical (2026-12-06) |
| Host review | SSH, firewall, listening ports, container settings on the VPS and the SOC VM | Observed (2026-12-06), read-only |
| Firmware fail-safes | Bench sketches | Reported; results not recorded |

No independent penetration test has been performed. Results below describe what the tests check;
they do not certify the absence of vulnerabilities.

## Challenge scenarios: failure and adversarial handling

The challenge asks for safe or rejecting behaviour under sensor, communication and processing
failures, tampered, replayed or missing data, and unauthorised commands.

| Scenario | Expected behaviour | Where it is tested | Result |
| --- | --- | --- | --- |
| Tampered request from a cabin unit | Rejected (signature covers method, path, timestamp, nonce, body hash) | `safety.e2e-spec.ts` "rejects replays, tampering, stale clocks and wrong keys alike"; "binds the signature to the route and the method" | Pass (CI) |
| Replayed request | Accepted once, even when copies race; replay logged as a security event | `safety.e2e-spec.ts` "accepts a replayed request once, even when the copies race"; `security-events.e2e-spec.ts` "…then flags its replay" | Pass (CI) |
| Forged signature | Rejected, one `auth_failed` event | `security-events.e2e-spec.ts` | Pass (CI) |
| Stale or future clock | Rejected outside ±300 s | `safety.e2e-spec.ts` | Pass (CI) |
| Car key used on a unit route, or the reverse | Rejected: each key only on its own routes | `vehicle.e2e-spec.ts` "accepts each key only on its own routes" | Pass (CI) |
| Forged reply to the car | Replies signed with the car key and the nonce of the report | `vehicle.e2e-spec.ts` "signs every reply to the car…"; `firmware/test_tls` for the server certificate | Pass (CI); TLS sketch manual |
| Duplicate or late car command | One pending command per car; expiry after 30 s; last ID kept in flash | `vehicle.e2e-spec.ts`, `car.service.spec.ts`; firmware | Pass (CI) for the API; firmware not tested in CI |
| Replayed or delayed detection | Recorded, never opens an incident | `safety.e2e-spec.ts` "never activates replay or delayed data" | Pass (CI) |
| Detection after the unit was reassigned | Rejected; buffered events not re-assigned | `safety.e2e-spec.ts`; `test_gateway.py` quarantine test | Pass (CI); Python not in CI |
| Model file swapped | Refused at load (SHA-256 manifest); unknown hash rejected by the API | `pipeline/detectors.py`; `ai-gateway.service.ts`; `test_observability.py` | Repository |
| Communication failure, cabin unit → API | Events kept in the outbox; retry honours `Retry-After` | `test_dashboard_gateway.py`, `test_gateway.py` | Repository (not in CI) |
| Processing failure (data source) | Error reaches the page, playback stops, detectors reported unavailable | `test_dashboard_play.py`, `test_dashboard_gateway.py` | Repository (not in CI) |
| Communication failure, gateway ↔ drive ECU | No valid frame for 300 ms → stop in lane; keep-alive lost 1 s → pull-over | `firmware/drive_ecu` logic; `test_pullover` sketch | Reported; no recorded result |
| Sensor failure (ultrasonic) | Sensor fault flag → stop in lane | `firmware/drive_ecu`; `test_ultrasonic` sketch | Reported; no recorded result |
| Unauthorised command to the car | Only `0`, `1`, `R` accepted; `R` refused unless parked | Firmware logic; `test_robot_link.py` covers the dashboard side (pull-over, then reset) | Repository; firmware not in CI |
| Malformed or incomplete request | The validation pipe rejects unknown properties and fields that fail their DTO rules, with details | `app.e2e-spec.ts` "rejects unknown body properties" (unknown fields are tested explicitly; required fields rely on the DTO rules) | Pass (CI) |
| Missing sensor frames | See "Communication failure, gateway ↔ drive ECU" | Firmware | Reported |
| False alarm cancelled by the driver | Robot keeps driving; incident becomes `FALSE_ALARM` | `test_robot_link.py`; `safety.e2e-spec.ts` | Repository / CI |

## Web and identity controls

| Control | Test | Result |
| --- | --- | --- |
| No access without a session | `app.e2e-spec.ts` "rejects unauthenticated access" | Pass (CI) |
| CSRF token required, untrusted origins refused | `app.e2e-spec.ts` (two tests) | Pass (CI) |
| Login rate limit (5 per minute) | `app.e2e-spec.ts`; SIEM campaign P-API-04 | Pass |
| Same answer for wrong password and unknown e-mail | `auth.e2e-spec.ts` | Pass (CI) |
| Refresh token rotation, reuse revokes the session | `auth.e2e-spec.ts` (two tests) | Pass (CI) |
| Drivers cannot open a web session | `auth.e2e-spec.ts` "sends drivers to the mobile app…" | Pass (CI) |
| Metrics not served on the public port | `app.e2e-spec.ts` | Pass (CI) |
| Client address taken from Caddy's hop, not a spoofed header | `security-events.e2e-spec.ts` | Pass (CI) |
| No sensitive value in security events | `security-events.e2e-spec.ts`; campaign canaries (0 occurrences) | Pass |

## Scanner results (code-scanning API, 2026-12-06)

216 open alerts: Trivy 148 (16 high, 103 medium, 26 low, 3 notes; no critical), ZAP 30, Semgrep 17
(5 errors), CodeQL 15 (14 high), Gitleaks 6. None has been triaged formally; the security gate runs in
audit mode. Details and triage steps: [security scanning](../13-devsecops/security-scanning.md).

Notable findings carried to the [risk register](../10-cybersecurity/risk-register.md):

| Finding | Risk |
| --- | --- |
| Base-image OS packages with high CVEs | R-03 |
| CSP keeps `'unsafe-inline'` (ZAP) | R-10 |
| GCM tag length not pinned (Semgrep) | R-12 |
| Administrator phone number in `localStorage` (CodeQL) | R-13 |
| Prototype-polluting key copy in audit metadata (CodeQL) | R-14 |
| Gitleaks hit in `firmware/test_tls` | Placeholder value, likely false positive |

## SIEM campaign (2026-12-06)

Production: 15 evaluated, 14 pass, 1 fail (a test-plan error, not a product defect), 35 skipped. Lab:
50 of 50 pass. Infrastructure: 8 pass, 2 skipped. On the manager (SOC export of 2026-12-06), all 11 API
events of the campaign raised their expected rule, and nine rules are validated end to end, including
the correlation rules 100180 (brute force) and 100186 (scanner). Two detection gaps were found: six of
the eleven scanner requests match no rule, and unauthenticated invitation enumeration (401) does not
reach the invitation rules, which expect a 404
([SIEM validation report](../15-siem-and-soc/siem-validation-report.md#manager-reception-2026-12-06)).

## Host review (2026-12-06, read-only)

- VPS: UFW default deny with 22 (limited), 80 and 443 open; key-only SSH but root login with a key and
  X11 forwarding allowed (R-21); fail2ban on SSH; AppArmor loaded; no swap and no API memory limit
  (R-22).
- SOC VM: Wazuh 1514 on the tailnet address only, dashboard on loopback, enrollment and API ports not
  listening; SSH on all interfaces (R-24).

## Open items

1. Run the firmware fail-safe sketches and record the results (time to stop, frames lost).
2. Add the Python tests to CI.
3. Triage the 216 alerts and switch the gate to enforcing mode.
4. Extend rule 100173's path list and cover unauthenticated invitation enumeration.
5. Require MFA for administrators (R-16) and protect `main` (R-01).
