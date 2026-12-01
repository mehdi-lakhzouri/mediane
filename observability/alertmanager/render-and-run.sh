#!/bin/sh
# Renders alertmanager.yml.tmpl with the container environment, then starts
# Alertmanager, using the busybox sh and awk shipped in the image. A missing
# variable stops the container instead of sending alerts to an empty address.
set -eu

template=/etc/alertmanager/alertmanager.yml.tmpl
config=/tmp/alertmanager.yml

for name in ALERT_SMTP_SMARTHOST ALERT_SMTP_FROM ALERT_SMTP_REQUIRE_TLS ALERT_EMAIL_TO ENVIRONMENT; do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then
    echo "render-and-run: $name must be set" >&2
    exit 64
  fi
done

awk '{
  line = $0
  out = ""
  while (match(line, /\$\{[A-Z_][A-Z0-9_]*\}/)) {
    name = substr(line, RSTART + 2, RLENGTH - 3)
    out = out substr(line, 1, RSTART - 1) ENVIRON[name]
    line = substr(line, RSTART + RLENGTH)
  }
  print out line
}' "$template" > "$config"

# --check: validate the rendered configuration instead of starting (CI).
if [ "${1:-}" = "--check" ]; then
  exec /bin/amtool check-config "$config"
fi

exec /bin/alertmanager \
  --config.file="$config" \
  --storage.path=/alertmanager \
  --web.listen-address=:9093 \
  --cluster.listen-address= \
  "$@"
