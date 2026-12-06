---
title: "Signed container images with SBOM and provenance"
document_id: MED-ADR-0013
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0013: Signed container images with SBOM and provenance

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-10-17 (`48c95ef`, `3d5ad0c`) | `.github/workflows/containers.yml`, [supply chain](../13-devsecops/supply-chain-security.md) |

## Context

Production pulls images from a registry; the team needs to know that an image was built by CI from a given commit and what it contains.

## Decision

Build distroless images pinned by digest, generate a BuildKit SBOM and provenance (`mode=max`) plus an SPDX SBOM, sign with cosign keyless (GitHub OIDC), attach SLSA and SBOM attestations, and verify the signature in the same workflow. Deploy by `sha-<commit>` tag.

## Consequences

- An image can be traced to its workflow run and commit.
- `deploy.sh` does not verify signatures itself: verification runs in CI and was done by hand before the 2026-12-05 switch ([deployment runbook](../17-operations/deployment-runbook.md)).
