#!/bin/bash
# Asks for the S3 backup details, tries them with a real copy, and saves them in
# .env only if that works. Run on the server; see docs/BACKUPS.md.
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE=(docker compose -p youareinvited -f docker-compose.prod.yml)

ask() {  # name, question, allowed pattern, "hidden" for secrets
  local value
  if [ "${4:-}" = hidden ]; then read -rsp "$2: " value; echo; else read -rp "$2: " value; fi
  value=$(printf '%s' "$value" | tr -d '[:space:]')
  [[ "$value" =~ ^$3$ ]] || { echo "That doesn't look right. Nothing was changed." >&2; exit 1; }
  export "$1=$value"
}
ask BACKUP_S3_BUCKET 'Bucket' '[a-z0-9.-]{3,63}'
ask BACKUP_S3_REGION 'Region' '[a-z0-9-]+'
ask BACKUP_S3_ACCESS_KEY_ID 'Access key' '[A-Z0-9]{16,128}'
ask BACKUP_S3_SECRET_ACCESS_KEY 'Secret key (stays hidden)' '[A-Za-z0-9/+=]{40,}' hidden

echo "Trying a real backup and copy…"
# Exported values win over .env, so this uses what was just typed.
if ! "${COMPOSE[@]}" run --rm -T backup sh -c 'sh /scripts/backup.sh now && sh /scripts/backup.sh send'; then
  echo "That didn't work, so nothing was saved." >&2
  exit 1
fi

umask 077
new=$(mktemp .env.XXXXXX)
trap 'rm -f "$new"' EXIT
awk '!/^BACKUP_S3_/' .env >"$new"
for name in BUCKET REGION ACCESS_KEY_ID SECRET_ACCESS_KEY; do
  var="BACKUP_S3_$name"
  echo "$var=${!var}" >>"$new"
done
mv "$new" .env
"${COMPOSE[@]}" up -d backup
echo "Saved. Backups are now copied to S3 every day."
