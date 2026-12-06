---
title: "PostgreSQL on Supabase through the session pooler with verify-full TLS"
document_id: MED-ADR-0002
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0002: PostgreSQL on Supabase through the session pooler with verify-full TLS

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-12-01 (`be30b29`, `f9b23ac`) | `backend/prisma.config.ts`, `deploy/supabase-ca.crt`, [database](../04-database/README.md) |

## Context

Production first ran a bundled PostgreSQL container on the single VPS (3.8 GiB of RAM, no swap), beside the API and, from the same change, the observability stack. A managed database moves storage, backups and upgrades off that host. The Supabase direct host is IPv6-only and the VPS has no IPv6.

## Decision

Use Supabase managed PostgreSQL through the **session** pooler (port 5432), with TLS `verify-full` against the pinned Supabase CA. The transaction pooler is not used because the API holds row locks across statements. A read-only `mediane_monitor` role serves postgres-exporter. The local `postgres` container stays as the development database and a rollback option.

## Consequences

- Backups and point-in-time recovery depend on the Supabase plan ([backup and recovery](../17-operations/backup-and-recovery.md)).
- Database traffic leaves the VPS; certificate pinning protects it against interception.
- Supabase is a processor of personal and health data ([privacy](../11-privacy-and-compliance/README.md)).
