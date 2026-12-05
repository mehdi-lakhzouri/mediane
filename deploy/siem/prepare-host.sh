#!/usr/bin/env bash
# Prepares the VPS host for the SIEM log files (compose.siem.yaml). Run once
# with sudo before the first deployment with SIEM_ENABLED=true, then again
# after changing logrotate-siem.conf. Idempotent; it touches nothing else:
# no container, no Wazuh configuration, no Docker or SSH setting.
#
#   /var/log/mediane                     root:root    0755
#   /var/log/mediane/api                 root:65532   0750  (API appends only)
#   /var/log/mediane/api/security.jsonl  65532:65532  0640
#   /var/log/mediane/caddy               root:root    0750  (Caddy writes and rolls)
#   /etc/mediane/logrotate-siem.conf     root:root    0644
#   mediane-siem-logrotate.{service,timer}  hourly, own state file
#   /var/log/mediane/.siem-prepared      marker checked by deploy.sh
#
# The Wazuh agent (root) reads both directories; nobody else can.
set -Eeuo pipefail

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo." >&2; exit 2; }
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
API_UID=65532 # distroless "nonroot", USER in backend/Dockerfile
BASE=/var/log/mediane
STATE=/var/lib/mediane/logrotate-siem.state

command -v logrotate >/dev/null || { echo "logrotate is not installed." >&2; exit 2; }

install -d -o root -g root -m 0755 "$BASE"
install -d -o root -g "$API_UID" -m 0750 "$BASE/api"
install -d -o root -g root -m 0750 "$BASE/caddy"
# The API cannot create files in its directory: the file must exist.
if [ ! -e "$BASE/api/security.jsonl" ]; then
  install -o "$API_UID" -g "$API_UID" -m 0640 /dev/null "$BASE/api/security.jsonl"
fi
chown "$API_UID:$API_UID" "$BASE/api/security.jsonl"
chmod 0640 "$BASE/api/security.jsonl"

install -d -o root -g root -m 0755 /etc/mediane
install -d -o root -g root -m 0750 /var/lib/mediane
install -o root -g root -m 0644 "$HERE/logrotate-siem.conf" /etc/mediane/logrotate-siem.conf

cat > /etc/systemd/system/mediane-siem-logrotate.service <<EOF
[Unit]
Description=Rotate the Mediane SIEM security log

[Service]
Type=oneshot
ExecStart=/usr/sbin/logrotate --state $STATE /etc/mediane/logrotate-siem.conf
Nice=10
IOSchedulingClass=idle
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=$BASE/api /var/lib/mediane
ProtectHome=true
NoNewPrivileges=true
EOF

cat > /etc/systemd/system/mediane-siem-logrotate.timer <<'EOF'
[Unit]
Description=Hourly rotation check of the Mediane SIEM security log

[Timer]
OnCalendar=hourly
RandomizedDelaySec=5min
Persistent=true

[Install]
WantedBy=timers.target
EOF

# Dry run: fails here, not at 3 a.m., if the configuration is wrong.
if ! check="$(logrotate --debug --state "$STATE" /etc/mediane/logrotate-siem.conf 2>&1)"; then
  printf '%s\n' "$check" >&2
  exit 1
fi
systemctl daemon-reload
systemctl enable --now mediane-siem-logrotate.timer >/dev/null

# Readable by the deploying user, who cannot list the 0750 directories:
# deploy.sh checks it before starting with SIEM_ENABLED=true.
printf 'prepared %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$BASE/.siem-prepared"
chmod 0644 "$BASE/.siem-prepared"

stat -c '%A %U:%G %n' "$BASE" "$BASE/api" "$BASE/api/security.jsonl" "$BASE/caddy"
systemctl list-timers mediane-siem-logrotate.timer --no-pager | head -n 2
echo "Host ready. Set SIEM_ENABLED=true in deploy/.env, then run deploy.sh."
