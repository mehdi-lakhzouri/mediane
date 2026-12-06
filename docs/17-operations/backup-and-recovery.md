---
title: Backup and recovery
document_id: MED-OPS-005
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: partial
deployment_status: production
validation_scope: repository searched for backup tooling (none); VPS volumes observed 2026-12-06; no restore test on record
classification: public-sanitized
---

# Backup and recovery

The repository contains **no backup or restore automation**. This page records what exists, who holds
it, and what is missing.

| Asset | Where it lives | Backup in place | Status |
| --- | --- | --- | --- |
| Application database | Supabase (managed PostgreSQL) | The provider's backups, according to the project's plan | **Gap**: plan, retention and point-in-time recovery not documented; no restore test on record |
| Previous database (before the Supabase move) | `postgres-data` Docker volume on the VPS | Kept as a rollback copy (observed) | Not refreshed; stale by design |
| Uploaded files (avatars) | `uploads` Docker volume on the VPS (`STORAGE_DRIVER=local`) | None in the repository | **Gap** |
| Server configuration and secrets | `deploy/.env` and `deploy/secrets/` on the VPS | Manual copy of `.env` before each deployment | **Gap**: no off-host copy documented |
| Application code and images | Git repositories; signed images in GHCR | By design | In place |
| Android release key | Release owner's machine, outside the repository | Owner-managed copy | Losing it breaks in-place app updates |
| Security and access logs | `/var/log/mediane` on the VPS, 14 days; Wazuh manager | Forwarded to the SOC | Retention on the indexer not documented |
| SOC configuration (rules, dashboards) | SOC VM working directory and Docker volumes | A sanitized copy of rules, tests and configuration exists in the evidence export of 2026-12-06 (no certificates, no indexer data) | **Gap**: no backup of the SOC VM or of the indexer |
| Observability data | Prometheus (15 days), Loki (7 days) volumes | None | Accepted: operational data only |

## Recovery objectives

No recovery time objective (RTO) or recovery point objective (RPO) has been defined. For a project of
this size, a reasonable starting point to agree on is an RPO of 24 hours for the database and uploads
and an RTO of one working day for a full VPS rebuild from the [runbook](deployment-runbook.md).

## Rebuilding the VPS (outline)

1. New Ubuntu host with Docker, UFW (22 limited, 80, 443), fail2ban.
2. Clone the deployment repository into `/opt/mediane`, restore `deploy/.env` from the off-host copy.
3. Restore the `uploads` volume, owned by uid/gid 65532.
4. `deploy/siem/prepare-host.sh` if the SIEM log is enabled; re-enrol the Wazuh agent.
5. `deploy/deploy.sh` with the last verified image digests; point DNS (`<api-domain>`) at the new host.
6. Join the tailnet again so the SOC can receive events.

## Recommended actions

1. Document the Supabase backup plan and run one restore into a scratch database.
2. Add a scheduled, encrypted, off-host copy of the `uploads` volume and of `deploy/.env`.
3. Export the SOC rules and dashboards into version control (sanitized).
4. Record each restore test in the [evidence register](../evidence/README.md).
