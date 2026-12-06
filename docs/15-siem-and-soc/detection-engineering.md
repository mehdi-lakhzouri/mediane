---
title: Detection engineering and correlation
document_id: MED-SIEM-008
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented on the SOC VM
deployment_status: SOC VM
validation_scope: rule XML, synthetic test results and manager alerts from the SOC evidence export of 2026-12-06
classification: public-sanitized
---

# Detection engineering and correlation

## Status of the evidence

| Item | Status |
| --- | --- |
| Event inputs (actions, reasons, fields, samples) | **Repository**: generated from the code in [`deploy/wazuh/`](../../deploy/wazuh/) |
| Custom rule files on the manager | **Observed** (SOC export, 2026-12-06): 9 files, 56 rules, 8 frequency rules in `/var/ossec/etc/rules`, identical to the SOC working copy |
| Synthetic rule tests | **Observed** (SOC export): 74 of 74 cases pass (`reports/security/extended-rules/results.json`) |
| Production detections | **Observed** (SOC export): 10 Mediane rules raised alerts on 2026-12-06, including correlation rules 100180 and 100186; every API event of the campaign was received with its expected rule ([validation report](siem-validation-report.md#manager-reception-2026-12-06)) |

The complete per-rule catalog (ID, level, parent, conditions, correlation, groups, MITRE) is
[custom-rules-catalog.md](custom-rules-catalog.md), generated with
[`docs/tools/generate-wazuh-rule-catalog.mjs`](../tools/generate-wazuh-rule-catalog.mjs) from the rule
files exported from the manager. It is not written by hand. The manager also holds Wazuh's example
`local_rules.xml` (rule 100001, an SSH sample shipped with Wazuh), which is not part of the Mediane set.

## Inputs: what the rules can match

API events are decoded by Wazuh's native JSON decoder; their fields appear as `data.*` in alerts.

| Field | Use in rules |
| --- | --- |
| `schema` | Always `mediane.security/1`. **Every rule must test it**: `samples/negative.jsonl#4` (`mediane.security/0`) and `#5` (a Pino line) must not alert |
| `event.action` | Stable identifier from the [catalog](../../deploy/wazuh/CATALOG.md) (74 values) |
| `event.category`, `event.outcome`, `event.severity`, `event.reason` | Grouping and severity mapping |
| `source.ip` | Real client address (one trusted proxy hop) — grouping key for brute-force rules |
| `actor.type`, `actor.id`, `target.*`, `device.*` | Grouping by account or device |
| `http.method`, `http.route`, `http.status` | Route templates only |
| `data.category`, `data.scope`, `data.count` | Sensitive-data access rules |
| `request_id` | Correlation with Loki (`{service="api"} \| json \| req_id="…"`) and the audit trail |

Caddy lines: `request.client_ip`, `request.method`, `request.uri` (sanitized), `status`, `logger`,
`level`. Both streams carry the agent label `mediane_stream` (`api-security` or `caddy-access`).

Proposed level mapping (Repository, `MATRIX.md`): `info` → 3, `low` → 5, `medium` → 8, `high` → 12,
`critical` → 14. Local rule IDs are in the 100000–120000 range.

## Rule files

```text
0100_mediane_initial_rules.xml        0500_mediane_privacy_rules.xml
0200_mediane_iam_rules.xml            0600_mediane_caddy_rules.xml
0300_mediane_iot_rules.xml            0700_mediane_business_rules.xml
0400_mediane_http_rules.xml           0900_mediane_correlation_rules.xml
                                      0910_mediane_extended_correlation_rules.xml
```

## Correlation rules (deployed XML)

| Rule | Level | Detection | Base rule | Threshold | Grouping field | Repository proposal (`MATRIX.md`) |
| --- | --- | --- | --- | --- | --- | --- |
| 100180 | 10 | Repeated authentication failures | 100110 | 5 in 60 s | `source.ip` | ≥ 5 in 120 s per `source.ip` |
| 100181 | 12 | Repeated IoT replay attempts | 100130 | 3 in 60 s | `device.id` | — (a single replay is already high) |
| 100182 | 10 | Repeated MFA failures | 100112 | 5 in 120 s | `actor.id` | — |
| 100183 | 10 | Repeated IoT authentication failures | 100131 | 10 in 60 s | `source.ip` | ≥ 10 in 60 s per `source.ip` |
| 100184 | 10 | Repeated HTTP access denials | 100150 | 10 in 300 s | `actor.id` | ≥ 10 in 300 s per `actor.id` |
| 100185 | 10 | Repeated failed medical reads (IDOR pattern) | 100160 | 5 in 300 s | `actor.id` | ≥ 5 in 300 s per `actor.id` |
| 100186 | 10 | Repeated scanner paths | 100173 | 4 in 60 s | `request.client_ip` | ≥ 4 in 60 s |
| 100187 | 10 | Repeated missing invitation codes | 100174 | 5 in 300 s | `request.client_ip` | Burst on `/families/invites/:code` |

## Gaps found with the export

| Finding | Evidence | Recommendation |
| --- | --- | --- |
| Rule 100173 matches only `/.env`, `/.git…`, `/wp-login.php` and `/actuator…`. The campaign (P-CAD-04) sent 11 scanner requests; the 5 matching ones raised four 100173 alerts and one 100186 (the fourth match within 60 s becomes the correlation alert). `/phpmyadmin/`, `/xmlrpc.php`, `/server-status`, `/cgi-bin/luci`, `/.aws/credentials` and `/admin/config.php` raised nothing | 100173: 4 alerts and 100186: 1 alert on 2026-12-06, all at 10:44:06–10:44:10 UTC | Extend the path list with those six paths and add samples |
| Rules 100174 and 100187 need a **404** on `/families/invites/:code`. Without a session the API answers **401**, so unauthenticated enumeration (P-CAD-05) raises only the generic 100171 | Rule XML; campaign results | Add a variant on 401 for the invitation route, or correlate 100171 on that route |
| Only rule 100180 carries a MITRE mapping (T1110) | Rule XML | Add `<mitre>` IDs where they apply (see below) |

## Application behaviour that constrains the rules

Measured in the laboratory on 2026-12-06 (Historical, see [siem-validation-report.md](siem-validation-report.md)):

| Fact | Consequence for detection |
| --- | --- |
| Login rate limit 5 per 60 s per IP and route, then 429 for 300 s | A sixth attempt produces `http.rate_limited`, not `security.login_failed`. A brute-force rule on `login_failed` alone sees at most 5 events per minute per IP and route; correlate with `http.rate_limited` on the same IP |
| Per-account lockout after 5 consecutive failures for 15 min, response stays `INVALID_CREDENTIALS` | Reason `account_locked` marks a locked account under attack |
| An MFA challenge accepts 5 codes; the sixth attempt returns 401 **without** an event | Rule 100182 must fire at ≤ 5 events, or it can never fire for a single challenge |
| A plain 401 on a protected route writes no API event | Token-guessing on protected routes is visible only in the Caddy stream |
| Refresh-token reuse is reported only after the 10 s concurrent-refresh grace | Tests must wait more than 10 s |
| Device address lock-out starts after the 21st invalid signature in 5 min (20 allowed), then 15 min | `iot.address_locked_out` follows 20 `iot.auth_failed`; rule 100183 (10/60 s) fires earlier |
| Family invite lookups are limited to 10 per hour per IP and route, blocked 1 h | Rule 100187 (5/300 s) fires before the limiter; later attempts are 429 |
| Web-console requests reach Caddy through Vercel | `source.ip` of web traffic is a Vercel egress address: per-IP rules group many browsers together |

## False-positive considerations

| Domain | Benign cause | Mitigation |
| --- | --- | --- |
| IAM | A driver mistyping a password several times; a shared carrier NAT address | Correlate per `source.ip` **and** look at `actor`; the lockout reason distinguishes a targeted account |
| MFA | Clock drift on the phone | Single failures at level 8, correlation only on repeats |
| IoT | Wrong clock on a unit or car (`stale_timestamp`), a provisioning mistake (`unknown_device`) | Separate `stale_timestamp` from `invalid_signature` and `nonce_replayed`; replay is always high |
| HTTP 403 | Front-end bug calling an admin route | Group by `actor.id`, alert on bursts only |
| Privacy | Administrators reading incidents during an emergency | Admin reads are logged at a low level; only failures or bulk reads (`data.count` ≥ 100) escalate |
| Caddy | Internet background scanning | Scanner correlation is informative; the API has no matching paths (404) |

## Testing method

From the repository procedure (formerly `deploy/wazuh/README.md`):

```bash
# one line at a time: phase 2 decoder, phase 3 rule
/var/ossec/bin/wazuh-logtest
# batch
cat samples/iam.jsonl | /var/ossec/bin/wazuh-logtest -q 2>&1 | grep -E "id:|level:"
```

Acceptance criteria: every positive sample triggers its expected rule; no line of `negative.jsonl`
and neither of the first two lines of `caddy.jsonl` exceeds level 3. Frequency rules are tested by
replaying the same lines several times in one `wazuh-logtest` session.

Repository samples: `iam.jsonl` 13 lines, `iot.jsonl` 10, `http.jsonl` 4, `privacy.jsonl` 9,
`negative.jsonl` 5, `caddy.jsonl` 17 (58 lines). The 74 SOC-side cases are these 58 single-line cases
(same counts per domain) plus a positive and a negative case for each of the eight correlation rules
(16 cases). All 74 pass on the deployed rules (SOC export, 2026-12-06).

## MITRE ATT&CK

Deployed mapping: rule 100180 → T1110 (brute force). No other rule carries a `<mitre>` element.
Candidate techniques for review by the SOC owner: T1110 for MFA failures (100112, 100182), T1550 (use
of stolen session material) for refresh-token reuse (100114), T1595 (active scanning) for scanner
paths (100173, 100186), T1078 (valid accounts) for success after failures.

## Related documentation

[Rule catalog](custom-rules-catalog.md) · [Validation report](siem-validation-report.md) · [Application security events](application-security-events.md) ·
[SOC platform](wazuh-soc-platform.md) · [SIEM detection testing](../16-testing-and-validation/siem-detection-testing.md)
