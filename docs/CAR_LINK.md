# Robot car through the backend

The robot runs on batteries with no cable. Its gateway ECU reports the car state to the backend over WiFi and collects the dashboard's commands from it. The mobile app reads the same state from the backend, so the driver and their family see an emergency pull-over wherever they are.

```
AI dashboard ──(alarm, 5 s cancel window)──▶ backend: EMERGENCY command (expires in 30 s)
                                                 ▲   │
                         POST /device/car/status │   │ answer: next command
                         (~1/s, signed)          │   ▼
                                     Gateway ECU (ESP32) ──ESP-NOW──▶ Drive ECU: pull over
                                                 │
Mobile app ◀── GET /mobile/car (every 2 s) ──────┘  + push "Your car is pulling over"
```

- After power on the robot waits stopped (`IDLE`). An emergency makes it run the full pull-over: hazards, check the roadside, move to the curb, straighten, stop, `PARKED`. `EMERGENCY_FROM_IDLE` in `drive_ecu.ino` turns this off.
- Over the network there is no keep-alive and no driving command: only `EMERGENCY` and `RESET` (accepted by the car only once parked).
- The car and the AI are one cabin unit for the backend: same serial, same paired driver, but not the same key (see [Security](#security)).
- Requests are signed like the AI gateway's (`devices/domain/device-signature.ts`). The ESP32 verifies the server's certificate, because the server's answers can stop the car.

## Setup

1. **Backend**: run the migration `20261202000000_vehicle_link`. Register the cabin unit and pair it with the driver (admin console), as for the AI gateway.
2. **Dashboard**: `python -m gateway.configure --api <url> --serial <serial>` (once, stores the unit's secret in `.gateway/dashboard.json`).
3. **Firmware**: flash `firmware/sensor_ecu` (gateway, partition scheme "Huge APP") and `firmware/drive_ecu`.
4. **Backend connection on the car**, once, with the gateway on USB and the car stopped:
   ```
   cd "AI module/dashboard_ai_models"
   python -m gateway.provision_car            # or --port COM5
   ```
   It sends the API URL, the serial, the **car key** (derived from the unit's secret, see below) and the Let's Encrypt root certificates. The ESP32 keeps them in flash across power off. `--erase` removes them; `--ca-file` sets another root CA.
5. **WiFi**: in the app, *Profile → My car → Pair* (PIN on the robot), then set the WiFi network. A phone hotspot works.
6. Unplug the USB cable and switch the robot on with its battery. In the dashboard choose **Through the backend (WiFi)** in the Vehicle panel and play a scenario.

## Endpoints

| Route | Caller | Purpose |
|---|---|---|
| `POST /device/car/status` | gateway ECU (signed) | state, distances, notice, `ack`; answer carries the next command |
| `POST /device/car/commands` | dashboard (signed) | queue `EMERGENCY` or `RESET`, replaces any command not yet collected |
| `GET /device/car` | dashboard (signed) | live state for the Vehicle panel |
| `GET /mobile/car` | driver app | live state, pending command, last 20 timeline entries since the driver was paired |

## Security

**Separate keys.** The gateway ESP32 is an exposed board and keeps its key in flash. So it never receives the cabin unit's secret:

- the car signs with `HMAC-SHA256(unit secret, "cabinguard/car-link/v1")`, computed by `provision_car.py`;
- the backend accepts that key on `POST /device/car/status` only (`@DeviceAuth(DeviceCredential.CAR)`), and refuses the unit's secret there;
- every other device route refuses the car key.

A car taken apart can therefore not report medical events, send heartbeats or queue commands. The key is one-way, so it does not reveal the unit's secret.

**Transport (firmware 1.2.0).**

- **HTTPS only.** The car refuses an `http://` API at provisioning and at start-up. The server is checked against the stored root (ISRG Root X1, plus X2 when the computer has it) and its host name. Only a bench build compiled with `CLOUD_ALLOW_HTTP` may reach a development API on a private address. In production the API also refuses device requests that did not come over HTTPS (`HTTPS_REQUIRED`).
- **Signed replies.** Each answer to `POST /device/car/status` carries `x-reply-signature = HMAC(car key, "cabinguard/car-reply/v1\n<report nonce>\n<command id or ->\n<kind or ->")`. The car forwards a command only when it checks out, so even something past TLS cannot stop the car or replay an old command. Update the backend before flashing 1.2.0: an older backend sends no signature and the car would ignore its commands.
- **Clock.** Requests are signed with the time (±300 s accepted). NTP sets it (three servers). With no NTP answer after 20 s, the car reads the `Date` of `GET /api/v1/health` over verified HTTPS. Any answer more than 60 s off corrects the clock.
- **Backoff.** Errors retry after 3 s, doubling up to 60 s with ±20 % jitter. A 429 waits its `Retry-After` (up to 5 min).
- **Rate limits.** Per IP before authentication (600/min), per car after it (120/min), and an address with 20 bad signatures in 5 min is refused for 15 min.
- **Reboots.** The last forwarded command id is kept in flash, so a reboot never forwards the same command twice.
- **Bench test.** `firmware/test_tls` checks on the board that wrong host names, unknown authorities and expired or not-yet-valid certificates are refused.

**Let's Encrypt roots.** The API's certificate now comes from the `YE1` intermediate under ISRG Root YE, sent cross-signed by Root X2, itself cross-signed by Root X1. Trusting X1 is enough today. When Let's Encrypt stops sending these cross-signatures, provision the cars again with the new roots (`--ca-file`, at most about 3900 bytes, so two RSA or several ECDSA roots).

**Rotation and revocation.** Rotating the unit's secret (admin console) rotates the car key: run `provision_car.py` again. Revoking the unit stops the car's reports too.

**Audit trail.** `audit_log`, category Safety, actor `DEVICE`:

| Action | When | Metadata |
|---|---|---|
| `CAR_COMMAND_QUEUED` | the dashboard queues `EMERGENCY` or `RESET` | `commandId`, `kind`, `cause` |
| `CAR_COMMAND_DELIVERED` | the car confirms it forwarded the command | `commandId` |
| `CAR_PULL_OVER_REPORTED` | the car enters a pull-over | `state` |

A forged or late acknowledgement is not audited as a delivery.

**Privacy.**
- A driver sees the car timeline only from their pairing date, never a previous driver's emergencies.
- Timeline entries and settled commands are deleted after `SAFETY_EVENT_RETENTION_DAYS` (hourly job), like medical events.

**Database invariants** (migration `20261203000000_vehicle_link_hardening`):
- at most one pending command per car (partial unique index);
- `deliveredAt` is set if and only if the command is delivered;
- indexes for the retention purge.

**Network setup over BLE.** Every characteristic requires an encrypted, MITM-protected link, paired with the PIN shown on the robot. The PIN is static per robot: keep it off photos and screenshots.

**Firmware.** The sketches do not set up ESP32 flash encryption or secure boot. For production hardware, enable both so the car key cannot be read from flash or the firmware replaced.
