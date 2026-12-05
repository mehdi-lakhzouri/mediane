# Accepted security risks

Each entry is temporary. It states why the risk is accepted, who owns it,
and the date by which it must be removed or reviewed again. Scanner
exceptions (`.trivyignore`) point back to this file.

## RA-2026-01: effect 3.20.0, ReDoS in `Schema.TemplateLiteral`

| Field | Value |
| --- | --- |
| Advisory | [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw) / CVE-2026-121707, high, CVSS 4.0 8.7 |
| Affected | `effect` <= 3.22.0, fixed in 3.22.1 |
| Path | `prisma` 7.10.1 (direct) → `@prisma/config` 7.10.1 → `effect` 3.20.0, pinned exactly |
| Accepted on | 2026-12-05 |
| Owner | @mehdi-lakhzouri |
| Review by | **2027-01-05** |
| Remediated by | **2027-01-31** at the latest. The `.trivyignore` entry has `exp:2027-01-31`: after that date Trivy reports the finding again |

**Why it is not exploitable here.** The vulnerable code compiles regular
expressions from `Schema.TemplateLiteral` definitions. Only the Prisma CLI
loads `effect`, to read our own `prisma.config.ts`, a trusted file. That
happens at build time and in the one-shot `migrate` container. The API
neither loads `@prisma/config` nor imports `effect`: neither
`backend/dist` nor the Prisma Client runtime refers to them. No request
data can reach that code.

**Why it is not fixed now.** `npm audit fix` only offers `prisma` 6.12.0, a
major downgrade. Prisma 7.10.1, the latest release on 2026-12-05, still
pins `effect` 3.20.0.

**Remediation, in order of preference:**

1. Upgrade `prisma` and `@prisma/client` as soon as a release pins
   `effect` >= 3.22.1.
2. If no such release exists by 2027-01-05, add an npm override
   (`"overrides": { "effect": "3.22.1" }`, a minor release of the same
   major). Then check `prisma generate`, `prisma migrate deploy`, the unit
   and e2e tests and the migrate image in CI.

**Exit criteria.** `npm audit --omit=dev` no longer reports
GHSA-7589-6fvf-x4pw. Then remove the entry from `.trivyignore` and mark
this one closed.
