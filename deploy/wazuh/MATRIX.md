# Matrice de correspondance détection — `mediane.security/1`

Généré par `backend/test/siem/siem-artifacts.ts` (`npm run siem:artifacts`) : ne pas éditer à la main.
Version tableur : `matrix.csv`.

Pour chaque `event.action` : les issues possibles, la sévérité applicative, le niveau Wazuh proposé,
les valeurs de `event.reason` réellement émises par le code, les échantillons qui la contiennent,
et la détection attendue. Niveaux proposés : `info` → 3, `low` → 5, `medium` → 8, `high` → 12, `critical` → 14.
Toute règle doit aussi tester `schema` = `mediane.security/1` (voir `samples/negative.jsonl#4`).

## Champs disponibles par famille d'événements

| Famille | Champs |
| --- | --- |
| Audit (IAM, compte, famille, appareil, sûreté) | schema, @timestamp, service, event.*, actor, target, request_id + source.ip (si requête HTTP) |
| Audit, connexion | schema, @timestamp, service, event.*, actor, target, request_id + source.ip (si requête HTTP), channel |
| Edge IoT (`iot.*`) | schema, @timestamp, service, event.*, request_id, source.ip, actor.type=ANONYMOUS|DEVICE, device.id/credential (si identifié), http.method/route/status |
| Edge HTTP (`http.*`) | schema, @timestamp, service, event.*, request_id, source.ip, actor (USER ou ANONYMOUS), http.method/route/status |
| Confidentialité (`privacy.*`, requête) | schema, @timestamp, service, event.*, request_id, source.ip, actor, target (route avec id), http.method/route/status, data.category, data.scope, data.count (listes) |
| Confidentialité, purge | schema, @timestamp, service, event.*, actor.type=SYSTEM, data.category, data.scope=system, data.count |

Jamais présents : corps de requête, query string, en-têtes, cookies, jetons, e-mails, noms,
numéros de série, coordonnées GPS, constantes vitales.

## Actions (79)

