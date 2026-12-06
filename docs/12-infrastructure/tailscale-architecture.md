---
title: Tailscale link between production and the SOC
document_id: MED-INF-002
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production and SOC VM
validation_scope: tailscale status and listening sockets observed on both nodes 2026-12-06; tailnet policy not exported
classification: public-sanitized
---

# Tailscale link between production and the SOC

## Purpose

The Wazuh manager runs on a VM behind NAT on a team workstation. Tailscale gives the production VPS a
private, encrypted path to it without opening any port to the Internet on either side
([ADR-0011](../18-architecture-decisions/ADR-0011-separate-soc-vm-over-tailscale.md)).

## Observed state (2026-12-06)

| Item | Production VPS (`<prod-node>`) | SOC VM (`<soc-node>`) |
| --- | --- | --- |
| Tailscale version | 1.106.3 | 1.106.3 |
| Peer link | `active; direct` (no relay) | `active; direct` |
| Exit node | None used, none offered | None used, none offered |
| Tags | None | None |
| Wazuh role | Agent, connects to `<soc-tailnet-ip>:1514/tcp` | Manager listens on 1514 **on its tailnet address only** |

Wazuh traffic is therefore encrypted twice: by WireGuard (Tailscale) and by the Wazuh agent protocol
(AES with the agent key).

## What is exposed on each side

| Node | Reachable from the tailnet | Reachable from the Internet |
| --- | --- | --- |
| VPS | Whatever listens on all interfaces: SSH 22, Caddy 80/443 (also public) | 22 (rate-limited), 80, 443 |
| SOC VM | Wazuh 1514; SSH 22 (listens on all interfaces) | Nothing (NAT) |

The enrollment port 1515, the manager API 55000 and the indexer 9200 are not listening on the SOC
host. The dashboard listens on `127.0.0.1:443` only.

## Not documented yet

| Item | Why it matters | Evidence needed |
| --- | --- | --- |
| Tailnet access policy (ACL / grants) | Without a policy restricting `<prod-node>` to `<soc-node>:1514`, any tailnet device can reach SSH on both nodes | The SOC working copy grants only `<prod-node>` → `<soc-node>` `tcp:1514` (SOC export of 2026-12-06); the policy applied in the admin console is still to be exported |
| Key expiry setting of both nodes | An expired node key silently cuts the SIEM feed | Admin console screenshot or `tailscale status --json` field `KeyExpiry` |
| Members of the tailnet | Personal devices on the same tailnet widen the trust boundary | Device list (names redacted) |

## Failure behaviour

If the link or the SOC VM is down, the agent keeps up to 5,000 events in its buffer and retries every
60 s; the log files remain on the VPS for 14 days. See
[SIEM troubleshooting](../15-siem-and-soc/siem-troubleshooting.md#4-the-agent-is-not-connected-to-the-manager).

## Recommendations

1. Tag both nodes (`tag:prod`, `tag:soc`) and restrict the policy to `tag:prod → tag:soc:1514`, plus
   administrator access to SSH.
2. Disable key expiry only for the two tagged server nodes, or monitor it.
3. Keep the dashboard on loopback; use an SSH tunnel for remote analyst access.
