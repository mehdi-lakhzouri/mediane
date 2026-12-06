---
title: "API on a VPS, console on Vercel with a same-origin rewrite"
document_id: MED-ADR-0008
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0008: API on a VPS, console on Vercel with a same-origin rewrite

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-11-17 (`c0d5a07`) | `deploy/`, `frontend/apps/web/next.config.js`, [deployment runbook](../17-operations/deployment-runbook.md) |

## Context

The previous Azure run-command deployment was replaced. The console needs first-party session cookies, which a cross-site API would break.

## Decision

Run Caddy and the API container on one VPS, deployed with `deploy.sh` over SSH from signed images. Host the console on Vercel; the browser calls `/api/v1` on the console origin and Vercel rewrites to `API_PROXY_TARGET` (the VPS). The build refuses an invalid rewrite target.

## Consequences

- Cookies stay first-party and `SameSite=Strict` works.
- The VPS is a single point of failure, without swap ([R-22](../10-cybersecurity/risk-register.md#infrastructure-and-operations)).
- Production deployments come from a separate remote; the team repository is the development source.
