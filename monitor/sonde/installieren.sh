#!/usr/bin/env bash
# Richtet den Messfühler für den Server-Monitor ein.
# Ändert nichts am Bestellsystem (n8n, Traefik) und nichts an der Factory.
# Legt nur an: Ordner /etc/software-factory-monitor und den Container "sf-monitor" (Port 4011).
set -euo pipefail
PORT=4011
CONF=/etc/software-factory-monitor
HIER="$(cd "$(dirname "$0")" && pwd)"

if [ "$(id -u)" != "0" ]; then echo "Bitte als root ausführen."; exit 1; fi
if ss -ltn | grep -q ":$PORT "; then
  if ! docker ps --format '{{.Names}}' | grep -qx sf-monitor; then echo "Port $PORT ist schon belegt. Abbruch, nichts geändert."; exit 1; fi
fi

mkdir -p "$CONF"
chmod 700 "$CONF"
if [ ! -s "$CONF/token" ]; then
  openssl rand -hex 12 > "$CONF/token"
fi
if [ ! -s "$CONF/cert.pem" ]; then
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 3650 \
    -subj "/CN=server-monitor" -keyout "$CONF/key.pem" -out "$CONF/cert.pem" 2>/dev/null
fi
chmod 600 "$CONF"/*
# Der Container läuft als Nutzer "node" (1000); er muss Schlüssel und Zertifikat lesen dürfen.
chown -R 1000:1000 "$CONF"
mkdir -p /var/lib/software-factory/jobs

docker rm -f sf-monitor >/dev/null 2>&1 || true
DOCKER_GID="$(stat -c %g /var/run/docker.sock)"
docker run -d --name sf-monitor --restart unless-stopped \
  --memory 96m --cpus 0.25 --pids-limit 64 --read-only \
  --user 1000:1000 --group-add "$DOCKER_GID" \
  -v /var/run/docker.sock:/var/run/docker.sock:ro \
  -v /var/lib/software-factory/jobs:/jobs:ro \
  -v "$HIER":/app:ro \
  -v "$CONF":/conf:ro \
  -p "$PORT:4011" \
  node:22-alpine node /app/sonde.mjs >/dev/null

sleep 3
if ! docker ps --format '{{.Names}}' | grep -qx sf-monitor; then
  echo "Der Messfühler startet nicht. Ausgabe:"; docker logs sf-monitor 2>&1 | tail -20; exit 1
fi

IP="$(hostname -I | awk '{print $1}')"
echo
echo "Fertig. Der Messfühler läuft."
echo "Trage diese zwei Angaben im Server-Monitor auf deinem PC ein:"
echo
echo "   Adresse:    $IP"
echo "   Schlüssel:  $(cat "$CONF/token")"
echo
