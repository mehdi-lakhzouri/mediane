# Catalogue des événements `mediane.security/1`

Généré par `backend/test/siem/siem-artifacts.ts` (`npm run siem:artifacts`) : ne pas éditer à la main.
Le test `siem-artifacts.e2e-spec.ts` échoue si ce fichier ne correspond plus au code.

## event.severity

`info`, `low`, `medium`, `high`, `critical`. Un échec `privacy.*` n'est jamais sous `low`.

## event.action (79)

| action | category | severity | source | outcome | description |
| --- | --- | --- | --- | --- | --- |
| `access.invitation_accepted` | access | info | audit | success | Audit trail: INVITATION_ACCEPTED. |
| `access.invitation_resent` | access | info | audit | success | Audit trail: INVITATION_RESENT. |
| `access.invitation_revoked` | access | info | audit | success | Audit trail: INVITATION_REVOKED. |
| `access.invitation_sent` | access | info | audit | success | Audit trail: INVITATION_SENT. |
| `account.profile_avatar_removed` | account | info | audit | success | Audit trail: PROFILE_AVATAR_REMOVED. |
| `account.profile_avatar_updated` | account | info | audit | success | Audit trail: PROFILE_AVATAR_UPDATED. |
| `account.profile_completed` | account | info | audit | success | Audit trail: PROFILE_COMPLETED. |
| `account.profile_updated` | account | info | audit | success | Audit trail: PROFILE_UPDATED. |
| `account.user_created` | account | info | audit | success | Audit trail: USER_CREATED. |
| `account.user_hard_deleted` | account | medium | audit | success | Audit trail: USER_HARD_DELETED. |
| `account.user_reactivated` | account | low | audit | success | Audit trail: USER_REACTIVATED. |
| `account.user_restored` | account | low | audit | success | Audit trail: USER_RESTORED. |
| `account.user_soft_deleted` | account | low | audit | success | Audit trail: USER_SOFT_DELETED. |
| `account.user_suspended` | account | low | audit | success | Audit trail: USER_SUSPENDED. |
| `account.user_updated` | account | info | audit | success | Audit trail: USER_UPDATED. |
| `device.device_connected` | device | info | audit | success | Audit trail: DEVICE_CONNECTED. |
| `device.device_deleted` | device | medium | audit | success | Audit trail: DEVICE_DELETED. |
| `device.device_paired` | device | low | audit | success | Audit trail: DEVICE_PAIRED. |
| `device.device_registered` | device | low | audit | success | Audit trail: DEVICE_REGISTERED. |
| `device.device_revoked` | device | medium | audit | success | Audit trail: DEVICE_REVOKED. |
| `device.device_secret_rotated` | device | medium | audit | success | Audit trail: DEVICE_SECRET_ROTATED. |
| `device.device_unpaired` | device | low | audit | success | Audit trail: DEVICE_UNPAIRED. |
| `family.family_created` | family | info | audit | success | Audit trail: FAMILY_CREATED. |
| `family.family_dissolved` | family | low | audit | success | Audit trail: FAMILY_DISSOLVED. |
| `family.family_invite_rotated` | family | info | audit | success | Audit trail: FAMILY_INVITE_ROTATED. |
| `family.family_join_approved` | family | info | audit | success | Audit trail: FAMILY_JOIN_APPROVED. |
| `family.family_join_cancelled` | family | info | audit | success | Audit trail: FAMILY_JOIN_CANCELLED. |
| `family.family_join_rejected` | family | info | audit | success | Audit trail: FAMILY_JOIN_REJECTED. |
| `family.family_join_requested` | family | info | audit | success | Audit trail: FAMILY_JOIN_REQUESTED. |
| `family.family_member_added` | family | low | audit | success | Audit trail: FAMILY_MEMBER_ADDED. |
| `family.family_member_left` | family | info | audit | success | Audit trail: FAMILY_MEMBER_LEFT. |
| `family.family_member_removed` | family | low | audit | success | Audit trail: FAMILY_MEMBER_REMOVED. |
| `family.family_ownership_transferred` | family | low | audit | success | Audit trail: FAMILY_OWNERSHIP_TRANSFERRED. |
| `family.family_renamed` | family | info | audit | success | Audit trail: FAMILY_RENAMED. |
| `family.family_sharing_updated` | family | low | audit | success | Audit trail: FAMILY_SHARING_UPDATED. |
| `http.access_denied` | access | low | edge | failure | 403: role, account state or ownership refusal by a guard or a service. |
| `http.csrf_rejected` | access | medium | edge | failure | 403 from the CSRF guard: forged or replayed browser request. |
| `http.rate_limited` | rate_limit | low | edge | failure | Any other 429: sign-in, refresh, MFA or global limits. |
| `iot.address_locked_out` | rate_limit | medium | edge | failure | Address shut out after repeated bad device signatures (429). |
| `iot.auth_failed` | iot | medium | edge | failure | Signed device request refused (bad signature, unknown or revoked unit, stale timestamp, malformed headers). |
| `iot.insecure_transport` | iot | medium | edge | failure | Device request that reached the API over plain HTTP in production. |
| `iot.quota_exceeded` | rate_limit | low | edge | failure | Authenticated unit or car over its own request quota (429). |
| `iot.replay_detected` | iot | high | edge | failure | A correctly signed device request presented a second time (captured and replayed). |
| `privacy.medical_data_deleted` | privacy | medium | privacy | success, failure | Medical data deleted on request. |
| `privacy.medical_data_exported` | privacy | medium | privacy | success, failure | Bulk export of medical data. Reserved: no export endpoint exists yet. |
| `privacy.medical_data_purged` | privacy | info | privacy | success | Retention job removed expired medical data (data.count rows). |
| `privacy.medical_data_read` | privacy | info | privacy | success, failure | Medical or personal data read through the API. outcome=failure for a refused/failed attempt (404 on a foreign id…). |
| `privacy.medical_data_written` | privacy | info | privacy | success, failure | Medical data created or changed (device events, SOS, acknowledgement, profile). |
| `push.reference_denied` | push | low | edge | failure | A push reference (notification id) opened by an account that does not own it (404). |
| `push.registration_limited` | push | medium | edge | failure | Push registration refused: the account registered too many new push addresses in 24 hours. |
| `safety.announcement_sent` | safety | info | audit | success | Audit trail: ANNOUNCEMENT_SENT. |
| `safety.car_command_delivered` | safety | info | audit | success | Audit trail: CAR_COMMAND_DELIVERED. |
| `safety.car_command_queued` | safety | medium | audit | success | Audit trail: CAR_COMMAND_QUEUED. |
| `safety.car_pull_over_reported` | safety | medium | audit | success | Audit trail: CAR_PULL_OVER_REPORTED. |
| `safety.incident_acknowledged` | safety | info | audit | success | Audit trail: INCIDENT_ACKNOWLEDGED. |
| `safety.incident_escalated` | safety | medium | audit | success | Audit trail: INCIDENT_ESCALATED. |
| `safety.incident_opened` | safety | medium | audit | success | Audit trail: INCIDENT_OPENED. |
| `safety.incident_resolved` | safety | info | audit | success | Audit trail: INCIDENT_RESOLVED. |
| `safety.sos_triggered` | safety | medium | audit | success | Audit trail: SOS_TRIGGERED. |
| `security.all_sessions_revoked` | security | low | audit | success | Audit trail: ALL_SESSIONS_REVOKED. |
| `security.login_failed` | security | low | audit | failure | Audit trail: LOGIN_FAILED. |
| `security.login_succeeded` | security | info | audit | success | Audit trail: LOGIN_SUCCEEDED. |
| `security.mfa_authenticator_replaced` | security | medium | audit | success | Audit trail: MFA_AUTHENTICATOR_REPLACED. |
| `security.mfa_challenge_issued` | security | info | audit | success | Audit trail: MFA_CHALLENGE_ISSUED. |
| `security.mfa_disabled` | security | medium | audit | success | Audit trail: MFA_DISABLED. |
| `security.mfa_enabled` | security | low | audit | success | Audit trail: MFA_ENABLED. |
| `security.mfa_recovery_code_used` | security | medium | audit | success | Audit trail: MFA_RECOVERY_CODE_USED. |
| `security.mfa_recovery_codes_regenerated` | security | low | audit | success | Audit trail: MFA_RECOVERY_CODES_REGENERATED. |
| `security.mfa_reset_by_admin` | security | medium | audit | success | Audit trail: MFA_RESET_BY_ADMIN. |
| `security.mfa_verification_failed` | security | medium | audit | failure | Audit trail: MFA_VERIFICATION_FAILED. |
| `security.password_changed` | security | low | audit | success, failure | Audit trail: PASSWORD_CHANGED. |
| `security.password_reset_completed` | security | low | audit | success | Audit trail: PASSWORD_RESET_COMPLETED. |
| `security.password_reset_requested` | security | info | audit | success | Audit trail: PASSWORD_RESET_REQUESTED. |
| `security.push_installation_reassigned` | security | medium | audit | success | Audit trail: PUSH_INSTALLATION_REASSIGNED. |
| `security.push_installation_registered` | security | info | audit | success | Audit trail: PUSH_INSTALLATION_REGISTERED. |
| `security.push_installation_revoked` | security | info | audit | success | Audit trail: PUSH_INSTALLATION_REVOKED. |
| `security.refresh_token_reuse_detected` | security | high | audit | failure | Audit trail: REFRESH_TOKEN_REUSE_DETECTED. |
| `security.session_revoked` | security | info | audit | success | Audit trail: SESSION_REVOKED. |
| `system.admin_bootstrapped` | system | high | audit | success | Audit trail: ADMIN_BOOTSTRAPPED. |

