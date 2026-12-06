---
title: Supply-chain security
document_id: MED-DSO-003
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: GHCR images used in production
validation_scope: workflow configuration; signature and attestation verified at the 2026-12-05 deployment
classification: public-sanitized
---

# Supply-chain security

## Pinning

| What | How |
| --- | --- |
| GitHub Actions | Every third-party action pinned to a full commit SHA, version in a comment |
| Base images | `node:24-trixie-slim` (build) and `gcr.io/distroless/nodejs24-debian13:nonroot` (runtime), both pinned by digest in the Dockerfiles |
| Infrastructure images | Pinned as `image:tag@sha256:…` in the Compose files and in CI |
| Dependencies | Lock files (`package-lock.json`, `pnpm-lock.yaml`, `pubspec.lock`), `npm ci` / `pnpm install --frozen-lockfile` |
| Production deployment | `BACKEND_IMAGE` and `MIGRATE_IMAGE` set to `:sha-<commit>@sha256:<digest>`, never a moving tag |

## Build outputs

The `containers.yml` workflow builds `cabinguard-backend`, `cabinguard-migrate` (target `migrate` of
the backend Dockerfile, runs `prisma migrate deploy`) and `cabinguard-web`. Outside pull requests it
publishes them to GHCR with:

| Artifact | Tool |
| --- | --- |
| BuildKit SBOM and provenance (`mode=max`) | `docker/build-push-action` |
| SPDX SBOM | Anchore `sbom-action` (also kept as a workflow artifact) |
| Keyless signature | Cosign (Sigstore), identity = the repository's workflow |
| SLSA build provenance attestation | `actions/attest`, pushed to the registry |
| SBOM attestation | `actions/attest`, pushed to the registry |
| Self-check | The workflow verifies the signature and attestations it just produced |

Signatures and attestations write the repository identity to public transparency logs; they switch on
only when the repository is public (it is).

## Verification before deployment

```bash
cosign verify ghcr.io/<owner>/cabinguard-backend@sha256:<digest> \
  --certificate-identity-regexp '^https://github.com/<owner>/<repository>/' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://ghcr.io/<owner>/cabinguard-backend@sha256:<digest> -R <owner>/<repository>
```

Cosign 3 or later is required: the signature is stored as an OCI referrer and cosign 2 reports "no
signatures found". Both checks passed for the release deployed on 2026-12-05 (Historical).

## Limits

- Verification is a manual step of the runbook; the VPS does not enforce signature policies at pull
  time.
- No branch protection on the deployment repository ([R-01](../10-cybersecurity/risk-register.md)): the
  signature proves which workflow built an image, not that the commit was reviewed.
- The Python AI runtime and the firmware have no signed release artifacts.
