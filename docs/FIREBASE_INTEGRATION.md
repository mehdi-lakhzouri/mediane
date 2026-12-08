---
title: Firebase Cloud Messaging integration
document_id: MED-MOB-002
last_reviewed: 2026-12-08
verified_against_commit: 46c6cc3
implementation_status: implemented
deployment_status: not-deployed
validation_scope: unit, integration (API e2e on PostgreSQL), laboratory (Wazuh 4.14.11 logtest)
classification: public-sanitized
---

# Firebase Cloud Messaging integration

Push notifications tell the driver app that something new is waiting in the in-app notification
center, even when the app is in the background or closed. They are a **supplementary** channel: the
in-app center, SMS (TextBee) and e-mail keep working, and nothing life-critical depends on a push
being delivered. This document supersedes [ADR-0007](18-architecture-decisions/ADR-0007-polling-instead-of-push.md)
for background notices only; the app still polls while it is open.

## Scope and constraints

- One existing Firebase project (`mediane-mobile`) and one Android app (`com.cabinguard.mobile`).
  Only Firebase Cloud Messaging is used: no Firebase Authentication, Firestore, Storage or Analytics
  (Analytics collection is disabled in the manifest).
- The payload never carries medical data, positions, names, credentials or tokens: a generic title and
  body, a category and an opaque notification id. The app fetches the details through the
  authenticated API.
- No new port, no new service, no Redis: the API sends over HTTPS (egress) from an in-process,
  bounded queue. The feature is off by default (`PUSH_FCM_ENABLED=false`).

## Architecture

```mermaid
flowchart LR
  subgraph Phone["Driver phone (Android)"]
    App["Flutter app\nPushNotifications"]
    FCMSDK["firebase_messaging"]
    Local["flutter_local_notifications\n(foreground display)"]
  end
  subgraph API["NestJS API (VPS)"]
    Ctrl["PushInstallationsController\nPUT/DELETE /push/installations/current"]
    Notif["NotificationsService.notify"]
    Disp["PushDispatcher\n(queue 1000, concurrency 2, retries 1 s/5 s)"]
    Gw["FcmPushGateway\n(firebase-admin, sendEach)"]
    Repo[("push_installations\nhash + AES-GCM ciphertext")]
  end
  FCM["FCM HTTP v1\nfcm.googleapis.com"]
  App -- "register token (JWT, CSRF n/a: Bearer)" --> Ctrl --> Repo
  Notif -- "after commit" --> Disp --> Repo
  Disp --> Gw -- "service identity\n(ADC, read-only key)" --> FCM --> FCMSDK --> App
  App -- "GET /notifications/:id (JWT)" --> API
  FCMSDK --> Local
```

| Component | Responsibility | Source |
| --- | --- | --- |
| `PushInstallationsService` | Registers and revokes the phone's address for the current session, daily limit, audit events | [`push-installations.service.ts`](../backend/src/modules/notifications/application/push-installations.service.ts) |
| `NotificationsService.notify` | Stores the in-app notification, then queues push jobs **after the transaction commits** | [`notifications.service.ts`](../backend/src/modules/notifications/application/notifications.service.ts) |
| `PushDispatcher` | Bounded in-process queue, retries for transient errors only, marks rejected addresses invalid | [`push-dispatcher.ts`](../backend/src/modules/notifications/application/push-dispatcher.ts) |
| `FcmPushGateway` | firebase-admin client, lazy start, batches of 500, error classification, metrics | [`fcm-push.gateway.ts`](../backend/src/modules/notifications/infrastructure/fcm-push.gateway.ts) |
| `PushIdentifierCipher` | HMAC lookup hash and AES-256-GCM encryption of addresses at rest | [`push-identifier.cipher.ts`](../backend/src/modules/notifications/infrastructure/push-identifier.cipher.ts) |
| `PushNotifications` (app) | Permission, registration with the session, refresh, sign-out, opening a notification | [`driver_health_app/lib/features/notifications/push/`](../driver_health_app/lib/features/notifications/push/) |

## Sequence: from an event to the screen

```mermaid
sequenceDiagram
  autonumber
  participant D as Driver app
  participant A as API
  participant DB as PostgreSQL
  participant F as FCM
  D->>A: POST /auth/login (mobile)
  A-->>D: access + refresh tokens (session S)
  D->>D: ask POST_NOTIFICATIONS (Android 13+)
  D->>A: PUT /push/installations/current {identifier, kind, platform}
  A->>DB: upsert by HMAC(identifier), bind to user + session S
  A-->>D: 200 {installationId, outcome, pushEnabled}
  Note over A: later: an incident, a family alert...
  A->>DB: INSERT notification (same transaction as the event)
  DB-->>A: commit
  A->>A: afterCommit → PushDispatcher.enqueue(userId, notificationId)
  A->>DB: deliverable targets (active row, live session, active user)
  A->>F: sendEach([{token, notification: generic, data: {v, type, reference}}])
  F-->>A: accepted / UNREGISTERED / transient
  A->>DB: lastDeliveredAt, or status INVALID
  F-->>D: notification (system tray, or onMessage in foreground)
  D->>A: GET /notifications/{reference} (Bearer JWT)
  A-->>D: 200 own notification, or 404 (+ security event)
  D->>D: navigate to a safe in-app route
```

