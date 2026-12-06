---
title: Caddy security access log
document_id: MED-SIEM-004
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: laboratory, production (masking verified 2026-12-06)
classification: public-sanitized
---

# Caddy security access log

## Purpose

Caddy is the only Internet-facing process of the API. Its access log shows every request, including
those that never reach a controller (unknown paths, 401 from a missing token, scanners). A second,
sanitized Caddy logger writes that view to a file collected by Wazuh.

## Configuration (Repository)

[`deploy/Caddyfile`](../../deploy/Caddyfile) defines a `(sanitized-uri)` snippet applied to **both**
outputs:

```caddyfile
(sanitized-uri) {
	request>uri multi_regexp {
		regexp "\?.*$" ""                                                  # query string removed
		regexp "^(/api/v1/families/invites/)[^/]+" "${1}:code"            # family invite code
		regexp "^(/api/v1/files/)[^/]+/[^/]+" "${1}:folder/:name"         # stored file names
	}
}
```

- **stdout logger** (to Loki): JSON, headers kept except `X-Device-Signature` and `X-Device-Nonce`,
  which are deleted; `Authorization` and `Cookie` are redacted by Caddy's defaults.
- **`siem` logger** ([`deploy/caddy/siem-access-log.caddy`](../../deploy/caddy/siem-access-log.caddy),
  mounted only by `compose.siem.yaml`): file `/var/log/mediane/caddy/access.jsonl`, mode 0640,
  `roll_size 20MiB`, `roll_keep 10`, `roll_keep_for 336h`; deletes `request>headers`,
  `resp_headers`, `request>tls` and `user_id`, and applies `sanitized-uri`.

Other Caddy controls on the API site: `header -Server`, `encode zstd gzip`, request body limit 10 MB
(64 KB on `/api/v1/device/*`), `/metrics` answered with 404, `reverse_proxy api:4000`. Caddy's own
metrics are served on the internal `:2020` listener for Prometheus only.

## Fields available to rules

`request.client_ip`, `request.method`, `request.uri` (sanitized), `request.proto`, `status`,
`duration`, `size`, `logger` (`http.log.access.siem`), `level` (`error` for a 5xx), `ts`. The generated
samples [`deploy/wazuh/samples/caddy.jsonl`](../../deploy/wazuh/samples/caddy.jsonl) reproduce the
exact key order and types of Caddy 2.11.7 output.

## Verification

| Check | Result |
| --- | --- |
| Laboratory, production image, 6 requests | 6 lines in the file and 6 on stdout; file without headers or query; `:code` and `:folder/:name` masked (Historical, before deployment) |
| Laboratory, `roll_size 1MiB`, 9,000 requests with `?email=…` and `Authorization: Bearer …` | 9,000 lines, 0 truncated, 0 leaks (Historical) |
| Production after deployment | No query string, Bearer, Cookie or e-mail in the file; `?probe=1` removed (Historical, 2026-12-05) |
| Production campaign canary (fake e-mail and token in the query, fake Bearer, Cookie and password) | 0 canary occurrences in both production logs; 0 lines with `?`; 8 invitation lines masked as `:code`; 10/10 scanner paths logged (Historical, 2026-12-06) |
| File permissions | `access.jsonl` `0640 root:root`, directory `0750 root:root` (Observed 2026-12-06) |

## Known limitations and caveats

- On a site **without a host name** (for example `:8080`) Caddy keeps only one default logger and the
  stdout output disappears. Production uses `{$API_DOMAIN}`; never put the SIEM snippet on a site
  without a host name.
- `request.client_ip` is the real client only if Docker's proxy preserves it (see
  [application-security-events.md](application-security-events.md#source-ip-behind-caddy)). For the
  web console the client is the Vercel rewrite, not the browser.
- Caddy rolls the file by size and compresses old files itself; the Wazuh agent reads only the live
  file.
