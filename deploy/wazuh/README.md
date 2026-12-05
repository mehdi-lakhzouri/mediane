# Livrables Wazuh — chantier B (SIEM Engineering)

Ce répertoire contient tout ce qu'il faut pour écrire et tester les règles Wazuh
de Mediane sur la VM SOC. Rien ici ne s'applique automatiquement à la production.

| Fichier | Rôle | Source |
| --- | --- | --- |
| `agent.conf.fragment.xml` | Deux blocs `<localfile>` JSON à ajouter au groupe `mediane-prod` | écrit à la main |
| `schema/mediane-security-1.schema.json` | Schéma JSON exact d'une ligne de `security.jsonl` | généré |
| `catalog.json`, `CATALOG.md` | Catalogue exhaustif de `event.action`, `event.reason`, `event.severity` | généré |
| `samples/*.jsonl` | Exemples anonymisés, positifs et négatifs | généré |
| `MATRIX.md`, `matrix.csv` | Matrice actions × raisons émises × champs × échantillons × détection attendue | généré |

Les fichiers « générés » sortent de `backend/test/siem/siem-artifacts.ts`, à partir
du vrai code (même fonctions de construction que l'API). Pour les mettre à jour :
`cd backend && npm run siem:artifacts`. Le test `test/siem/siem-artifacts.e2e-spec.ts`
échoue en CI s'ils ne correspondent plus au code. Il faut donc relancer le générateur
quand une action ou une raison change.

## 1. Flux collectés

| Fichier sur l'hôte | Label `mediane_stream` | Producteur | Format |
| --- | --- | --- | --- |
| `/var/log/mediane/api/security.jsonl` | `api-security` | API NestJS (uid 65532) | `mediane.security/1`, une ligne par événement |
| `/var/log/mediane/caddy/access.jsonl` | `caddy-access` | Caddy 2.11.7 | journal d'accès Caddy, assaini |

Ce qui n'apparaît **jamais** dans ces fichiers :

- côté API : corps de requête, query string, en-têtes, cookies, jetons, e-mails,
  données médicales ou de localisation. Seuls des identifiants opaques (UUID v7),
  la route paramétrée (`/api/v1/safety/incidents/:incidentId`) et, pour la
  confidentialité, une catégorie, un périmètre et un nombre de lignes y figurent ;
- côté Caddy : en-têtes de requête et de réponse, informations TLS, `user_id`,
  query string. Le code d'invitation familiale est remplacé par `:code`, et le
  dossier et le nom de fichier par `:folder/:name`.

## 2. Intégration dans `agent.conf` (sur le manager, sans toucher au FIM)

1. Sauvegarder le fichier partagé du groupe :
   `cp -a /var/ossec/etc/shared/<groupe>/agent.conf /var/ossec/etc/shared/<groupe>/agent.conf.bak-$(date -u +%Y%m%dT%H%M%SZ)`.
2. Coller le contenu de `agent.conf.fragment.xml` **à l'intérieur** du bloc
   `<agent_config name="mediane-prod">` existant, après `</syscheck>`. Ne remplacer
   ni le `<syscheck>` ni rien d'autre. N'ajouter aucun `<active-response>`.
3. Vérifier : `/var/ossec/bin/verify-agent-conf -f /var/ossec/etc/shared/<groupe>/agent.conf`.
4. Le manager pousse la configuration à l'agent. Côté VPS, vérifier dans
   `/var/ossec/logs/ossec.log` les lignes
   `Analyzing file: '/var/log/mediane/api/security.jsonl'` et `…/caddy/access.jsonl`.
   L'agent ne doit être redémarré que dans une fenêtre prévue à cet effet.

Prérequis côté VPS : `sudo deploy/siem/prepare-host.sh`, puis `SIEM_ENABLED=true`
(voir `docs/SIEM_DEPLOYMENT.md`). Tant que les fichiers n'existent pas, logcollector
journalise un avertissement et réessaie.

## 3. Champs utiles pour les règles

Événements API (décodeur JSON natif, champs `data.*` dans l'alerte) :

| Champ | Usage |
| --- | --- |
| `schema` | toujours `mediane.security/1`. À mettre en condition de **chaque** règle |
| `event.action` | identifiant stable de l'événement (catalogue) |
| `event.category` | `security`, `account`, `access`, `rate_limit`, `device`, `family`, `safety`, `system`, `iot`, `privacy` |
| `event.outcome` | `success` / `failure` |
| `event.severity` | `info`, `low`, `medium`, `high`, `critical` (sévérité applicative) |
| `event.reason` | cause d'un échec, en minuscules (catalogue) |
| `source.ip` | IP client réelle (Express `trust proxy` = 1 derrière Caddy) |
| `actor.type`, `actor.id` | `USER`, `DEVICE`, `SYSTEM`, `CLI`, `ANONYMOUS` (+ UUID pour `USER` et `DEVICE`) |
| `target.type`, `target.id` | objet visé (UUID) |
| `device.id`, `device.credential` | unité ou voiture authentifiée (IoT) |
| `http.method`, `http.route`, `http.status` | route paramétrée, jamais l'URL brute |
| `data.category`, `data.scope`, `data.count` | accès aux données sensibles (`privacy.*`) |
| `request_id` | corrélation avec les journaux applicatifs (Loki) |

Accès Caddy : `request.client_ip`, `request.method`, `request.uri`, `status`,
`logger` (`http.log.access.siem`), `level` (`error` pour une réponse 5xx).

Correspondance de sévérité proposée (niveau de règle Wazuh) :
`info` → 3, `low` → 5, `medium` → 8, `high` → 12, `critical` → 14.

## 4. Échantillons et détection attendue

Les identifiants sont synthétiques (`01a23c00-…`). Les IP viennent des plages
de documentation RFC 5737 (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`)
et les horodatages sont fixes (3 décembre 2026, à partir de 10:00 UTC).
Les numéros de règle sont une proposition dans la plage locale 100000–120000.

### `samples/iam.jsonl` (13 lignes)

| Ligne | `event.action` | Attendu |
| --- | --- | --- |
| 1 | `security.login_succeeded` (mobile) | niveau 3, sert de base à la corrélation « succès après échecs » |
| 2–4 | `security.login_failed` (`invalid_password`, `unknown_account`, `account_locked`) | niveau 5 chacun ; corrélation `frequency` ≥ 5 en 120 s par `source.ip` → niveau 10 (force brute) |
| 5 | `security.mfa_verification_failed` | niveau 8 |
| 6 | `security.mfa_recovery_code_used` | niveau 8 |
| 7 | `security.refresh_token_reuse_detected` | niveau 12 (vol de session probable) |
| 8–9 | `security.mfa_disabled`, `security.mfa_reset_by_admin` | niveau 8 |
| 10–11 | `security.password_changed`, `security.all_sessions_revoked` | niveau 5 |
| 12 | `account.user_hard_deleted` | niveau 8 |
| 13 | `system.admin_bootstrapped` | niveau 12 (création d'un administrateur hors interface) |

### `samples/iot.jsonl` (10 lignes)

| Ligne | `event.action` / `event.reason` | Attendu |
| --- | --- | --- |
| 1–4 | `iot.auth_failed` : `malformed`, `stale_timestamp`, `unknown_device`, `invalid_signature` | niveau 8 ; ≥ 10 en 60 s par `source.ip` → niveau 10 |
| 5 | `iot.replay_detected` (`nonce_replayed`) | niveau 12 |
| 6 | `iot.insecure_transport` | niveau 8 |
| 7 | `iot.address_locked_out` | niveau 8 |
| 8 | `iot.quota_exceeded` | niveau 5 |
| 9–10 | `device.device_secret_rotated`, `device.device_revoked` | niveau 8 (changement d'identité d'un équipement) |

### `samples/http.jsonl` (4 lignes)

| Ligne | `event.action` | Attendu |
| --- | --- | --- |
| 1 | `http.access_denied` (403) | niveau 5 ; ≥ 10 en 300 s par `actor.id` → niveau 10 (énumération de droits) |
| 2 | `http.csrf_rejected` | niveau 8 |
| 3–4 | `http.rate_limited` (429) | niveau 5 |

### `samples/privacy.jsonl` (9 lignes)

| Ligne | Cas | Attendu |
| --- | --- | --- |
| 1–3 | lecture `self` / `family` | niveau 3 (traçabilité RGPD, pas d'alerte) |
| 4 | lecture `incident` en `admin` | niveau 5 (accès d'un administrateur à une donnée de santé) |
| 5 | liste `user_record` en `admin`, `count` 100 | niveau 5 ; `data.count` ≥ 100 ou fréquence élevée → niveau 10 (extraction massive) |
| 6 | lecture refusée, `incident_not_found` (404) | niveau 5 ; ≥ 5 en 300 s par `actor.id` → niveau 10 (IDOR) |
| 7–8 | écriture (`device`, `self`) | niveau 3 |
| 9 | `privacy.medical_data_purged` (`SYSTEM`, `count` 1250) | niveau 3 (preuve de rétention) |

### `samples/negative.jsonl` (5 lignes) : aucune alerte au-dessus du niveau 3

| Ligne | Cas | Pourquoi aucune alerte |
| --- | --- | --- |
| 1 | lecture de son propre profil | activité normale |
| 2 | connexion web d'un administrateur réussie | activité normale (niveau 3 au plus) |
| 3 | `account.profile_updated` | activité normale |
| 4 | `schema` = `mediane.security/0` | une règle qui ne teste pas `schema` déclencherait à tort |
| 5 | ligne Pino (stdout), sans `schema` | ne doit jamais être décodée comme événement de sécurité |

### `samples/caddy.jsonl` (17 lignes)

Ces lignes reprennent la structure réelle d'une sortie de Caddy 2.11.7 avec
`deploy/caddy/siem-access-log.caddy` : même ordre de clés, mêmes types, en-têtes
supprimés. Seules les adresses, ports, durées et tailles sont des valeurs de
documentation.

| Ligne | Cas | Attendu |
| --- | --- | --- |
| 1–2 | trafic normal (200) | **négatif** : aucune alerte |
| 3–8 | 6 × `POST /api/v1/auth/login` → 401, même IP | niveau 5 chacun ; ≥ 6 en 60 s → niveau 10, à corréler avec `security.login_failed` |
| 9 | même IP → 429 | niveau 6 (limiteur atteint) |
| 10–13 | `/.env`, `/.git/config`, `/wp-login.php`, `/actuator/env` → 404 | niveau 6 (chemin de scanner connu) ; ≥ 4 en 60 s → niveau 10 |
| 14 | `/api/v1/families/invites/:code` → 404 | niveau 5 ; en rafale → niveau 10 (devinette de codes d'invitation) |
| 15 | `/api/v1/admin/users` → 403 | niveau 5 |
| 16 | `POST /api/v1/device/events` → 401 | niveau 5, à corréler avec `iot.auth_failed` |
| 17 | 502, `level` = `error` | niveau 7 (API indisponible derrière Caddy) |

## 5. Tester les règles sur la VM SOC

```bash
# Une ligne à la fois : décodage (phase 2) puis règle déclenchée (phase 3).
/var/ossec/bin/wazuh-logtest
# coller une ligne de samples/iam.jsonl, puis vérifier :
#   **Phase 2: decoder: 'json'
#   **Phase 3: id: '1002xx' level: 'N'

# Lot complet, en sortie brute (wazuh-logtest lit l'entrée standard) :
cat samples/iam.jsonl | /var/ossec/bin/wazuh-logtest -q 2>&1 | grep -E "id:|level:"
```

Critères d'acceptation : chaque ligne positive déclenche la règle prévue ci-dessus,
et aucune ligne de `negative.jsonl` ni les lignes 1 et 2 de `caddy.jsonl` ne dépasse
le niveau 3. Le test de fréquence (`frequency`/`timeframe`) se valide en rejouant
les lignes 2 à 4 de `iam.jsonl` plusieurs fois de suite dans la même session
`wazuh-logtest`.