A rolled-back change sends nothing: the callback is registered with `UnitOfWork.afterCommit`.

## Address lifecycle

```mermaid
stateDiagram-v2
  [*] --> ACTIVE: PUT current (created)
  ACTIVE --> ACTIVE: PUT same address (refreshed, idempotent)
  ACTIVE --> ACTIVE: other account on the same phone (reassigned)
  ACTIVE --> REVOKED: DELETE current (SIGNED_OUT)
  ACTIVE --> REVOKED: new address for the session (REPLACED)
  ACTIVE --> REVOKED: session revoked or expired (SESSION_ENDED, hourly job)
  ACTIVE --> INVALID: FCM rejects it (PROVIDER_REJECTED)
  REVOKED --> [*]: deleted after 30 days
  INVALID --> [*]: deleted after 30 days
```

- **Bound to the refresh session.** Delivery requires the session to be live and the user to be
  active, so logout, "sign out everywhere", session expiry, suspension and deletion all stop pushes
  immediately, before the hourly clean-up marks the rows.
- **Multi-device.** One active address per session; a driver with two phones has two sessions.
- **Account switching.** The same address registered by another account is moved to it (`reassigned`,
  audited at medium severity); the previous account stops receiving on that phone.
- **Refresh.** `onTokenRefresh` re-registers; the old address of the session is revoked (`REPLACED`).
- **Sign-out.** The app calls `DELETE current` while the session is still valid (3 s budget), then
  deletes the local FCM token. The server also revokes server-side, so a lost DELETE is harmless.
- **Duplicates.** The unique hash makes concurrent registrations converge on one row; the app keys its
  de-duplication on session epoch and address; Android `tag` = notification id replaces a duplicate
  instead of stacking it.

### Registration tokens or installation ids

firebase-admin 14 deprecates token messages in favour of Firebase installation ids (FID). On Android
FID sends currently fail with `UNREGISTERED` (firebase-android-sdk issue 8874, open on 2026-12-08), so
the app registers **registration tokens**. The API and the database accept both kinds
(`identifierKind`); switching is a client change once the SDK issue is fixed.

## Database

Migration `20261208084357_push_installations` is **additive only**: four enums and the
`push_installations` table, with cascades from `users` and `refresh_sessions`. No existing row is
read, changed or removed. Details: [data dictionary](04-database/data-dictionary.md).

| Column | Purpose |
| --- | --- |
| `identifierHash` | `HMAC-SHA256(TOKEN_HASH_SECRET, "push-identifier:" + address)`, unique lookup key |
| `identifierCiphertext` | `v1.iv.tag.ct`, AES-256-GCM with the hash as additional data (a ciphertext moved to another row does not decrypt) |
| `sessionId` | Owning refresh session |
| `status`, `revokedAt`, `revokedReason` | Lifecycle above |
| `lastSeenAt`, `lastDeliveredAt` | Last registration, last FCM acceptance |

The address is never stored, logged or returned in clear; logs carry the first 12 characters of
the hash only.

## API contracts

| Method and path | Auth | Rate limit | Result |
| --- | --- | --- | --- |
| `PUT /api/v1/push/installations/current` | Mobile Bearer JWT, role `DRIVER` | 30/h per user (`PUSH_REGISTRATION`) and 10 new addresses per account per day | `200 {installationId, outcome: created\|refreshed\|reassigned, pushEnabled}`; `422 PUSH_REGISTRATION_LIMIT` |
| `DELETE /api/v1/push/installations/current` | same | same | `204`; revokes the current session's address |
| `GET /api/v1/notifications/:notificationId` | Bearer JWT or web session | default | `200` own notification; `404` otherwise (emits `push.reference_denied`) |

Request body of `PUT`:

```json
{
  "identifier": "<fcm-registration-token>",
  "identifierKind": "REGISTRATION_TOKEN",
  "platform": "ANDROID",
  "appVersion": "1.3.0+4"
}
```

FCM message built by the API (example values):

