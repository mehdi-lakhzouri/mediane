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
- The car and the AI are one cabin unit for the backend: same serial and secret, same paired driver.
- Requests are signed exactly like the AI gateway's (`devices/domain/device-signature.ts`). The ESP32 verifies the server's certificate, because the server's answers can stop the car.

## Setup

1. **Backend**: run the migration `20261202000000_vehicle_link`. Register the cabin unit and pair it with the driver (admin console), as for the AI gateway.
2. **Dashboard**: `python -m gateway.configure --api <url> --serial <serial>` (once, stores the unit's secret in `.gateway/dashboard.json`).
3. **Firmware**: flash `firmware/sensor_ecu` (gateway, partition scheme "Huge APP") and `firmware/drive_ecu`.
4. **Backend connection on the car**, once, with the gateway on USB and the car stopped:
   ```
   cd "AI module/dashboard_ai_models"
   python -m gateway.provision_car            # or --port COM5
   ```
   It sends the API URL, serial, secret and Let's Encrypt root certificates. The ESP32 keeps them in flash across power off. `--erase` removes them; `--ca-file` sets another root CA.
5. **WiFi**: in the app, *Profile → My car → Pair* (PIN on the robot), then set the WiFi network. A phone hotspot works.
6. Unplug the USB cable and switch the robot on with its battery. In the dashboard choose **Through the backend (WiFi)** in the Vehicle panel and play a scenario.

## Endpoints

| Route | Caller | Purpose |
|---|---|---|
| `POST /device/car/status` | gateway ECU (signed) | state, distances, notice, `ack`; answer carries the next command |
| `POST /device/car/commands` | dashboard (signed) | queue `EMERGENCY` or `RESET`, replaces any command not yet collected |
| `GET /device/car` | dashboard (signed) | live state for the Vehicle panel |
| `GET /mobile/car` | driver app | live state, pending command, last 20 timeline entries |
