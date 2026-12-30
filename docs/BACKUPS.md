# Database backups

The `backup` service on the droplet saves the database once a day, and every deploy
saves it before running migrations. Files are kept for 14 days in
`/var/backups/youareinvited` on the server, readable by root only.

- **Not covered:** uploaded images (they are in S3), and losing the whole server. For
  that, copies must also be kept somewhere else, such as DigitalOcean droplet backups.
- **Personal data:** a guest who used "Remove my details" stays in older backups until
  those are deleted, up to 14 days later. After a restore, remove those details again.

Run these on the server, in `/app/youareinvited`.

## Check

`docker compose -p youareinvited -f docker-compose.prod.yml ps backup` should say
`healthy`. `unhealthy` means there is no backup from the last 26 hours; see `logs backup`.

## Back up now

```bash
docker compose -p youareinvited -f docker-compose.prod.yml run --rm -T backup sh /scripts/backup.sh now
```

## Restore

This replaces the live database. Everything saved after the backup is lost, so back up
first (above), and choose the file from `ls -l /var/backups/youareinvited`.

```bash
C="docker compose -p youareinvited -f docker-compose.prod.yml"
$C stop backend worker scheduler
$C exec -T postgres psql -U youareinvited -d postgres -v ON_ERROR_STOP=1 \
  -c 'ALTER DATABASE youareinvited RENAME TO youareinvited_old' \
  -c 'CREATE DATABASE youareinvited'
$C exec -T postgres pg_restore -U youareinvited -d youareinvited --exit-on-error \
  < /var/backups/youareinvited/db-YYYYMMDD-HHMMSS.dump
$C run --rm backend python manage.py migrate --noinput
$C up -d
```

The previous database is kept as `youareinvited_old`. Check the site, then drop it.