| event.action | outcome | severity | niveau | event.reason émis | échantillons | détection attendue |
| --- | --- | --- | --- | --- | --- | --- |
| `access.invitation_accepted` | success | info | 3 | — | — |  |
| `access.invitation_resent` | success | info | 3 | — | — |  |
| `access.invitation_revoked` | success | info | 3 | — | — |  |
| `access.invitation_sent` | success | info | 3 | — | — |  |
| `account.profile_avatar_removed` | success | info | 3 | — | — |  |
| `account.profile_avatar_updated` | success | info | 3 | — | — |  |
| `account.profile_completed` | success | info | 3 | — | — |  |
| `account.profile_updated` | success | info | 3 | — | negative.jsonl#3 (négatif) |  |
| `account.user_created` | success | info | 3 | — | — |  |
| `account.user_hard_deleted` | success | medium | 8 | — | iam.jsonl#12 |  |
| `account.user_reactivated` | success | low | 5 | — | — |  |
| `account.user_restored` | success | low | 5 | — | — |  |
| `account.user_soft_deleted` | success | low | 5 | — | — |  |
| `account.user_suspended` | success | low | 5 | — | — |  |
| `account.user_updated` | success | info | 3 | — | — |  |
| `device.device_connected` | success | info | 3 | — | — |  |
| `device.device_deleted` | success | medium | 8 | — | — |  |
| `device.device_paired` | success | low | 5 | — | — |  |
| `device.device_registered` | success | low | 5 | — | — |  |
| `device.device_revoked` | success | medium | 8 | — | iot.jsonl#10 |  |
| `device.device_secret_rotated` | success | medium | 8 | — | iot.jsonl#9 |  |
| `device.device_unpaired` | success | low | 5 | — | — |  |
| `family.family_created` | success | info | 3 | — | — |  |
| `family.family_dissolved` | success | low | 5 | last_member_left | — |  |
| `family.family_invite_rotated` | success | info | 3 | — | — |  |
| `family.family_join_approved` | success | info | 3 | — | — |  |
| `family.family_join_cancelled` | success | info | 3 | — | — |  |
| `family.family_join_rejected` | success | info | 3 | — | — |  |
| `family.family_join_requested` | success | info | 3 | — | — |  |
| `family.family_member_added` | success | low | 5 | — | — |  |
| `family.family_member_left` | success | info | 3 | — | — |  |
| `family.family_member_removed` | success | low | 5 | — | — |  |
| `family.family_ownership_transferred` | success | low | 5 | — | — |  |
| `family.family_renamed` | success | info | 3 | — | — |  |
| `family.family_sharing_updated` | success | low | 5 | — | — |  |
| `http.access_denied` | failure | low | 5 | code 403 de l'erreur (forbidden, not_a_driver, family_owner_only, mfa_required…) | http.jsonl#1 | ≥ 10 en 300 s par actor.id → 10 (énumération) |
| `http.csrf_rejected` | failure | medium | 8 | csrf_validation_failed | http.jsonl#2 |  |
| `http.rate_limited` | failure | low | 5 | rate_limited | http.jsonl#3, http.jsonl#4, push.jsonl#10 |  |
| `iot.address_locked_out` | failure | medium | 8 | — | iot.jsonl#7 |  |
| `iot.auth_failed` | failure | medium | 8 | malformed, stale_timestamp, unknown_device, secret_unreadable, invalid_signature | iot.jsonl#1, iot.jsonl#2, iot.jsonl#3, iot.jsonl#4 | corrélation IoT : ≥ 10 en 60 s par source.ip → 10 |
| `iot.insecure_transport` | failure | medium | 8 | — | iot.jsonl#6 |  |
| `iot.quota_exceeded` | failure | low | 5 | — | iot.jsonl#8 |  |
| `iot.replay_detected` | failure | high | 12 | nonce_replayed | iot.jsonl#5 | rejeu signé : investigation immédiate |
| `privacy.medical_data_deleted` | success/failure | medium | 8 ; échec ≥ 5 | code de l'erreur en échec (incident_not_found, not_found, forbidden, validation_failed…) | — |  |
| `privacy.medical_data_exported` | success/failure | medium | 8 ; échec ≥ 5 | code de l'erreur en échec (incident_not_found, not_found, forbidden, validation_failed…) | — | réservé : aucun endpoint d'export |
| `privacy.medical_data_purged` | success | info | 3 | — | privacy.jsonl#9 | preuve de rétention (3) |
| `privacy.medical_data_read` | success/failure | info | 3 ; échec ≥ 5 | code de l'erreur en échec (incident_not_found, not_found, forbidden, validation_failed…) | privacy.jsonl#1, privacy.jsonl#2, privacy.jsonl#3, privacy.jsonl#4, privacy.jsonl#5, privacy.jsonl#6, negative.jsonl#1 (négatif) | succès self/family : 3 ; scope admin : 5 ; échec ≥ 5 en 300 s par actor.id → 10 (IDOR) ; count ≥ 100 → 10 |
| `privacy.medical_data_written` | success/failure | info | 3 ; échec ≥ 5 | code de l'erreur en échec (incident_not_found, not_found, forbidden, validation_failed…) | privacy.jsonl#7, privacy.jsonl#8 | traçabilité (3) ; échec : 5 |
| `push.reference_denied` | failure | low | 5 | — | push.jsonl#5, push.jsonl#6, push.jsonl#7, push.jsonl#8, push.jsonl#9 |  |
| `push.registration_limited` | failure | medium | 8 | — | push.jsonl#4 |  |
| `safety.announcement_sent` | success | info | 3 | — | — |  |
| `safety.car_command_delivered` | success | info | 3 | — | — |  |
| `safety.car_command_queued` | success | medium | 8 | — | — |  |
| `safety.car_pull_over_reported` | success | medium | 8 | — | — |  |
| `safety.incident_acknowledged` | success | info | 3 | — | — |  |
| `safety.incident_escalated` | success | medium | 8 | no_response | — |  |
| `safety.incident_opened` | success | medium | 8 | — | — |  |
| `safety.incident_resolved` | success | info | 3 | — | — |  |
| `safety.sos_triggered` | success | medium | 8 | — | — |  |
| `security.all_sessions_revoked` | success | low | 5 | — | iam.jsonl#11 |  |
| `security.login_failed` | failure | low | 5 | account_locked, account_not_authenticable, invalid_password, mfa_challenge_account_state, temporary_password_expired, unknown_account, wrong_client | iam.jsonl#2, iam.jsonl#3, iam.jsonl#4 | corrélation IAM : ≥ 5 en 120 s par source.ip → 10 |
| `security.login_succeeded` | success | info | 3 | — | iam.jsonl#1, negative.jsonl#2 (négatif) | base de « succès après échecs » (même source.ip / actor.id) |
| `security.mfa_authenticator_replaced` | success | medium | 8 | — | — |  |
| `security.mfa_challenge_issued` | success | info | 3 | — | — |  |
| `security.mfa_disabled` | success | medium | 8 | — | iam.jsonl#8 |  |
| `security.mfa_enabled` | success | low | 5 | — | — |  |
| `security.mfa_recovery_code_used` | success | medium | 8 | — | iam.jsonl#6 |  |
| `security.mfa_recovery_codes_regenerated` | success | low | 5 | — | — |  |
| `security.mfa_reset_by_admin` | success | medium | 8 | — | iam.jsonl#9 |  |
| `security.mfa_verification_failed` | failure | medium | 8 | — | iam.jsonl#5 |  |
| `security.password_changed` | success/failure | low | 5 | invalid_current_password (outcome failure only) | iam.jsonl#10 |  |
| `security.password_reset_completed` | success | low | 5 | — | — |  |
| `security.password_reset_requested` | success | info | 3 | — | — |  |
| `security.push_installation_reassigned` | success | medium | 8 | — | push.jsonl#2 |  |
| `security.push_installation_registered` | success | info | 3 | — | push.jsonl#1 |  |
| `security.push_installation_revoked` | success | info | 3 | — | push.jsonl#3 |  |
| `security.refresh_token_reuse_detected` | failure | high | 12 | — | iam.jsonl#7 | vol de session probable |
| `security.session_revoked` | success | info | 3 | logout, revoked_from_another_device | — |  |
| `system.admin_bootstrapped` | success | high | 12 | — | iam.jsonl#13 | administrateur créé hors interface |

