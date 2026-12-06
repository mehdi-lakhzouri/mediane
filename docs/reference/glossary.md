---
title: Glossary
document_id: MED-REF-004
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: reference
deployment_status: not applicable
validation_scope: terms as used in the code and this documentation
classification: public-sanitized
---

# Glossary

| Term | Meaning in Mediane |
| --- | --- |
| Account state | Derived state of a user: `INVITED`, `PASSWORD_CHANGE_REQUIRED`, `MFA_SETUP_REQUIRED`, `PROFILE_SETUP_REQUIRED`, `ACTIVE`, `SUSPENDED`, `DELETED` |
| ADI | Acute driver incapacitation: the medical events targeted by the CabinGuard-ADI challenge |
| Alarm episode | One continuous alarm of one detector on the cabin unit; sent once, re-armed after three clear windows |
| All-clear | Message sent to the people an alert reached, after the driver answered |
| Association ID | Identifier of the current pairing between a cabin unit and a driver; it changes when the unit is reassigned |
| Cabin unit | The laptop running the AI dashboard and the signed gateway (a "device" in the API) |
| Car key | HMAC key derived one-way from the unit secret, used only by the car gateway ECU on `/device/car/status` |
| Channel | Client allowed for a role: web console for administrators, mobile app for drivers |
| CinC 2015 | PhysioNet/Computing in Cardiology Challenge 2015 dataset of ICU arrhythmia alarms |
| Drive ECU | ESP32 that drives the motors and runs the pull-over; reachable only through the gateway ECU |
| ESP-NOW | Espressif's connectionless 2.4 GHz protocol between the two ESP32 boards |
| Evidence class | Observed, Repository, CI, Historical, Reported or Gap ([conventions](documentation-conventions.md)) |
| Gateway ECU | ESP32 that reads the ultrasonic sensors, talks to the backend over Wi-Fi and to the drive ECU over ESP-NOW (also "sensor ECU") |
| Incident | Safety case opened by an urgent or critical event: `AWAITING_RESPONSE`, `ESCALATED`, `RESOLVED`, `FALSE_ALARM` |
| Keep-alive | Command `0` repeated by the dashboard; its loss for 1 s while driving triggers a pull-over |
| Lease | Time-limited claim (60 s) on an incident's dispatch so one worker delivers it |
| OSDB | Open Seizure Database: accelerometer and heart-rate recordings of seizures |
| Outbox | Pending deliveries stored with their record (incident dispatch in the API, detections in the gateway's SQLite file) |
| PENDING_SOC | Status of a statement that needs the SOC evidence export to be verified |
| PMK / LMK | ESP-NOW primary and local master keys |
| PTT | PhysioNet "Pulse Transit Time PPG" dataset of healthy volunteers |
| Pull-over | Drive ECU sequence: hazards, roadside check, move to the curb, straighten, stop, `PARKED` |
| Replay | Detection computed on recorded data; never opens an incident |
| Response window | Time the driver has to answer an alert before escalation (20 s) |
| SecOC | AUTOSAR Secure Onboard Communication; designed in Phase 1, not implemented |
| Security event | One JSON line of the `mediane.security/1` schema written for the SIEM |
| Severity | `WARNING`, `URGENT` or `CRITICAL`, decided by the server from the event type |
| SOC VM | Separate virtual machine running the Wazuh manager, indexer and dashboard |
| Tailnet | Private Tailscale network linking the VPS agent and the SOC VM |
| Unit secret | Per-cabin-unit HMAC secret, shown once, stored encrypted by the API |
