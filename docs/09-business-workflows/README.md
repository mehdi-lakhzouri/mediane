---
title: Business workflows
document_id: MED-WF-001
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented (backend, console, app); live sensor detection not implemented
deployment_status: production for accounts, families, SOS and incidents; detections arrive as replay only
validation_scope: source code and e2e specs; real SMS delivery depends on the TextBee configuration
classification: public-sanitized
---

# Business workflows

This page follows the main journeys end to end. Routes are in the
[API reference](../03-backend/api-reference.md); access rules in
[authentication and authorization](../03-backend/authentication-and-authorization.md).

## 1. Account onboarding

```mermaid
stateDiagram-v2
  [*] --> INVITED: administrator invites (e-mail, 72 h link)
  INVITED --> PASSWORD_CHANGE_REQUIRED: link opened, temporary password
  PASSWORD_CHANGE_REQUIRED --> MFA_SETUP_REQUIRED: if two-step verification is required
  PASSWORD_CHANGE_REQUIRED --> PROFILE_SETUP_REQUIRED: driver
  MFA_SETUP_REQUIRED --> PROFILE_SETUP_REQUIRED: driver
  PASSWORD_CHANGE_REQUIRED --> ACTIVE: administrator
  MFA_SETUP_REQUIRED --> ACTIVE: administrator
  PROFILE_SETUP_REQUIRED --> ACTIVE: profile and emergency contacts saved
  ACTIVE --> SUSPENDED: administrator
  SUSPENDED --> ACTIVE: administrator
  ACTIVE --> DELETED
```

- There is no self-registration: every account starts with an invitation from an administrator
  (`INVITATION_TTL_SECONDS`, 72 h by default).
- Administrators use the web console only, drivers the mobile app only; the channel is checked at
  sign-in, refresh and on every request.
