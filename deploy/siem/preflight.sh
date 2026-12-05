#!/usr/bin/env bash
# Read-only pre-deployment check of the VPS for the SIEM rollout (PR 1 + 2).
# Changes nothing: no file written, no service or container touched. Prints
# no secret: from deploy/.env only the non-secret switches below are shown.
#
#   set -o pipefail   # without it, "| tee" returns tee's status and hides a FAIL
#   sudo bash deploy/siem/preflight.sh [/opt/mediane] 2>&1 | tee ~/preflight-$(date -u +%Y%m%dT%H%M%SZ).txt
#   echo "preflight exit=${PIPESTATUS[0]}"   # 0 = no FAIL, 1 = at least one FAIL, 2 = not root
#
# Each line starts with OK, WARN, FAIL or INFO; the last line counts them.
# The only commands run inside containers are read-only (getuid, an HTTP GET
# to Prometheus' query API).
set -uo pipefail
ROOT="${1:-/opt/mediane}"
DEPLOY="$ROOT/deploy"
ok=0 warn=0 fail=0
OK() { printf 'OK    %s\n' "$*"; ok=$((ok + 1)); }
WARN() { printf 'WARN  %s\n' "$*"; warn=$((warn + 1)); }
FAIL() { printf 'FAIL  %s\n' "$*"; fail=$((fail + 1)); }
section() { printf '\n== %s\n' "$*"; }
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo (reads /var/ossec, authorized_keys, journals)." >&2; exit 2; }

env_value() { sed -n "s/^$1=//p" "$DEPLOY/.env" 2>/dev/null | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }

section "Host"
printf 'INFO  %s, kernel %s (report only: no kernel change in this rollout)\n' "$(. /etc/os-release && echo "$PRETTY_NAME")" "$(uname -r)"
avail=$(df -BM --output=avail / | tail -1 | tr -dc 0-9)
pct=$(df --output=pcent / | tail -1 | tr -dc 0-9)
if [ "$avail" -ge 2048 ] && [ "$pct" -le 80 ]; then OK "root filesystem: ${avail} MB free (${pct}% used), need >= 2048 MB and <= 80%"; else FAIL "root filesystem: ${avail} MB free (${pct}% used), need >= 2048 MB and <= 80%"; fi
ipct=$(df --output=ipcent / | tail -1 | tr -dc 0-9)
[ "$ipct" -le 80 ] && OK "inodes: ${ipct}% used" || WARN "inodes: ${ipct}% used"
command -v logrotate >/dev/null && OK "logrotate: $(logrotate --version 2>&1 | head -1)" || FAIL "logrotate is not installed"
systemctl is-system-running >/dev/null 2>&1; printf 'INFO  systemd state: %s\n' "$(systemctl is-system-running 2>/dev/null)"
if getent passwd 65532 >/dev/null || getent group 65532 >/dev/null; then
  WARN "uid/gid 65532 exists on the host ($(getent passwd 65532 | cut -d: -f1) $(getent group 65532 | cut -d: -f1)): that account could read the API security log"
else
  OK "uid/gid 65532 unused on the host (only the API container uses it)"
fi

section "Checkout and configuration ($DEPLOY)"
if git -C "$ROOT" rev-parse HEAD >/dev/null 2>&1; then
  printf 'INFO  checkout: %s (%s), remote %s\n' "$(git -C "$ROOT" rev-parse --short HEAD)" "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" "$(git -C "$ROOT" remote get-url origin 2>/dev/null | sed 's#https://[^@]*@#https://#')"
  dirty=$(git -C "$ROOT" status --porcelain --untracked-files=no | wc -l)
  [ "$dirty" -eq 0 ] && OK "no local change to tracked files" || WARN "$dirty tracked file(s) changed locally: git -C $ROOT status"
else
  FAIL "$ROOT is not a git checkout"
fi
if [ -f "$DEPLOY/.env" ]; then
  mode=$(stat -c %a "$DEPLOY/.env")
  [ "$mode" = 600 ] && OK "deploy/.env mode 600" || WARN "deploy/.env mode $mode (deploy.sh sets 600)"
  for key in DATABASE_MODE OBSERVABILITY_ENABLED SIEM_ENABLED TRUST_PROXY NODE_ENV API_DOMAIN; do
    printf 'INFO  %s=%s\n' "$key" "$(env_value "$key")"
  done
  tp=$(env_value TRUST_PROXY); [ "${tp:-0}" = 1 ] && OK "TRUST_PROXY=1 (one hop: Caddy)" || FAIL "TRUST_PROXY must be 1 behind Caddy (is '${tp}')"
  [ -z "$(env_value SECURITY_LOG_FILE)" ] && OK "SECURITY_LOG_FILE not set in .env (compose.siem.yaml sets it)" || WARN "SECURITY_LOG_FILE is set in .env: remove it, compose.siem.yaml owns it"
  printf 'INFO  BACKEND_IMAGE tag: %s\n' "$(env_value BACKEND_IMAGE | sed 's/.*://')"
else
  FAIL "$DEPLOY/.env is missing"
fi

