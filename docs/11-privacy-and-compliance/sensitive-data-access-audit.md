---
title: Sensitive data access audit
document_id: MED-PRV-003
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: unit tests, lab campaign 2026-12-06 (PRV-01..07)
classification: public-sanitized
---

# Sensitive data access audit

Every API route that reads or writes health, location or profile data is tagged with
`@SensitiveDataAccess`. The global `SensitiveDataAccessInterceptor` then writes one security event
per request, after the response is known, to the security event log
([schema](../15-siem-and-soc/application-security-events.md)).

## Event content

| Field | Values |
| --- | --- |
| `event.action` | `privacy.medical_data_read`, `privacy.medical_data_written`, `privacy.medical_data_purged` |
| `data.category` | `medical_event`, `incident`, `location`, `personal_profile`, `user_record`, `vehicle_status` |
| `data.scope` | Whose data, relative to the actor: `self`, `family`, `admin`, `device`, `system` |
| `data.count` | Number of records returned or affected (list endpoints) |
| `actor`, `target`, `request_id`, `http.route` | Opaque identifiers and the route template |

The event never contains the data itself: no reading, no diagnosis, no location, no name.

## Tagged routes (19, generated reference)

| Category / scope | Routes |
| --- | --- |
| `medical_event` / self | `GET /mobile/dashboard`, `GET /safety/events`, `GET /safety/events/:eventId`, `POST /safety/sos` (write) |
| `medical_event` / device | `POST /device/events`, `POST /device/ai/events` (write) |
| `incident` / self | `GET /safety/incidents`, `GET /safety/incidents/active`, `GET /safety/incidents/:incidentId`, `POST /safety/incidents/:incidentId/acknowledge` (write) |
| `incident` / device | `POST /device/acknowledge` (write) |
| `incident` / family | `GET /families/mine/incidents` |
| `incident` / admin | `GET /admin/incidents`, `GET /admin/incidents/:incidentId` |
| `personal_profile` / self | `GET /profile`, `PUT /profile` (write) |
| `user_record` / admin | `GET /admin/users`, `GET /admin/users/:userId` |
| `vehicle_status` / self | `GET /mobile/car` |

The full list with handlers is in the [API reference](../03-backend/api-reference.md) (column
*Privacy event*). Purges by the retention jobs emit `privacy.medical_data_purged` with scope `system`
and the number of rows removed.

## How the events are used

| Use | Where |
| --- | --- |
| Answer "who accessed this driver's data" | Search the SIEM by `target.id`, or the API log in Loki by `request_id` |
| Detect bulk extraction by an administrator | `data.count` ≥ 100 on an admin scope (proposed rule, [detection engineering](../15-siem-and-soc/detection-engineering.md)) |
| Detect object-level authorization probing | Repeated failed reads (`incident_not_found`) by the same actor |
| Evidence of retention | `privacy.medical_data_purged` counts |

## Verification

- `sensitive-data-access.spec.ts` (interceptor behaviour) and `security-events.e2e-spec.ts`.
- Lab campaign of 2026-12-06: PRV-01 to PRV-07 passed (read, write, not-found, list, admin read, admin
  bulk read, denied read). These scenarios were **not** run in production, by design.

## Limits

- Reads by the database owner, by Supabase operators or by direct SQL bypass the API and are not
  audited by this mechanism.
- The audit trail (`audit_logs`) and these events record access through the API only; family members'
  reads are logged with scope `family`, but the driver has no screen that lists who read their data.