```json
{
  "token": "<fcm-registration-token>",
  "notification": { "title": "Mediane", "body": "You have a new safety alert." },
  "data": { "v": "1", "type": "SAFETY_UPDATE", "reference": "01a23c00-0000-7000-8000-00000000c001" },
  "android": {
    "priority": "high",
    "ttl": "86400s",
    "notification": { "channel_id": "mediane_critical", "tag": "01a23c00-…", "visibility": "private" }
  }
}
```

`type` is one of `SAFETY_UPDATE`, `FAMILY_UPDATE`, `SECURITY_UPDATE`, `ACCOUNT_UPDATE`; the body is the generic line of the category (for example "There is news from your family."). Critical
notices use priority `high` and the `mediane_critical` channel; others `normal` and `mediane_general`.

## Mobile behaviour

| State | Behaviour |
| --- | --- |
| Foreground | `onMessage` → shown through `flutter_local_notifications` on the matching channel, with the same tag |
| Background | Shown by Android from the `notification` block; tap → `onMessageOpenedApp` |
| Terminated | Shown by Android; tap → `getInitialMessage` at start-up |
| Permission denied | No registration attempt is repeated in a loop; the in-app center and polling keep working |
| Tap | Payload validated (`v`, known `type`, UUID `reference`), duplicate taps ignored (LRU), waits for the session and the app lock, fetches `GET /notifications/{reference}`, navigates only to an allow-listed in-app route, else `/notifications` |

Auto-initialisation is disabled (`firebase_messaging_auto_init_enabled=false`): no token is created
before a driver signs in. The background handler does nothing with the payload.

## Security controls

| Threat | Control |
| --- | --- |
| Sensitive data at Google or on the lock screen | Generic text, opaque id only; `visibility: private`; `showNamesOnLockScreen` never applied to push |
| Credential leak | Admin SDK key only on the server, mounted read-only from `/etc/mediane/firebase/` (root:65532, 0440); never in Git, images or the app. `google-services.json` holds client identifiers only |
| Over-privileged sender | Dedicated service account with the FCM send role only |
| Registering someone else's phone / spam | JWT + role, per-user rate limit, daily new-address limit with `push.registration_limited` |
| Opening another user's notification | Owner-only lookup, uniform 404, `push.reference_denied`; Wazuh correlation 100204 |
| Address theft from the database | HMAC lookup + AES-256-GCM with AAD; key derived by HKDF from `MFA_ENCRYPTION_KEY` or a dedicated `PUSH_IDENTIFIER_ENCRYPTION_KEY` |
| Push after logout or account change | Session binding checked at send time, server-side revocation, reassignment audit |
| Unsafe deep link | Navigation from an allow-list only; the reference is resolved through the API |
| Provider outage blocks alerts | Push is queued after commit, never awaited by SMS, e-mail or incident handling; queue overflow is dropped and counted |

## Observability

| Metric | Meaning |
| --- | --- |
| `mediane_push_enabled` | 1 when the feature flag is on |
| `mediane_push_attempts_total{priority}` | Messages handed to FCM |
| `mediane_push_results_total{outcome,priority}` | `accepted`, `invalid_identifier`, `transient`, `failed` |
| `mediane_push_provider_errors_total{code}` | FCM error codes (`messaging/*`) |
| `mediane_push_provider_request_duration_seconds{outcome}` | `sendEach` latency |
| `mediane_push_dispatch_dropped_total{reason}` | Jobs dropped (queue full, shutdown) |
| `mediane_push_installations{status}` | Stored addresses by status |

`accepted` means FCM accepted the message, **not** that the phone displayed it.

## SIEM

Security events (`mediane.security/1`, [catalogue](../deploy/wazuh/CATALOG.md)):
`security.push_installation_registered`, `…_revoked` (info), `…_reassigned` (medium),
`push.registration_limited` (medium), `push.reference_denied` (low). Delivery outcomes are metrics,
not security events.

Proposed Wazuh rules: [`deploy/wazuh/proposed/0800_mediane_push_rules.xml`](../deploy/wazuh/proposed/0800_mediane_push_rules.xml)
(100200–100207). They are **not installed** on the SOC. Validation on 2026-12-08: a disposable
`wazuh/wazuh-manager:4.14.11` container loaded with the exact deployed rule files from the SOC export
of 2026-12-06 plus the proposal; `wazuh-analysisd -t` clean; `wazuh-logtest` on
[`push-logtest-input.jsonl`](../deploy/wazuh/proposed/push-logtest-input.jsonl) (14 lines):