- Two-step verification is optional for every role on `741523d` (`MFA_REQUIRED_ROLES` is empty;
  [R-16](../10-cybersecurity/risk-register.md#application)).
- A driver cannot reach the safety features before the profile and emergency contacts are saved.

## 2. Detection or SOS → incident → emergency contacts

```mermaid
sequenceDiagram
  participant U as Cabin unit / driver app
  participant API as Backend
  participant W as Safety worker (every 2 s)
  participant D as Driver app
  participant C as Contacts and family
  U->>API: detection (signed) or SOS
  API->>API: severity from the event type
  alt WARNING (drowsiness)
    API-->>D: in-app warning only
  else URGENT or CRITICAL
    API->>API: open incident AWAITING_RESPONSE, respondBy = now + 20 s
    D->>API: polls every 2 s, shows the countdown
    alt driver answers "I'm OK" in time
      D->>API: acknowledge
      API->>API: FALSE_ALARM (shown as "Cancelled")
    else no answer, or SOS
      W->>API: ESCALATED, lease the dispatch
      W->>C: SMS to emergency contacts (priority order), e-mail to family members if the driver shares incidents
      W->>API: record every attempt and a NOTIFIED timeline entry
      D->>API: "I'm OK" later → RESOLVED, all-clear to those reached
    end
  end
  Note over API: escalated incidents close automatically after 24 h (SYSTEM)
```

| Rule | Value or behaviour | Source |
| --- | --- | --- |
| Severity | Decided by the server from the type: cardiac emergency, cardiac arrest, seizure, stroke and SOS are critical; heart rhythm is urgent; drowsiness is a warning | `safety/domain/safety.ts` |
| Response window | 20 s for critical and urgent (`SAFETY_CRITICAL_RESPONSE_SECONDS`, `SAFETY_URGENT_RESPONSE_SECONDS`) | `config/env.validation.ts` |
| SOS | Escalates immediately, including an incident that is already open | `safety.controller.ts`, `device-safety.controller.ts` |
| One active incident per driver | Partial unique index; a new detection joins the open incident | [Database](../04-database/README.md#invariants-enforced-by-sql) |
| Accepted age | Detections older than 24 h or more than 5 min in the future are refused; AI detections are actionable only within 60 s and only as `SENSOR` input | `SafetyLimits`, `AI_MAX_LIVE_AGE_MS` |
| Replay | `REPLAY` and `DELAYED` detections are recorded in the driver's history and never open an incident | `ai-detection.ts` |
| Dispatch | Outbox with a 60 s lease, so a crash during delivery does not lose or duplicate the alert | `escalation.service.ts` |
| Auto-close | Escalated incidents still open after `SAFETY_AUTO_CLOSE_HOURS` (24 h) are resolved by `SYSTEM`; no all-clear SMS is sent for them | `escalation.service.ts` |

### Emergency SMS content

The text is built by `safety/domain/emergency-sms.ts` and sent by TextBee when `TEXTBEE_API_KEY` and
`TEXTBEE_DEVICE_ID` are configured; otherwise the contact channel only writes a local `LOG` record.
The message is in French and contains:

- the driver's name and the time of the alert, in the `Africa/Tunis` time zone;
- the reason in plain words ("did not answer after a safety alert", or "asked for help" for an SOS);
- the driver's own phone number, only when stored in international format;
- the last reported position as a map link, or "position not available";
- why the recipient receives the message (designated emergency contact).

It never contains a diagnosis, a measurement, a model score or a technical incident reference. The
follow-up after a driver's answer says the driver confirmed being fine; it does not claim a medically
confirmed recovery. A channel accepting a message is not proof of delivery.

## 3. Families and sharing

| Step | Behaviour |
| --- | --- |
| Create | A driver creates a family and becomes its single owner |
| Invite | The owner shares a code or QR code, valid 7 days, and can rotate it |
| Join | Another driver previews the family and sends a join request (one pending request per driver, valid 7 days); the owner approves or rejects |
| Limits | At most 10 members, enforced under a row lock |
| Sharing | Each member decides separately whether to share their phone number, their incidents and their health events (`sharePhone`, `shareIncidents`, `shareHealth`, each timestamped); all are off by default |
| Alerts | When a driver shares incidents, the other members of the family receive that driver's alert and all-clear e-mails and can read the shared incidents (`GET /families/mine/incidents`) |
| Ownership | The owner can transfer ownership, remove members or dissolve the family; administrators can do the same from the console |

## 4. Robot car pull-over

The robot car is driven by the cabin unit, not by the backend incident workflow.

1. A model in alarm on the dashboard starts a **5 s cancel window** (`ROBOT_CANCEL_S`) during which
   the operator can cancel a false alarm.
2. Without cancellation, the emergency command reaches the car: `1` over USB serial, or an
   `EMERGENCY` command queued with `POST /device/car/commands` and picked up by the gateway ECU in
   the signed reply to its next status report. A queued command expires after 30 s.
3. The drive ECU runs the pull-over (hazards, roadside check, curb, stop, `PARKED`) and reports each
   step; the driver sees the car timeline in the app (`GET /mobile/car`, polled every 2 s).
4. `R` (reset) is accepted only when the car is parked.

Fail-safe reactions and integrity checks are in [embedded units](../07-iot-and-vehicle/README.md).

## 5. Administrator incident register

`/dashboard/incidents` lists incidents with search, status and period filters, sorting and global
counts, and refreshes every 15 s while visible (`GET /admin/incidents`, `/admin/incidents/stats`,
`/admin/incidents/:incidentId`).

- The administrator projection contains the driver's identity, status, response times, event and
  attempt counts, timeline kinds and notification channel, status and time.
- It never contains the medical event type, severity, scores, readings, location, model evidence,
  contact identities or notification errors.
- Administrators cannot acknowledge, resolve or escalate on a driver's behalf.
- `FALSE_ALARM` is shown as **Cancelled**: the driver answered before escalation; it does not mean a
  medical assessment disproved the detection.

Checks: `backend/test/admin-incidents.e2e-spec.ts` (real PostgreSQL) and
`frontend/apps/web/e2e/specs/anonymous/incidents.spec.ts` (mocked API).
