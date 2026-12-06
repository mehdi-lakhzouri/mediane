# Security policy

Mediane handles driver health and safety data. We take every report seriously.

## Reporting a vulnerability

**Do not open a public issue.** Report it privately through GitHub: **Security > Report a
vulnerability** on this repository (private vulnerability reporting).

Please include:

- the affected component (backend API, web console, mobile app, cabin unit, firmware, infrastructure)
  and the version or commit;
- steps to reproduce and the impact you observed;
- a proof of concept kept to the minimum needed to show the issue.

We acknowledge reports within 3 business days and keep you informed until a fix ships. Please give us
reasonable time to fix the issue before any public disclosure; we credit reporters unless they prefer
otherwise.

## Scope

In scope: the code in this repository and the container images published from it
(`ghcr.io/<owner>/cabinguard-*`).

Out of scope: denial of service by volume, social engineering, findings that need an already
compromised device or account, and automated scanner output without a demonstrated impact. Known
risks are listed in the [risk register](docs/10-cybersecurity/risk-register.md); reports that add
impact to them are welcome.

Never test against real drivers' data, real emergency contacts or a moving vehicle.

## Supported versions

Only the latest commit on `main` and the latest published images receive security fixes.

## Verifying our images

Published images carry an SPDX SBOM and build provenance, are signed with Sigstore cosign (keyless)
and attested by GitHub:

```bash
cosign verify ghcr.io/<owner>/cabinguard-backend@sha256:<digest> \
  --certificate-identity-regexp '^https://github.com/<owner>/<repository>/' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://ghcr.io/<owner>/cabinguard-backend@sha256:<digest> -R <owner>/<repository>
```

See [supply chain security](docs/13-devsecops/supply-chain-security.md).
