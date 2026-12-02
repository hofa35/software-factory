#!/usr/bin/env bash
# Entfernt den Messfühler wieder vollständig (Container und Ordner). Sonst wird nichts angefasst.
set -euo pipefail
docker rm -f sf-monitor >/dev/null 2>&1 || true
rm -rf /etc/software-factory-monitor
echo "Messfühler entfernt."