## Valeurs de event.reason du catalogue jamais émises aujourd'hui

Le catalogue (`CATALOG.md`) liste toutes les valeurs que le code source peut produire. Certaines
ne sortent jamais dans `event.reason` : `admin_revoked`, `password_changed`, `token_reuse_detected`,
`user_deleted`, `user_suspended` et `logout_all` (motifs de révocation stockés en base, pas
dans l'audit), `left` et `removed` (ils choisissent l'action `family.family_member_left` ou
`family.family_member_removed`), `sos` (chronologie d'incident seulement) et `insecure_transport`
(label de métrique ; l'événement est `iot.insecure_transport`, sans raison). Une règle qui les
attend ne se déclenchera pas.

## Journal d'accès Caddy (`samples/caddy.jsonl`)

| Condition | Champs | Échantillons | Détection attendue |
| --- | --- | --- | --- |
| 200 ordinaires | `status`, `request.uri` | caddy.jsonl#1–2 | négatif |
| 401 répétés sur `/api/v1/auth/login`, même `request.client_ip` | `status`, `request.method`, `request.uri`, `request.client_ip` | caddy.jsonl#3–8 | 5 ; ≥ 6 en 60 s → 10 |
| 429 | `status` | caddy.jsonl#9 | 6 |
| 404 sur chemins de scanner (`/.env`, `/.git/`, `/wp-login.php`, `/actuator/`) | `request.uri`, `status` | caddy.jsonl#10–13 | 6 ; ≥ 4 en 60 s → 10 |
| 404 sur `/api/v1/families/invites/:code` | `request.uri` | caddy.jsonl#14 | 5 ; en rafale → 10 |
| 403 sur une route admin | `request.uri`, `status` | caddy.jsonl#15 | 5 |
| 401 sur `/api/v1/device/*` | `request.uri`, `status` | caddy.jsonl#16 | 5, corrélé à `iot.auth_failed` |
| 5xx | `status`, `level` = error | caddy.jsonl#17 | 7 |
