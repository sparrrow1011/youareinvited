#!/bin/sh
# Database backups for the live server. How to set up and restore: docs/BACKUPS.md
#   backup.sh now    one backup, straight away (the deploy runs this before migrating)
#   backup.sh send   copy the newest backup to S3, if it isn't there yet
#   backup.sh loop   both, once a day (the `backup` service)
#   backup.sh check  is there a recent backup, and a recent copy in S3 if that is set up?
set -eu
umask 077
DIR=/backups
KEEP_DAYS=14  # aws-setup.sh deletes the S3 copies after the same time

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
  find "$DIR" -name 'db-*' -mtime +"$((KEEP_DAYS - 1))" -delete
}

# Only the newest: an older one would be kept in S3 for longer than KEEP_DAYS.
# "$file.sent" marks a backup that is in S3.
send() {
  [ -n "${BACKUP_S3_BUCKET:-}" ] || return 0
  file=$(find "$DIR" -name 'db-*.dump' | sort | tail -n 1)
  [ -n "$file" ] && [ ! -e "$file.sent" ] || return 0
  sum=$(sha256sum "$file" | cut -d' ' -f1 | xxd -r -p | base64)
  url="${BACKUP_S3_URL:-https://$BACKUP_S3_BUCKET.s3.$BACKUP_S3_REGION.amazonaws.com}/$(basename "$file")"
  answer=$(mktemp)
  # The key goes in on stdin, so it never shows in the process list. S3 checks the
  # file against the checksum. If-None-Match: the key may add files, not replace them.
  status=$(printf 'user = "%s:%s"\n' "$BACKUP_S3_ACCESS_KEY_ID" "$BACKUP_S3_SECRET_ACCESS_KEY" |
    curl --config - --silent --show-error --connect-timeout 20 --max-time 600 \
      --aws-sigv4 "aws:amz:$BACKUP_S3_REGION:s3" --upload-file "$file" \
      --header "x-amz-checksum-sha256: $sum" --header 'If-None-Match: *' \
      --output "$answer" --write-out '%{http_code}' "$url") || true
  reason=$(sed -n 's/.*<Code>\([^<]*\)<.*/\1/p' "$answer")
  rm -f "$answer"
  case "$status" in
    200 | 412)  # 412: it is there already
      touch "$file.sent"
      echo "Copied $(basename "$file") to S3" ;;
    *)
      echo "COPY TO S3 FAILED: ${status:-no answer} $reason" >&2
      return 1 ;;
  esac
}

recent() { find "$DIR" -name "$1" -mmin -"$2" | grep -q .; }

case "${1:-}" in
  now) now ;;
  send) send ;;
  check) recent 'db-*.dump' 1560 && { [ -z "${BACKUP_S3_BUCKET:-}" ] || recent 'db-*.dump.sent' 1560; } ;;
  loop)
    while true; do
      # A fresh process each time, so a new version of this file is picked up.
      recent 'db-*.dump' 1435 || sh "$0" now || true
      sh "$0" send || true
      sleep 300
    done ;;
  *) echo "usage: backup.sh now|send|loop|check" >&2; exit 2 ;;
esac
