---
title: Embedded units and vehicle link
document_id: MED-IOT-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: prototype (two ESP32 boards implemented; three-ECU CAN design not implemented)
deployment_status: robot car demonstrator
validation_scope: firmware sources and bench sketches; no recorded bench results
classification: public-sanitized
---

# Embedded units and vehicle link

## What exists, what is designed

| Element | Status | Evidence |
| --- | --- | --- |
| Sensor + gateway ECU (ESP32) | **Implemented** | `firmware/sensor_ecu` (`sensor_ecu.ino`, `cloud_link.h`, `net_setup.h`) |
| Drive ECU (ESP32: motors, steering, pull-over) | **Implemented** | `firmware/drive_ecu/drive_ecu.ino` |
| Link between the two ECUs | **Implemented** over ESP-NOW (encrypted, 2.4 GHz) | Both sketches |
| Cabin unit (detection, dashboard) | **Implemented** on a laptop | [../08-ai/](../08-ai/README.md) |
| Third ESP32 board | **Hardware observed by the team; no firmware in the repository** | To verify |
| Three ECUs on a CAN bus at 500 kbit/s, SecOC | **Designed** in the challenge presentation; **not implemented** | No CAN code in the repository |
| MQTT with mutual TLS, Jetson or Raspberry Pi edge unit | **Designed** in the Phase 1 paper; **not implemented** | The implemented link is HTTPS with HMAC signatures, and the edge unit is a laptop |

Recommendation: version the third board's firmware in `firmware/` before the 12 December 2026
deadline, or describe it as hardware not yet integrated.

## Architecture as implemented

```mermaid
flowchart LR
  subgraph Laptop["Cabin unit (laptop)"]
    AI[AI dashboard + gateway]
  end
  subgraph Car["Robot car"]
    GW[Sensor + gateway ECU<br/>3 ultrasonic sensors, BLE, Wi-Fi]
    DE[Drive ECU<br/>motors, servo, LEDs]
  end
  API[(Backend API)]
  APP[Mobile app]
  AI -- "USB serial: 0 / 1 / R" --> GW
  AI -- "HTTPS, HMAC unit key" --> API
  GW -- "HTTPS, HMAC car key; signed replies" --> API
  GW -- "ESP-NOW every 50 ms: distances + command" --> DE
  DE -- "ESP-NOW every 100 ms: state, event" --> GW
  APP -- "BLE (PIN): Wi-Fi setup" --> GW
  APP -- "HTTPS" --> API
```

Two command paths reach the car:

1. **Cable**: the dashboard sends `0` (normal, repeated as a keep-alive), `1` (emergency) or `R`
   (reset) over USB serial to the gateway ECU.
2. **Backend (Wi-Fi, on batteries)**: the dashboard queues `EMERGENCY` or `RESET` in the backend; the
   gateway ECU reports the car state about once a second and receives the next command in the signed
   reply ([car link security](../03-backend/authentication-and-authorization.md#device-authentication)).

The drive ECU is never connected to the laptop or the Internet: the gateway is the only way in, and it
can only pass the three commands.

## Frames between the ECUs

| Frame | Direction | Content | Period |
| --- | --- | --- | --- |
| `SensorFrame` | Gateway → drive | magic, counter, three distances, sensor faults, command (`0`, `1`, `R` or none), CRC-8 | 50 ms |
| `DriveStatus` | Drive → gateway | magic, counter, state, speed, steering, sensor-link flag, faults, event code and sequence, CRC-8 | 100 ms |

Integrity checks on reception: magic byte, CRC-8, and a counter that must move forward by 1 to 50
(frozen or repeated frames are rejected, with a resynchronisation after a link loss). Commands other
than `0`, `1` and `R` are ignored.

These checks detect corruption, loss and replays of stale frames by a faulty board. **They are not
authentication**: anyone who knows the ESP-NOW keys can build valid frames, and the keys are in the
public sources ([R-30, R-32](../10-cybersecurity/risk-register.md)).

## Fail-safe behaviour (drive ECU)

| Condition | Reaction |
| --- | --- |
| Emergency command `1` | Pull-over: hazards, check the roadside, move to the curb, straighten, stop, `PARKED` (also from `IDLE` when `EMERGENCY_FROM_IDLE`) |
| No `0` or `1` for 1,000 ms while driving (keep-alive lost) | Warning, then pull-over |
| No valid sensor frame for 300 ms, or a sensor fault | Stop in lane |
| Obstacle ahead | Brake hard; drive again when it clears |
| Roadside blocked for 10 s during the pull-over | Stop in lane |
| Reset `R` while not parked | Refused (event reported) |
| Start without sensors ready | Refused |
| Backend command older than 30 s | Never delivered |

Each event is sent back to the gateway, shown on the dashboard and, over Wi-Fi, recorded in the car
timeline that the driver sees in the app.

## Gateway ECU network functions

| Function | Implementation |
| --- | --- |
| Provisioning | Over USB with `python -m gateway.provision_car`: API URL, serial, car key, root certificates, kept in flash |
| Wi-Fi setup | BLE from the mobile app; every characteristic requires an encrypted, MITM-protected link paired with a static PIN printed on the robot |
| TLS | HTTPS only; server certificate and host name verified against the stored roots; `firmware/test_tls` checks wrong host names, unknown authorities and expired certificates on the board |
| Clock | NTP (three servers), fallback to the `Date` header of the API health check over verified HTTPS |
| Backoff | 3 s doubling to 60 s with ±20 % jitter; honours `Retry-After` |
| Duplicate protection | The last forwarded command ID is kept in flash across reboots |

## Bench test sketches

`test_espnow_comm`, `test_espnow_motor`, `test_front_follow`, `test_pullover`, `test_right_side`,
`test_tls`, `test_ultrasonic`. They are run by hand; their results are not recorded in the repository.

## Hardware security gaps

No secure boot, no flash encryption, ESP-NOW keys in source control, static BLE PIN per robot. See the
[risk register](../10-cybersecurity/risk-register.md#embedded-and-vehicle).
