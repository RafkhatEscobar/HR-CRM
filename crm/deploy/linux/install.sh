#!/usr/bin/env bash
set -euo pipefail

hr_root="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)"
if [ "$EUID" -ne 0 ] || [ "$hr_root" != /opt/hhvoronka ]; then
  printf '%s\n' 'Разместите CRM в /opt/hhvoronka и запустите sudo bash deploy/linux/install.sh.' >&2
  exit 1
fi
if [ ! -f "$hr_root/.next/BUILD_ID" ]; then
  printf '%s\n' 'Сначала соберите CRM: bash start-linux.sh build' >&2
  exit 1
fi
if [ -f "$hr_root/runtime/linux-x64/bin/node" ]; then
  chmod 0755 "$hr_root/runtime/linux-x64/bin/node"
fi
if ! id hhvoronka >/dev/null 2>&1; then
  useradd --system --user-group --home-dir /var/lib/hhvoronka --shell /usr/sbin/nologin hhvoronka
fi
hr_state=/var/lib/hhvoronka
hr_database="$hr_state/hr.sqlite"
if [ -L "$hr_state" ] || [ -L "$hr_database" ]; then
  printf '%s\n' 'Каталог данных и база CRM должны быть обычными файлами и каталогами.' >&2
  exit 1
fi
install -d -m 0700 -o hhvoronka -g hhvoronka "$hr_state"
if [ ! -e "$hr_database" ] && [ -f "$hr_root/data/hr.sqlite" ]; then
  if [ -s "$hr_root/data/hr.sqlite-wal" ]; then
    printf '%s\n' 'База в поставке имеет WAL. Подготовьте согласованную резервную копию SQLite.' >&2
    exit 1
  fi
  hr_import="$(mktemp "$hr_state/.hr.sqlite.XXXXXX")"
  trap 'rm -f -- "$hr_import"' EXIT
  install -m 0600 -o hhvoronka -g hhvoronka "$hr_root/data/hr.sqlite" "$hr_import"
  if [ -d "$hr_root/data/break-audio" ]; then
    if [ -L "$hr_state/break-audio" ]; then
      printf '%s\n' 'Каталог звуков CRM должен быть обычным каталогом.' >&2
      exit 1
    fi
    install -d -m 0700 -o hhvoronka -g hhvoronka "$hr_state/break-audio"
    while IFS= read -r -d '' hr_audio; do
      hr_target="$hr_state/break-audio/$(basename -- "$hr_audio")"
      if [ ! -e "$hr_target" ] && [ ! -L "$hr_target" ]; then
        install -m 0600 -o hhvoronka -g hhvoronka "$hr_audio" "$hr_target"
      fi
    done < <(find "$hr_root/data/break-audio" -maxdepth 1 -type f -name '*.audio' -print0)
  fi
  mv -n -- "$hr_import" "$hr_database"
  rm -f -- "$hr_import"
  trap - EXIT
fi
runuser -u hhvoronka -- env HR_DB_PATH="$hr_database" /bin/bash "$hr_root/start-linux.sh" setup-admin
install -m 0644 "$hr_root/deploy/linux/hhvoronka.service" /etc/systemd/system/hhvoronka.service
systemctl daemon-reload
printf '%s\n' 'Служба установлена. Для запуска: sudo systemctl enable --now hhvoronka'
