#!/usr/bin/env bash
# Backs up and restores the Compose deployment in the folder holding this script.
set -euo pipefail
umask 077

usage() {
  cat >&2 <<'EOF'
Usage:
  backup.sh create [file]          Save a backup while the server runs
  backup.sh restore <file>         Verify a backup and change nothing
  backup.sh restore <file> --yes   Stop the server, save its data, restore, and start
KEEP_BACKUPS (default 14) limits the dated backups kept in ./backups.
EOF
  exit 2
}
die() { echo "backup: $*" >&2; exit 1; }

cmd=${1:-}
file=${2:+$(realpath -m -- "$2")}
flag=${3:-}
case "$cmd:$#:$flag" in
  create:1: | create:2: | restore:2: | restore:3:--yes) ;;
  *) usage ;;
esac
cd "$(dirname "$0")"

# A container of its own, so a backup never takes memory from the server's cap.
tool() { docker compose run --rm --no-deps -T zolvery zolvery-backup "$@"; }
stamp() { date -u +%Y%m%d-%H%M%S; }

part=
trap '[ -z "$part" ] || rm -f "$part"' EXIT
save() {
  mkdir -p "$(dirname "$1")"
  part="$1.part"
  if ! tool create </dev/null >"$part"; then
    rm -f "$part"
    part=
    return 1
  fi
  mv "$part" "$1"
  part=
  echo "Saved $1"
}

exec 9>.backup.lock
flock -n 9 || die "another backup or restore is running"

if [ "$cmd" = create ]; then
  save "${file:-backups/zolvery-$(stamp).tar.gz}" || die "the backup failed"
  if [ -z "$file" ]; then
    find backups -maxdepth 1 -name 'zolvery-*.tar.gz' | sort -r |
      tail -n +"$((${KEEP_BACKUPS:-14} + 1))" | xargs -r rm -f --
  fi
  exit 0
fi

[ -f "$file" ] || die "$file not found"
if [ -z "$flag" ]; then
  tool restore <"$file"
  exit 0
fi

# Refuse a bad archive before stopping anything.
log=$(tool restore <"$file" 2>&1) || die "$log"
running=$(docker compose ps -q --status running zolvery)
docker compose stop zolvery
if ! save "backups/before-restore-$(stamp).tar.gz"; then
  if [ -n "$running" ]; then
    docker compose start zolvery
    die "could not save the current data, so nothing was restored"
  fi
  echo "backup: there was no current data to save" >&2
fi
tool restore --yes <"$file" || die "the restore failed. The server is stopped"
docker compose up -d --wait zolvery
