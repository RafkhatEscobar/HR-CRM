#!/usr/bin/env bash
set -euo pipefail
hr_home="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$hr_home"
export NEXT_PUBLIC_HR_BASE_PATH="${NEXT_PUBLIC_HR_BASE_PATH:-/hhvoronka}"
export NEXT_TELEMETRY_DISABLED=1
hr_node="$hr_home/runtime/linux-x64/bin/node"
if [ "$(uname -m)" = x86_64 ] && [ -f "$hr_node" ]; then
  if [ ! -x "$hr_node" ]; then chmod u+x "$hr_node"; fi
else
  hr_node="$(command -v node || true)"
  if [ -z "$hr_node" ]; then printf '%s\n' 'Install Node.js 24+ for this architecture and its native npm dependencies.' >&2; exit 1; fi
fi

case "${1:-start}" in
  build)
    exec "$hr_node" "$hr_home/node_modules/next/dist/bin/next" build --webpack
    ;;
  setup-admin)
    exec "$hr_node" "$hr_home/deploy/linux/setup-admin.mjs"
    ;;
  check-admin)
    exec "$hr_node" "$hr_home/deploy/linux/setup-admin.mjs" --check
    ;;
  start)
    exec "$hr_node" "$hr_home/scripts/start-home.mjs"
    ;;
  *)
    printf '%s\n' 'Usage: bash start-linux.sh [build|start|setup-admin|check-admin]' >&2
    exit 2
    ;;
esac