section "Docker"
printf 'INFO  %s, compose %s\n' "$(docker version --format 'engine {{.Server.Version}}' 2>/dev/null)" "$(docker compose version --short 2>/dev/null)"
docker info --format '{{.LiveRestoreEnabled}}' 2>/dev/null | grep -q true && printf 'INFO  live-restore: on\n' || printf 'INFO  live-restore: off (a daemon restart restarts every container)\n'
# Process substitution, not a pipe: the loop runs in this shell, so its FAIL
# lines count in the exit status.
while IFS='|' read -r n s i; do
  case "$s" in
    *unhealthy* | *Restarting*) FAIL "$n: $s" ;;
    *) OK "$(printf '%-36s %-28s %s' "$n" "$s" "${i##*/}")" ;;
  esac
done < <(docker ps --filter label=com.docker.compose.project=cabinguard --format '{{.Names}}|{{.Status}}|{{.Image}}' 2>/dev/null)
for c in cabinguard-api-1 cabinguard-caddy-1; do
  docker inspect "$c" >/dev/null 2>&1 || { FAIL "$c is not running"; continue; }
  [ "$(docker inspect -f '{{.HostConfig.LogConfig.Type}}' "$c")" = local ] && OK "$c logs to the Docker local driver (Alloy/Loki)" || WARN "$c log driver is not local"
done
uid=$(docker exec cabinguard-api-1 /nodejs/bin/node -e 'console.log(process.getuid())' 2>/dev/null)
[ "$uid" = 65532 ] && OK "API process runs as uid 65532" || WARN "API uid: '${uid}' (expected 65532)"
grep -q '"userland-proxy": *false' /etc/docker/daemon.json 2>/dev/null && printf 'INFO  userland-proxy disabled\n' || printf 'INFO  userland-proxy enabled (default): IPv6 clients may appear as the bridge gateway\n'

section "Client addresses seen by Caddy (last 24 h, counts only)"
read -r private public < <(docker logs --since 24h cabinguard-caddy-1 2>&1 | grep -o '"client_ip":"[^"]*"' | cut -d'"' -f4 |
  awk '/^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.|127\.|::1|fd|fe80)/{p++; next} {q++} END{print p+0, q+0}')
printf 'INFO  private/bridge: %s, public: %s\n' "${private:-0}" "${public:-0}"
if [ "${public:-0}" -eq 0 ] && [ "${private:-0}" -gt 0 ]; then
  WARN "no public client address: Caddy sees the Docker gateway, source.ip would be useless"
fi

section "SIEM host preparation (expected absent before step 1)"
for p in /var/log/mediane /var/log/mediane/api /var/log/mediane/caddy /var/log/mediane/api/security.jsonl /var/log/mediane/.siem-prepared /etc/mediane/logrotate-siem.conf; do
  [ -e "$p" ] && printf 'INFO  present: %s %s\n' "$(stat -c '%a %U:%G' "$p")" "$p" || printf 'INFO  absent:  %s\n' "$p"
done
systemctl list-timers mediane-siem-logrotate.timer --no-pager 2>/dev/null | grep -q mediane && printf 'INFO  logrotate timer installed\n' || printf 'INFO  logrotate timer not installed\n'

section "Wazuh agent (read only: FIM and Active Response are not touched)"
if systemctl is-active --quiet wazuh-agent; then OK "wazuh-agent active ($(/var/ossec/bin/wazuh-control info 2>/dev/null | sed -n 's/^WAZUH_VERSION="\(.*\)"/\1/p'))"; else FAIL "wazuh-agent is not active"; fi
grep -q 'status=connected\|"status":"connected"' /var/ossec/var/run/wazuh-agentd.state 2>/dev/null && OK "agent connected to the manager" || WARN "agent state: $(grep -o 'status=[a-z]*' /var/ossec/var/run/wazuh-agentd.state 2>/dev/null)"
n=$(grep -c 'mediane_stream' /var/ossec/etc/shared/agent.conf 2>/dev/null); printf 'INFO  mediane_stream localfile blocks already pushed by the manager: %s\n' "${n:-0}"
grep -A3 '<active-response>' /var/ossec/etc/ossec.conf 2>/dev/null | grep -q '<disabled>yes</disabled>' && OK "Active Response disabled in ossec.conf" || WARN "check Active Response in ossec.conf"

section "SSH keys"
for home in /root /home/*; do
  f="$home/.ssh/authorized_keys"; [ -f "$f" ] || continue
  printf 'INFO  %s: %s key(s)\n' "$f" "$(grep -cvE '^\s*(#|$)' "$f")"
  ssh-keygen -lf "$f" 2>/dev/null | awk '{printf "INFO    %s %s %s\n", $2, $4, $3}'
done
sshd -T 2>/dev/null | grep -E '^(passwordauthentication|pubkeyauthentication|permitrootlogin|kbdinteractiveauthentication) ' | sed 's/^/INFO  sshd /'
printf 'INFO  key fingerprints that logged in, last 30 days:\n'
journalctl -u ssh -u sshd --since '-30 days' --no-pager 2>/dev/null | grep -o 'Accepted publickey for [^ ]* from [^ ]* port [0-9]* ssh2: [A-Z0-9-]* SHA256:[A-Za-z0-9+/]*' |
  awk '{print $4, $NF}' | sort | uniq -c | sed 's/^/INFO    /'

section "Observability"
if docker inspect cabinguard-prometheus-1 >/dev/null 2>&1; then
  docker exec cabinguard-prometheus-1 wget -qO- 'http://127.0.0.1:9090/api/v1/alerts' 2>/dev/null | grep -o '"alertname":"[^"]*"' | sort | uniq -c | sed 's/^/INFO  firing or pending: /'
  docker exec cabinguard-prometheus-1 wget -qO- 'http://127.0.0.1:9090/api/v1/query?query=up' 2>/dev/null | grep -o '"job":"[^"]*"[^}]*}[^]]*"[01]"\]' | sed -E 's/.*"job":"([^"]*)".*"([01])"\]/\1=\2/' | sort -u | tr '\n' ' ' | sed 's/^/INFO  up: /'; echo
else
  WARN "Prometheus is not running (OBSERVABILITY_ENABLED?)"
fi

printf '\nSUMMARY ok=%d warn=%d fail=%d\n' "$ok" "$warn" "$fail"
[ "$fail" -eq 0 ]
