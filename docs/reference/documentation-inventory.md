---
title: Documentation inventory and migration matrix
document_id: MED-REF-003
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: reference
deployment_status: not applicable
validation_scope: git ls-files on the working tree of 2026-12-06 compared with 741523d
classification: public-sanitized
---

# Documentation inventory and migration matrix

## Migration of the former Markdown files

The documentation rebuild deleted 25 Markdown files spread across the repository. Their content was
checked against the code, corrected where it had drifted, and moved into `docs/`. The former text stays
available in the Git history (`git show 741523d:<path>`).

| Former file | Outcome | New location |
| --- | --- | --- |
| `SECURITY.md` | Rewritten | [`SECURITY.md`](../../SECURITY.md) (root) |
| `backend/README.md` | Migrated | [03-backend](../03-backend/README.md), [configuration](../03-backend/configuration.md) |
| `frontend/README.md` | Migrated | [05-frontend](../05-frontend/README.md) |
| `frontend/apps/web/README.md` | Migrated | [05-frontend](../05-frontend/README.md) |
| `frontend/apps/web/AGENTS.md`, `frontend/apps/web/CLAUDE.md` | Removed; tool-managed blocks that `next dev` may write again | Root [`AGENTS.md`](../../AGENTS.md) |
| `frontend/packages/eslint-config/README.md` | Removed (template text) | — |
| `driver_health_app/README.md` | Migrated | [06-mobile](../06-mobile/README.md), [mobile release](../17-operations/mobile-release.md) |
| `driver_health_app/docs/IMPLEMENTATION_PLAN.md` | Superseded by the implemented app | [06-mobile](../06-mobile/README.md) |
| `driver_health_app/ios/Runner/Assets.xcassets/LaunchImage.imageset/README.md` | Removed (Flutter template text) | — |
| `firmware/README.md` | Migrated | [07-iot-and-vehicle](../07-iot-and-vehicle/README.md) |
| `AI module/dashboard_ai_models/README.md` | Migrated | [08-ai](../08-ai/README.md) |
| `AI module/dashboard_ai_models/old/EXPORT_FROM_NOTEBOOKS.md` | Migrated and updated to the current file names | [model export](../08-ai/model-export-from-notebooks.md) |
| `docs/AI_INTEGRATION_PLAN.md` | Superseded: the plan was implemented in part | [08-ai](../08-ai/README.md), [ADR-0005](../18-architecture-decisions/ADR-0005-server-decided-severity-and-non-actionable-replay.md) |
| `docs/AI_INTEGRATION_REVIEW.md` | Migrated | [08-ai](../08-ai/README.md), [model validation](../08-ai/model-validation.md) |
| `docs/CAR_LINK.md` | Migrated | [07-iot-and-vehicle](../07-iot-and-vehicle/README.md), [device authentication](../03-backend/authentication-and-authorization.md#device-authentication), [ADR-0009](../18-architecture-decisions/ADR-0009-car-link-through-the-gateway-ecu.md) |
| `docs/ADMIN_INCIDENTS.md` | Migrated | [business workflows](../09-business-workflows/README.md#5-administrator-incident-register) |
| `docs/EMERGENCY_SMS.md` | Migrated (translated from French) | [business workflows](../09-business-workflows/README.md#emergency-sms-content) |
| `docs/DEPLOYMENT_VERCEL_VPS.md` | Migrated | [deployment runbook](../17-operations/deployment-runbook.md), [infrastructure](../12-infrastructure/README.md) |
| `docs/OBSERVABILITY.md` | Migrated | [14-observability](../14-observability/README.md), [metrics and alerts](../14-observability/metrics-and-alerts.md), [Loki and Alloy](../14-observability/loki-and-alloy.md) |
| `docs/RISK_ACCEPTANCES.md` | Migrated | [risk acceptances](../10-cybersecurity/risk-acceptances.md) |
| `docs/SECURITY_EVENTS.md` | Migrated | [application security events](../15-siem-and-soc/application-security-events.md) |
| `docs/SIEM_DEPLOYMENT.md` | Migrated | [SIEM deployment and rollback](../17-operations/siem-deployment-and-rollback.md) |
| `deploy/wazuh/README.md` | Migrated | [detection engineering](../15-siem-and-soc/detection-engineering.md), [SIEM detection testing](../16-testing-and-validation/siem-detection-testing.md) |
| `design/mobile-app/README.md` | Migrated, with the differences from the implementation | [20-design-and-branding](../20-design-and-branding/README.md) |

Markdown kept outside `docs/`: the root `README.md`, `AGENTS.md` and `SECURITY.md`,
`frontend/AGENTS.md` (managed by Turborepo), and the generated `deploy/wazuh/CATALOG.md` and
`deploy/wazuh/MATRIX.md` (`npm run siem:artifacts`).

## Non-Markdown files updated

Comments, messages and annotations that linked to deleted files now link to their new location. None
changes behaviour.

| File | Change |
| --- | --- |
| `.trivyignore` | Comment → `docs/10-cybersecurity/risk-acceptances.md` |
| `AI module/dashboard_ai_models/old/app.py`, `old/train_demo_models.py` | Message string and docstring → `docs/08-ai/model-export-from-notebooks.md` |
| `backend/.env.example`, `deploy/compose.observability.yaml` | Comments → `docs/14-observability/README.md` |
| `observability/alloy/local.alloy` | Comment → `docs/14-observability/loki-and-alloy.md` |
| `deploy/production.env.example` | Comments → observability and SIEM deployment documents |
| `deploy/deploy.sh` | Printed hint → `docs/17-operations/siem-deployment-and-rollback.md` |
| `observability/prometheus/rules/siem.yml` | Alert annotation link → the same SIEM document |
| `docs/tools/generate-reference.mjs` | Fix: multi-line decorator arguments with a trailing comma produced empty items in the generated tables |

## Current structure

| Folder | Content |
| --- | --- |
| [01-project](../01-project/README.md) | Overview, scope, honest status |
| [02-architecture](../02-architecture/README.md) | Context, components, interfaces, data flows |
| [03-backend](../03-backend/README.md) | API, authentication, validation, configuration, generated API reference |
| [04-database](../04-database/README.md) | Platform, invariants, migrations, generated data dictionary and ER diagram |
| [05-frontend](../05-frontend/README.md) | Web console |
| [06-mobile](../06-mobile/README.md) | Driver app |
| [07-iot-and-vehicle](../07-iot-and-vehicle/README.md) | ESP32 units and car link |
| [08-ai](../08-ai/README.md) | Models, cabin unit, validation |
| [09-business-workflows](../09-business-workflows/README.md) | Onboarding, incidents, families, car pull-over |
| [10-cybersecurity](../10-cybersecurity/README.md) | Threat model, risks, controls, acceptances |
| [11-privacy-and-compliance](../11-privacy-and-compliance/README.md) | Processing, classification, access audit, standards |
| [12-infrastructure](../12-infrastructure/README.md) | VPS, Tailscale, storage |
| [13-devsecops](../13-devsecops/README.md) | Pipelines, scanning, supply chain |
| [14-observability](../14-observability/README.md) | Metrics, alerts, logs |
| [15-siem-and-soc](../15-siem-and-soc/README.md) | Security events, Wazuh, detection rules, validation |
| [16-testing-and-validation](../16-testing-and-validation/README.md) | Test inventory and gaps |
| [17-operations](../17-operations/README.md) | Runbooks, release, change management, backup |
| [18-architecture-decisions](../18-architecture-decisions/README.md) | Retrospective ADRs |
| [19-project-assurance](../19-project-assurance/README.md) | Challenge matrix, security and privacy reports, engineering review |
| [20-design-and-branding](../20-design-and-branding/README.md) | Brand, mockups, visual system |
| [evidence](../evidence/README.md) | Sanitized evidence register |
| [reference](documentation-conventions.md) | Conventions, glossary, references, code map, this inventory |
| [tools](../tools/) | Generators for the reference documents and the rule catalogue |
