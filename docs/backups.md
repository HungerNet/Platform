# Backups

The API backs itself up: every table and the uploaded files in one encrypted archive, kept on the server and copied to an S3-compatible bucket such as Cloudflare R2. Admin → **Backups** shows each run and has **Back up now**; a failed run is emailed to the addresses in Admin → Email → Settings.

## Setting it up

1. Create a private R2 bucket and an R2 API token with *Object Read & Write* for that bucket only.
2. Set these variables and restart the API ([environment.md](environment.md) lists them all):

   ```bash
   BACKUP_ENABLED=true
   BACKUP_ENCRYPTION_KEY=…        # 32+ random characters
   BACKUP_S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
   BACKUP_S3_BUCKET=hungernet-backups
   BACKUP_S3_ACCESS_KEY_ID=…
   BACKUP_S3_SECRET_ACCESS_KEY=…
   ```

3. **Keep `BACKUP_ENCRYPTION_KEY` and `JWT_SECRET` somewhere other than the server.** Without the first a backup can't be opened. Without the second (or `ENCRYPTION_KEY`, if you use one), authenticators and stored credentials in it can't be read.
4. Press **Back up now**, then check it as below.

Every backup is encrypted. Without `BACKUP_ENCRYPTION_KEY` the key is made from `JWT_SECRET`, and nothing is uploaded: a copy elsewhere needs a key of its own.

Without a bucket, backups stay on the same server as the data and are lost with it.

**Is a bucket needed when the hosting panel already backs up the server?** Not if the panel keeps its backups on another machine. PostgreSQL usually runs as a server of its own, so the panel's backup of the API alone doesn't contain the database. It does contain `BACKUP_DIR`, and with it the last `BACKUP_KEEP_LOCAL` archives with everything in them. Leave the `BACKUP_S3_*` variables empty, and set `BACKUP_ENABLED=true` and `BACKUP_ENCRYPTION_KEY`: a new archive is made every `BACKUP_INTERVAL_HOURS`.

## Commands

Run in `backend/` with the API's environment (`uv run python …` on a panel, `docker compose … run --rm api python …` on a VPS):

| Command | Does |
| --- | --- |
| `python -m app.cli.backup create` | Backs up now |
| `python -m app.cli.backup list` | Lists local and uploaded backups |
| `python -m app.cli.backup download <key> --to <folder>` | Fetches one from the bucket |
| `python -m app.cli.backup verify <file>` | Decrypts it and reads every row |
| `python -m app.cli.backup restore <file>` | Loads it into an empty database |
| `python -m app.cli.backup restore <file> --replace` | Erases the database first |

## Restoring

1. Stop the API.
2. Set the same `JWT_SECRET` and `BACKUP_ENCRYPTION_KEY` the backup was made with.
3. Run `alembic upgrade <revision>`, using the revision that `verify` prints.
4. Run `restore`, then `alembic upgrade head`, and start the API.

Practise this on a spare database now and then; a backup nobody has restored is a guess. Sign-in links, codes and half-finished provider sign-ins aren't included.

## Retention

The newest `BACKUP_KEEP_LOCAL` (3) stay on the server, and the bucket keeps `BACKUP_RETENTION_DAYS` (30). Deleted accounts disappear from backups as those expire; the privacy policy says so, so change both together.