| Lines | Expected and observed rule |
| --- | --- |
| 1, 3 | 100200 (3) registered / revoked |
| 2, 11 | 100201 (7) reassigned |
| 12 | 100205 (10) third reassignment from one source within an hour |
| 4 | 100202 (8) registration limit |
| 5–8 | 100203 (5) reference denied |
| 9 | 100204 (10) fifth denied reference for one account within 120 s |
| 10 | 100207 (7) rate limit on the push route |
| 13 | 100206 (6) access denied on the push route |
| 14 | 100152 (5) rate limit on another route (negative for 100207) |

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `PUSH_FCM_ENABLED` | `false` | Feature flag; the API ignores it under `NODE_ENV=test` |
| `FIREBASE_PROJECT_ID` | — | Required when enabled |
| `GOOGLE_APPLICATION_CREDENTIALS` | — | Absolute path; required when enabled in production; set by `compose.push.yaml` |
| `PUSH_IDENTIFIER_ENCRYPTION_KEY` | derived | Optional 32-byte base64 key |

## Deployment

1. **Firebase Console (once).** Create a service account dedicated to sending (role *Firebase Cloud
   Messaging API Admin*), create one JSON key, keep it off workstations after copying. Check that the
   *Firebase Cloud Messaging API (V1)* is enabled. Restrict the Android API key to the package
   `com.cabinguard.mobile` with the release and debug SHA-1/SHA-256 fingerprints and to the Firebase
   APIs the app needs. Add the release signing fingerprints to the Android app.
2. **Host.** `sudo install -d -m 0750 -o root -g 65532 /etc/mediane/firebase` then
   `sudo install -m 0440 -o root -g 65532 fcm-sender.json /etc/mediane/firebase/fcm-sender.json`;
   delete any other copy.
3. **Migration.** Deployed with the release by `deploy/deploy.sh` (`prisma migrate deploy`); it is
   additive and safe to apply with the flag off.
4. **Flag.** In `deploy/.env`: `PUSH_FCM_ENABLED=true`, `FIREBASE_PROJECT_ID=<firebase-project-id>`;
   rerun `deploy.sh`. It refuses to start when the key file is missing.
5. **Post-deploy checks.** `/api/v1/health` is OK; `mediane_push_enabled` is 1; register a test phone,
   trigger a non-medical notice (for example a password change on a test account), check
   `mediane_push_results_total{outcome="accepted"}` and the phone; sign out and check that no further
   push arrives.

**Rollback.** Set `PUSH_FCM_ENABLED=false` and rerun `deploy.sh`: the overlay and the credential mount
drop out, registrations keep being accepted and stored. The table can stay; dropping it is not needed
to roll back the code. Older app versions never call the new endpoints.

## Tests

| Suite | Scope | Result (2026-12-08, local) |
| --- | --- | --- |
| Backend unit (Jest) | Dispatcher (retries, overflow, invalid marking, no clear-text log), FCM gateway (message shape, batching, error mapping), cipher, notifications service (after-commit, rollback, flag off), env validation | all suites pass |
| Backend e2e (PostgreSQL) | `test/push-notifications.e2e-spec.ts`, 17 cases: authentication, validation, encrypted idempotent storage, address never returned, multi-device delivery, generic payload, foreign reference 404 + security event, refresh, sign-out, session revocation, shared phone, invalid marking, suspended account, daily limit, FCM failure, rollback | 17/17 |
| SIEM e2e | Generated artifacts and schema validation of the push samples | 5/5 |
| Flutter | `test/features/notifications/push_test.dart`, 17 cases: payload parsing, de-duplication, registrar lifecycle, opener safety, API calls | pass |
| Wazuh | Proposed rules with `wazuh-logtest` (see SIEM) | 14/14 lines as expected |

**Needs a physical device** (not automatable here): display in foreground, background and
terminated states; the Android 13 permission prompt and refusal; tap navigation from each state;
token refresh after reinstall or data clear; account switch on one phone; channel settings and lock
screen visibility; behaviour under Doze and battery optimisation.

## Known limitations

- The send queue lives in memory: jobs waiting during a restart are lost (the in-app center still
  has the notification). Acceptable for a supplementary channel on a single instance.
- Registration tokens use an API that firebase-admin marks deprecated (see above).
- FCM acceptance is not delivery: Doze, battery savers or a disabled channel can delay or hide a
  notice. SMS stays the escalation channel for emergency contacts.
- Android only; iOS would need APNs configuration.
- The local schema shows an unrelated drift on `vehicle_devices.associationId` (default), left
  untouched by this migration.

## Research contribution

The integration shows a privacy-preserving pattern for health-adjacent push notifications: the
third-party transport sees only an opaque reference and a category, the content stays behind the
authenticated API, delivery is bound to the authentication session rather than to the device, and
abuse of the channel is observable in the SIEM with tested correlation rules. It can be compared
with polling ([ADR-0007](18-architecture-decisions/ADR-0007-polling-instead-of-push.md)) on
latency, battery and data exposure.
