---
title: System architecture
document_id: MED-ARC-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented as described; designed-only elements are marked
deployment_status: production platform; demonstration cabin unit and robot car
validation_scope: repository and production observations; see each linked section
classification: public-sanitized
---

# System architecture

## Context

```mermaid
flowchart LR
  ADMIN([Administrator]) -->|browser| CONSOLE
  DRIVER([Driver]) -->|Android app| APP
  FAMILY([Family members]) -->|Android app, e-mail| APP
  CONTACTS([Emergency contacts]) -.->|SMS| SMS[TextBee]
  subgraph Mediane
    CONSOLE[Web console<br/>Next.js on Vercel]
    APP[Driver app<br/>Flutter]
    API[Backend API<br/>NestJS on the VPS]
    DB[(PostgreSQL<br/>Supabase)]
    CABIN[Cabin unit<br/>Python on a laptop]
    CAR[Robot car<br/>two ESP32]
    OBS[Observability<br/>VPS]
    SOC[SOC<br/>Wazuh VM]
  end
  CONSOLE -->|same-origin /api/v1 rewrite| API
  APP -->|HTTPS, Bearer| API
  CABIN -->|HTTPS, HMAC unit key| API
  CAR -->|HTTPS, HMAC car key| API
  CABIN -->|USB serial| CAR
  API --> DB
  API --> SMS
  API -->|SMTP| MAIL[E-mail provider]
  API --> OBS
  API -.->|logs via Wazuh agent, Tailscale| SOC
```

## Components

| Component | Technology | Runs on | Section |
| --- | --- | --- | --- |
| Reverse proxy | Caddy (automatic TLS) | VPS | [12-infrastructure](../12-infrastructure/README.md) |
| Backend API | NestJS 11, Prisma 7, Node.js 24 (distroless image) | VPS | [03-backend](../03-backend/README.md) |
| Database | PostgreSQL, session pooler, `verify-full` TLS | Supabase | [04-database](../04-database/README.md) |
| Web console | Next.js 16, React 19 | Vercel | [05-frontend](../05-frontend/README.md) |
| Driver app | Flutter, Riverpod, Dio | Android phones | [06-mobile](../06-mobile/README.md) |
| Cabin unit | FastAPI dashboard, model workers, signed gateway, SQLite outbox | Team laptop | [08-ai](../08-ai/README.md) |
| Sensor and gateway ECU, drive ECU | ESP32 Arduino firmware, ESP-NOW | Robot car | [07-iot-and-vehicle](../07-iot-and-vehicle/README.md) |
| Observability | Prometheus, Alertmanager, Loki, Alloy, Grafana, exporters | VPS | [14-observability](../14-observability/README.md) |
| SIEM | Wazuh agent (VPS), manager, indexer, dashboard (SOC VM) | VPS and SOC VM | [15-siem-and-soc](../15-siem-and-soc/README.md) |
| CI/CD | GitHub Actions, GHCR, cosign | GitHub | [13-devsecops](../13-devsecops/README.md) |

## Interfaces

| From → to | Protocol | Authentication | Integrity and replay protection |
| --- | --- | --- | --- |
| Console → API | HTTPS, same-origin rewrite on Vercel | `HttpOnly` session cookies, optional TOTP | CSRF Origin check and signed double-submit token |
| App → API | HTTPS | Bearer access token (15 min), rotating refresh token | TLS; refresh token reuse revokes the session |
| Cabin unit → API | HTTPS | HMAC-SHA256 with the unit secret | Timestamp ±300 s, single-use nonce, body hash, model hash allow-list |
| Car gateway → API | HTTPS, server certificate verified on the board | HMAC with a car key derived one-way from the unit secret, accepted on `/device/car/status` only | Nonces; replies signed with the car key; commands expire after 30 s |
| Cabin unit → car | USB serial | Physical access | Command whitelist (`0`, `1`, `R`) |
| Gateway ECU ↔ drive ECU | ESP-NOW (2.4 GHz) | Shared PMK/LMK encryption | CRC-8, alive counter, magic byte (**not** authentication) |
| App → car | BLE | Static PIN, MITM-protected pairing | Encrypted link; Wi-Fi setup only |
| API → database | PostgreSQL over TLS | Database role | `verify-full` with a pinned CA |
| VPS agent → SOC | Wazuh 1514/tcp over Tailscale | Agent key, tailnet ACL | Encrypted Wazuh protocol inside WireGuard |

Trust boundaries and threats: [threat model](../10-cybersecurity/threat-model.md).

## Backend layering

Each backend module separates `domain` (rules, no framework), `application` (use cases, jobs),
`infrastructure` (Prisma, external adapters) and `presentation` (controllers, DTOs, guards). A global
guard chain applies to every route in this order: rate limit → CSRF → authentication → roles → account
state. Responses use one envelope (`data`, `meta`, `error`) and carry an `X-Request-Id`.

## Data flows

| Flow | Data | Path | Protection |
| --- | --- | --- | --- |
| Detection | Event type, score, model provenance, optional vitals and location | Cabin unit → API → database | HMAC, server-side validation, severity decided by the server |
| Escalation | Driver name and phone, reason, last position | API → TextBee SMS, SMTP e-mail | Minimal content; no diagnosis, score or measurement |
| Driver views | Own events and incidents, car state | API → app | Owner-only queries; access events logged for sensitive data |
| Administration | Operational status, incident register without medical content | API → console | Administrator role, projection excludes medical fields |
| Telemetry | Metrics, application logs, security events | API → Prometheus, Loki; agent → Wazuh | Redaction in log serializers; personal data masked in security events |

Privacy rules: [11-privacy-and-compliance](../11-privacy-and-compliance/README.md).

## Designed but not implemented

| Element from the Phase 1 design | Status |
| --- | --- |
| Three ECUs on CAN at 500 kbit/s with SecOC | Not implemented: two ESP32 boards over ESP-NOW |
| MQTT with mutual TLS from a Jetson or Raspberry Pi edge unit | Not implemented: HTTPS with HMAC from a laptop |
| Live in-car sensors (steering-wheel ECG/PPG, seat accelerometer, camera) | Not implemented: replayed public datasets |
| Push notifications | Declined on 2026-12-03: the app polls |
| Redis-backed rate limiting for several API instances | Not implemented: single instance, in-memory counters |

## Decisions

Retrospective architecture decision records: [18-architecture-decisions](../18-architecture-decisions/README.md).
