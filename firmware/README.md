# Robot car firmware (ESP32)

| Sketch | Board | Role |
|---|---|---|
| `sensor_ecu/` | Sensor / Gateway ECU | 3 ultrasonic sensors, Bluetooth setup from the app, USB link to the dashboard, WiFi link to the backend (`cloud_link.h`) |
| `drive_ecu/` | Drive ECU | motors, steering, pull-over state machine; only talks to the gateway over encrypted ESP-NOW |
| `test_*/` | either | bench tests for one part (ESP-NOW, motor, sensors, pull-over, TLS) |

Arduino IDE or `arduino-cli`, ESP32 core 3.2.0, board **ESP32 Dev Module**.
`sensor_ecu` needs **Tools → Partition Scheme → Huge APP (3MB No OTA)** (Bluetooth + WiFi do not fit in the default one).

Before flashing:
- set `DRIVE_MAC` in `sensor_ecu.ino` to the MAC address the Drive ECU prints at boot, and `SENSOR_MAC` in `drive_ecu.ino` to the gateway's;
- change `PAIRING_PIN` (Bluetooth pairing from the app) and the ESP-NOW keys `PMK` / `LMK` (same on both boards) for your own robot.

Connecting the car to the backend: see [docs/CAR_LINK.md](../docs/CAR_LINK.md).
