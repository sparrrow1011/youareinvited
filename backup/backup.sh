#!/bin/sh
# Database backups for the live server. How to restore: docs/BACKUPS.md
#   backup.sh now    one backup, straight away (the deploy runs this before migrating)
#   backup.sh loop   one whenever the newest is a day old (the `backup` service)
set -eu
umask 077
DIR=/backups
KEEP_DAYS=14

now() {
  chmod 700 "$DIR"
  file="$DIR/db-$(date -u +%Y%m%d-%H%M%S).dump"
  # Only a complete, readable file gets the final name.
  if pg_dump --format=custom --file="$file.partial" && pg_restore --list "$file.partial" >/dev/null; then
    mv "$file.partial" "$file"
    echo "Saved $file ($(wc -c <"$file") bytes)"
  else
    rm -f "$file.partial"
    echo "BACKUP FAILED" >&2
    return 1
  fi
  # Old ones go only after a new one is safely saved.
  find "$DIR" -name 'db-*.dump' -mtime +"$((KEEP_DAYS - 1))" -delete
}

case "${1:-}" in
  now) now ;;
  loop)
    while true; do
      # A fresh process each time, so a new version of this file is picked up.
      find "$DIR" -name 'db-*.dump' -mmin -1435 | grep -q . || sh "$0" now || true
      sleep 300
    done ;;
  *) echo "usage: backup.sh now|loop" >&2; exit 2 ;;
esac
