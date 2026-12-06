---
title: Documentation conventions
document_id: MED-REF-002
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
classification: public-sanitized
---

# Documentation conventions

## Purpose

These rules keep the Mediane documentation accurate, traceable and safe to publish. They apply to
every file under `docs/`, to the root `README.md`, `AGENTS.md` and `SECURITY.md`.

## As-Built rule

A document describes what is implemented, deployed or tested, and says how that was verified.
A proposed or planned capability is written as such ("planned", "designed, not implemented") and is
never listed in an inventory of implemented features. Missing evidence is written down as a gap,
never filled with an assumption.

## Evidence labels

Every important claim carries one of these labels, either inline or in a table column.

| Label | Meaning | Typical source |
| --- | --- | --- |
| **Observed** (date) | Seen on the running system during a read-only inspection | Production VPS or SOC VM, 2026-12-06 |
| **Repository** | True of the version-controlled code or configuration at the stated commit | `backend/`, `deploy/`, `.github/` |
| **CI** (run id) | Produced by a GitHub Actions run | Run logs, job summaries, code scanning |
| **Historical** (date) | Result of a past test, campaign or deployment; not a live value | Campaign reports, deployment report |
| **Reported** | Stated by the project owner, not yet backed by an artifact the documentation could inspect | SOC dashboard figures before the SOC export |
| **Gap** | Not verified; listed in the [documentation audit](../19-project-assurance/engineering-review.md#verification-gaps) | — |

Historical values are never presented as current. A laboratory result is never presented as a
production result, and an application-side event is never presented as a Wazuh detection until the
Wazuh Manager reception has been confirmed.

## Metadata

Substantial documents start with YAML front matter:

```yaml
---
title: Document title
document_id: MED-<DOMAIN>-<NNN>
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented | partial | designed | not-implemented
deployment_status: production | local-only | not-deployed
validation_scope: unit | integration | laboratory | production | none
classification: public-sanitized
---
```

Domain codes: `PRJ` project, `ARC` architecture, `BE` backend, `DB` database, `FE` frontend, `MOB`
mobile, `IOT` IoT and vehicle, `AI` artificial intelligence, `WF` business workflows, `SEC`
cybersecurity, `PRV` privacy and compliance, `INF` infrastructure, `DSO` DevSecOps, `OBS`
observability, `SIEM` SIEM and SOC, `TST` testing, `OPS` operations, `ADR` decisions, `ASR` project
assurance, `DSN` design, `REF` reference.

## Structure of a technical document

Use the subset of these sections that the subject needs: purpose and scope, current
implementation, architecture and responsibilities, technical design, business logic, configuration
reference, security considerations, validation and evidence, known limitations, source code
references, related documentation.

## Writing

- Professional English, present tense, active voice. One fact per sentence where possible.
- Link source code with relative paths, for example
  [`device-signature.ts`](../../backend/src/modules/devices/domain/device-signature.ts).
- Diagrams are Mermaid, kept next to the text that explains them.
- No marketing language. Numbers carry their unit, their date and their environment.

## Generated documents

Files that start with `<!-- GENERATED ... -->` are produced from the code and must not be edited by
hand:

| File | Generator |
| --- | --- |
| [`03-backend/api-reference.md`](../03-backend/api-reference.md) | `node docs/tools/generate-reference.mjs` |
| [`04-database/data-dictionary.md`](../04-database/data-dictionary.md) | same |
| [`04-database/entity-relationship-diagram.md`](../04-database/entity-relationship-diagram.md) | same |
| `deploy/wazuh/CATALOG.md`, `MATRIX.md`, `catalog.json`, `matrix.csv`, `samples/`, `schema/` | `cd backend && npm run siem:artifacts` (checked by `test/siem/siem-artifacts.e2e-spec.ts`) |

`node docs/tools/generate-reference.mjs --check` exits with status 1 when a generated document no
longer matches the code.

## Publication safety

The repository is public. Documentation never contains:

- secrets, keys, tokens, passwords, hashes, certificates or private keys;
- production IP addresses, Tailscale addresses, tailnet names or real node names
  (use `<vps-public-ip>`, `<api-domain>`, `<soc-node>`, `<prod-node>`, `<tailnet-ip>`);
- personal data, medical data, raw production logs or raw alerts;
- unredacted access policies.

Examples use RFC 5737 documentation addresses (`192.0.2.0/24`, `198.51.100.0/24`,
`203.0.113.0/24`) and synthetic identifiers.
