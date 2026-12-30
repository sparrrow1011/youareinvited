# Database backups

The `backup` service on the droplet saves the database once a day, and every deploy
saves it before running migrations. Files are kept for 14 days in
`/var/backups/youareinvited` on the server, readable by root only.

Once S3 is set up (below), each daily backup is also copied to a private bucket, in case
the whole server is lost. S3 deletes the copies after the same 14 days.

- **Not covered:** uploaded images (they are in another S3 bucket), and the server's
  `.env` file. Keep a copy of that in a password manager.
- **Personal data:** a guest who used "Remove my details" stays in older backups until
  those are deleted, up to 14 days later. After a restore, remove those details again.

Run these on the server, in `/app/youareinvited`.

## Check

`docker compose -p youareinvited -f docker-compose.prod.yml ps backup` should say
`healthy`. `unhealthy` means the last backup, or its copy in S3, is over 26 hours old; see
`logs backup`.

## Set up the S3 copies (once)

1. Sign in to AWS, open **CloudShell** and run this. It makes the bucket and a key that can
   only add new files: it can't read, replace or delete a backup.

   ```bash
   curl -fsSL https://raw.githubusercontent.com/sparrrow1011/youareinvited/main/backup/aws-setup.sh | bash
   ```

2. On the server, run this and enter the four values. It makes a real copy first, and
   saves the values only if that works.

   ```bash
   bash /app/youareinvited/backup/set-s3-key.sh
   ```

3. In the AWS console, check that the bucket has a `db-….dump` file.

## Back up now

```bash
docker compose -p youareinvited -f docker-compose.prod.yml run --rm -T backup sh /scripts/backup.sh now
```

## Restore

This replaces the live database. Everything saved after the backup is lost, so back up
first (above), and choose the file from `ls -l /var/backups/youareinvited`. If the server
was lost, download the newest file from the S3 bucket in the AWS console and put it there.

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
