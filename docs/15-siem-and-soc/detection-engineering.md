---
title: Detection engineering and correlation
document_id: MED-SIEM-008
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented on the SOC VM (rule files not yet exported)
deployment_status: SOC VM
validation_scope: synthetic rule tests (reported); production reception partially reported
classification: public-sanitized
---

# Detection engineering and correlation

## Status of the evidence

| Item | Status |
| --- | --- |
| Event inputs (actions, reasons, fields, samples) | **Repository**: generated from the code in [`deploy/wazuh/`](../../deploy/wazuh/) |
| Custom rule files on the manager | **Reported**: 9 files, 56 rules, 8 frequency rules. The XML is in the SOC working directory, which is not readable by the documentation account; pending the SOC export |
| Synthetic rule tests | **Reported**: 74/74 passed. The test files and results are pending the SOC export |
| Production detections | **Reported**: rules 100110 and 100171 confirmed on production events; correlation rules 100180 and 100186 seen in the SOC dashboard after the 2026-12-06 campaign. Not yet backed by an exported alert extract |

The complete per-rule catalog (ID, level, parent, fields, condition, groups, MITRE) is generated with
[`docs/tools/generate-wazuh-rule-catalog.mjs`](../tools/generate-wazuh-rule-catalog.mjs) from the
exported XML. It is not written by hand. Until the export is available, no rule is described here
beyond what the project owner reported.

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

## Reported rule files

```text
0100_mediane_initial_rules.xml        0500_mediane_privacy_rules.xml
0200_mediane_iam_rules.xml            0600_mediane_caddy_rules.xml
0300_mediane_iot_rules.xml            0700_mediane_business_rules.xml
0400_mediane_http_rules.xml           0900_mediane_correlation_rules.xml
                                      0910_mediane_extended_correlation_rules.xml
```

## Correlation rules (reported thresholds, to verify against the XML)

| Rule | Detection | Reported threshold | Repository proposal (`MATRIX.md`) | Grouping field |
| --- | --- | --- | --- | --- |
| 100180 | Repeated IAM authentication failures | 5 events / 60 s | ≥ 5 in 120 s per `source.ip` | to verify |
| 100181 | Repeated IoT replay attempts | 3 events / 60 s | — (single replay is already level 12) | to verify |
| 100182 | Repeated MFA failures | 5 events / 120 s | — | to verify |
| 100183 | Repeated IoT authentication failures | 10 events / 60 s | ≥ 10 in 60 s per `source.ip` | to verify |
| 100184 | Repeated API access denials | 10 events / 300 s | ≥ 10 in 300 s per `actor.id` | to verify |
| 100185 | Repeated medical data access failures | 5 events / 300 s | ≥ 5 in 300 s per `actor.id` (IDOR) | to verify |
| 100186 | Repeated scanner activity | 4 events / 60 s | ≥ 4 in 60 s | to verify |
| 100187 | Invitation enumeration | 5 events / 300 s | burst on `/families/invites/:code` | to verify |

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
`negative.jsonl` 5, `caddy.jsonl` 17 (58 lines). The reported 74 synthetic tests are a SOC-side
suite; its relation to these samples is to be confirmed with the export.

## MITRE ATT&CK

No mapping is documented until the rule XML is exported: a mapping is only recorded when it is present
in the deployed rule (`<mitre><id>`). Candidate techniques for review by the SOC owner: T1110
(brute force) for IAM and MFA failures, T1550 (use of stolen session material) for refresh-token
reuse, T1595 (active scanning) for scanner paths, T1078 (valid accounts) for success-after-failures.

## Related documentation

[Validation report](siem-validation-report.md) · [Application security events](application-security-events.md) ·
[SOC platform](wazuh-soc-platform.md) · [SIEM detection testing](../16-testing-and-validation/siem-detection-testing.md)
