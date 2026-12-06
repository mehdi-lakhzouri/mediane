---
title: "Robot car linked through the gateway ECU with a derived key"
document_id: MED-ADR-0009
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: prototype
validation_scope: retrospective record written from the repository and its history
classification: public-sanitized
---

# ADR-0009: Robot car linked through the gateway ECU with a derived key

| Status | Decided | Evidence |
| --- | --- | --- |
| Accepted | 2026-12-03 (`99db068`) | `backend/src/modules/vehicle`, `firmware/sensor_ecu`, [embedded units](../07-iot-and-vehicle/README.md) |

## Context

The car must accept an emergency pull-over from the cabin unit without a cable, while a compromised car must not be able to impersonate the cabin unit or report detections.

## Decision

The gateway ECU uses a car key derived one-way from the unit secret (HMAC of a fixed label), accepted only on `/device/car/status`. Commands are returned in replies signed with the car key, expire after 30 s and are de-duplicated in flash. The drive ECU is reachable only through the gateway over ESP-NOW and accepts three commands.

## Consequences

- A car key leak does not expose the unit secret.
- ESP-NOW frames are encrypted with keys stored in public sources, and their CRC and counter checks are not authentication ([R-30](../10-cybersecurity/risk-register.md#embedded-and-vehicle)).
- The CAN and SecOC design of Phase 1 remains unimplemented.