## event.reason (105)

Toujours en minuscules. Toute autre valeur est écrite `unspecified`.

| reason | origine |
| --- | --- |
| `account_locked` | LoginFailureReason (modules/auth/application/auth.service.ts) |
| `account_not_authenticable` | LoginFailureReason (modules/auth/application/auth.service.ts) |
| `admin_already_exists` | error code |
| `admin_revoked` | SessionRevocationReason (modules/sessions/domain/refresh-session.ts) |
| `already_in_family` | error code |
| `authentication_required` | error code |
| `bad_request` | error code |
| `cannot_act_on_self` | error code |
| `cannot_remove_yourself` | error code |
| `confirmation_mismatch` | error code |
| `conflict` | error code |
| `csrf_validation_failed` | error code |
| `device_auth_failed` | error code |
| `device_not_found` | error code |
| `device_not_paired` | error code |
| `device_pairing_invalid` | error code |
| `device_revoked` | error code |
| `device_serial_taken` | error code |
| `device_serial_unavailable` | error code |
| `device_still_assigned` | error code |
| `driver_already_paired` | error code |
| `email_already_in_use` | error code |
| `event_id_conflict` | error code |
| `event_timestamp_invalid` | error code |
| `family_full` | error code |
| `family_invite_invalid` | error code |
| `family_member_not_found` | error code |
| `family_not_found` | error code |
| `family_owner_only` | error code |
| `file_not_found` | error code |
| `forbidden` | error code |
| `https_required` | error code |
| `incident_not_found` | error code |
| `insecure_transport` | DeviceAuthFailureReason (infrastructure/observability/app-metrics.ts) |
| `internal_error` | error code |
| `invalid_credentials` | error code |
| `invalid_current_password` | audit metadata (modules/auth/application/auth.service.ts); error code |
| `invalid_email` | error code |
| `invalid_image` | error code |
| `invalid_password` | LoginFailureReason (modules/auth/application/auth.service.ts) |
| `invalid_signature` | DeviceAuthFailureReason (infrastructure/observability/app-metrics.ts) |
| `invitation_invalid` | error code |
| `invitation_not_found` | error code |
| `join_request_already_pending` | error code |
| `join_request_closed` | error code |
| `join_request_not_found` | error code |
| `last_member_left` | audit metadata (modules/families/application/families.service.ts) |
| `left` | DetachReason (modules/families/application/families.service.ts) |
| `logout` | SessionRevocationReason (modules/sessions/domain/refresh-session.ts) |
| `logout_all` | SessionRevocationReason (modules/sessions/domain/refresh-session.ts) |
| `malformed` | DeviceAuthFailureReason (infrastructure/observability/app-metrics.ts) |
| `medical_event_not_found` | error code |
| `method_not_allowed` | error code |
| `mfa_challenge_account_state` | LoginFailureReason (modules/auth/application/auth.service.ts) |
| `mfa_challenge_invalid` | error code |
| `mfa_code_invalid` | error code |
| `mfa_code_required` | error code |
| `mfa_not_enabled` | error code |
| `mfa_required` | error code |
| `mfa_setup_not_started` | error code |
| `no_active_incident` | error code |
| `no_response` | audit metadata (modules/safety/application/escalation.service.ts) |
| `nonce_replayed` | DeviceAuthFailureReason (infrastructure/observability/app-metrics.ts) |
| `not_a_driver` | error code |
| `not_found` | error code |
| `not_implemented` | error code |
| `not_in_family` | error code |
| `notification_not_found` | error code |
| `password_changed` | SessionRevocationReason (modules/sessions/domain/refresh-session.ts) |
| `password_reset_token_invalid` | error code |
| `password_unchanged` | error code |
| `payload_too_large` | error code |
| `profile_invalid` | error code |
| `provider_rejected` | PushRevocationReason (modules/notifications/domain/push-installation.ts) |
| `push_registration_limit` | error code |
| `rate_limited` | error code |
| `reassigned` | PushRevocationReason (modules/notifications/domain/push-installation.ts) |
| `removed` | DetachReason (modules/families/application/families.service.ts) |
| `replaced` | PushRevocationReason (modules/notifications/domain/push-installation.ts) |
| `request_error` | error code |
| `revoked_from_another_device` | audit metadata (modules/sessions/application/sessions.service.ts) |
| `secret_unreadable` | DeviceAuthFailureReason (infrastructure/observability/app-metrics.ts) |
| `service_unavailable` | error code |
| `session_ended` | PushRevocationReason (modules/notifications/domain/push-installation.ts) |
| `session_invalid` | error code |
| `session_is_current` | error code |
| `session_not_found` | error code |
| `signed_out` | PushRevocationReason (modules/notifications/domain/push-installation.ts) |
| `sos` | audit metadata (modules/safety/application/event-ingestion.service.ts) |
| `stale_timestamp` | DeviceAuthFailureReason (infrastructure/observability/app-metrics.ts) |
| `temporary_password_expired` | LoginFailureReason (modules/auth/application/auth.service.ts); error code |
| `token_reuse_detected` | SessionRevocationReason (modules/sessions/domain/refresh-session.ts) |
| `unauthenticated` | error code |
| `unknown_account` | LoginFailureReason (modules/auth/application/auth.service.ts) |
| `unknown_device` | DeviceAuthFailureReason (infrastructure/observability/app-metrics.ts) |
| `unspecified` | any value that is not a short snake_case enum |
| `unsupported_media_type` | error code |
| `user_already_in_state` | error code |
| `user_deleted` | SessionRevocationReason (modules/sessions/domain/refresh-session.ts) |
| `user_not_found` | error code |
| `user_not_soft_deleted` | error code |
| `user_suspended` | SessionRevocationReason (modules/sessions/domain/refresh-session.ts) |
| `validation_failed` | error code |
| `weak_password` | error code |
| `wrong_client` | LoginFailureReason (modules/auth/application/auth.service.ts) |

## Autres énumérations

- `actor.type` : USER, DEVICE, SYSTEM, CLI, ANONYMOUS
- `target.type` : USER, INVITATION, SESSION, FAMILY, DEVICE, INCIDENT, MEDICAL_EVENT
- `data.category` : medical_event, incident, location, personal_profile, user_record, vehicle_status
- `data.scope` : self, family, admin, device, system
- `device.credential` : UNIT, CAR
- `channel` : web, mobile
