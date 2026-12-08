---
title: Code to documentation map
document_id: MED-REF-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: reference
deployment_status: not applicable
validation_scope: repository layout on 741523d
classification: public-sanitized
---

# Code to documentation map

When you change a path on the left, update the document on the right in the same pull request.
Documents marked *generated* are rebuilt by a tool and checked in CI.

| Path | Document |
| --- | --- |
| `backend/src/modules/*/presentation/*.controller.ts`, guards, decorators | [API reference](../03-backend/api-reference.md) (*generated*: `node docs/tools/generate-reference.mjs`) |
| `backend/prisma/schema.prisma`, `backend/prisma/migrations/` | [Data dictionary](../04-database/data-dictionary.md), [ER diagram](../04-database/entity-relationship-diagram.md) (*generated*), [database](../04-database/README.md) |
| `backend/src/modules/auth`, `sessions`, `mfa`, `security`, `users` | [Authentication and authorization](../03-backend/authentication-and-authorization.md) |
| `backend/src/common/`, `backend/src/main.ts` | [Validation and error handling](../03-backend/validation-and-error-handling.md) |
| `backend/src/config/` | [Configuration](../03-backend/configuration.md) |
| `backend/src/modules/safety` | [Business workflows](../09-business-workflows/README.md), [AI gateway rules](../08-ai/README.md#gateway-signed-detections) |
| `backend/src/modules/vehicle`, `firmware/` | [Embedded units and vehicle link](../07-iot-and-vehicle/README.md) |
| `backend/src/infrastructure/security-events` | [Application security events](../15-siem-and-soc/application-security-events.md), [sensitive data access audit](../11-privacy-and-compliance/sensitive-data-access-audit.md) |
| `frontend/apps/web` | [Web console](../05-frontend/README.md) |
| `driver_health_app` | [Driver app](../06-mobile/README.md), [mobile release](../17-operations/mobile-release.md), [design](../20-design-and-branding/README.md) |
| `AI module/dashboard_ai_models` | [AI module](../08-ai/README.md), [model validation](../08-ai/model-validation.md), [model export](../08-ai/model-export-from-notebooks.md) |
| `backend/src/modules/notifications/` (push), `driver_health_app/lib/features/notifications/push/`, `deploy/compose.push.yaml` | [Firebase integration](../FIREBASE_INTEGRATION.md) |
| `deploy/compose.prod.yaml`, `deploy/Caddyfile`, `deploy/deploy.sh` | [Deployment runbook](../17-operations/deployment-runbook.md), [infrastructure](../12-infrastructure/README.md) |
| `deploy/compose.observability.yaml`, `observability/` | [Observability](../14-observability/README.md), [metrics and alerts](../14-observability/metrics-and-alerts.md), [Loki and Alloy](../14-observability/loki-and-alloy.md) |
| `deploy/compose.siem.yaml`, `deploy/siem/`, `deploy/wazuh/` | [SIEM and SOC](../15-siem-and-soc/README.md), [SIEM deployment](../17-operations/siem-deployment-and-rollback.md); rules and tests *generated* (`npm run siem:artifacts` in `backend/`), catalogue from the SOC export (`docs/tools/generate-wazuh-rule-catalog.mjs`) |
| `.github/workflows/` | [DevSecOps](../13-devsecops/README.md), [security scanning](../13-devsecops/security-scanning.md), [supply chain](../13-devsecops/supply-chain-security.md) |
| `.trivyignore` | [Risk acceptances](../10-cybersecurity/risk-acceptances.md) |
| `docker/` | [Backend: run locally](../03-backend/README.md#run-locally) |
| `design/mobile-app`, `driver_health_app/lib/core/theme` | [Design and branding](../20-design-and-branding/README.md) |
| Any new risk, control or decision | [Risk register](../10-cybersecurity/risk-register.md), [controls matrix](../10-cybersecurity/security-controls-matrix.md), [ADRs](../18-architecture-decisions/README.md) |
