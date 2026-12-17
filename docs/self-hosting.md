# Centlet server guide

[Start on your computer](../README.md) · [SMTP](#mail-and-reminders) · [Cloudflare Tunnel](#cloudflare-tunnel) · [Run isolated tests](testing.md)

The default installation listens on `127.0.0.1:4175` and accepts requests from `http://localhost:4175`. The Windows launchers use the same Compose settings as the terminal.

## Control sign-ups

By default, anyone who can reach Centlet can request an account. For a private server, create your account locally before opening the site to the internet. Then set this line in `.env` beside `compose.yaml`.

```dotenv
CENTLET_ALLOW_SIGNUPS=false
```

Run `docker compose up -d --wait` to apply the change. Set the value to `true` and run the same command to reopen sign-ups. If upgrading from an older release, use the updated `compose.yaml` so it passes the setting to Centlet. Keep your existing `.env` and data.

This applies to the entire server. Closing sign-ups cancels unfinished registrations and locks **Sign up** on the welcome screen. Existing users can still sign in and reset passwords. Only the host can change this option. Omitting the setting keeps sign-ups open. A blank or unrecognized value closes them.

## Accounts and app lock

Use your email to sign in. Your username is a display name. In **Settings → Account & security**, you can change your password, end sessions on other devices, enable an authenticator or replace recovery codes. With two-factor authentication enabled, password resets require an email code plus an authenticator code or unused recovery code. Keep a copy of recovery codes outside Centlet.

Sign-up shows the same options for every address to protect account privacy. New users can enter the verification code. Returning users can sign in with their password or request a password reset. Centlet skips sign-up email for existing accounts.

A sign-in challenge lasts 10 minutes. Return to the original tab and enter a fresh authenticator code. Starting a second sign-in leaves the first verification form usable. Completing one sign-in ends the other forms in that browser.

Use the lock icon in the top bar to **Set up app lock**, **Lock now** once a PIN is set, or **Sign out** to switch accounts. An optional six-digit PIN locks the signed-in browser after 1, 5, 15 or 30 minutes of inactivity. Signing out removes the PIN.

## Account currency

Choose a currency during setup or under **Settings → Preferences → Currency**. Search by code or name. Centlet uses the [ISO 4217 list](https://www.six-group.com/en/products-services/financial-information/market-reference-data/data-standards.html) and stores amounts as integers in the smallest unit of the selected currency.

If the account already has records, export a copy first and choose how to handle them.

- **Keep the numbers** changes 100 USD to 100 SAR.
- **Convert all amounts** uses the rate you enter for every date. Enter `3.75` for 1 USD = 3.75 SAR to turn 100 USD into 375 SAR. Centlet never contacts an exchange-rate service.

The change covers income, expenses, recurring amounts, loans, payment history and installment amounts. Centlet rounds to the closest destination unit, rounding halves up. It rounds cumulative debt payments to keep the balance consistent. A conversion that would erase a small payment, settle an open debt through rounding or exceed the amount limit stops without changing the account. Reload other open tabs after a change. If the connection drops, check the saved currency before trying again.

## External PostgreSQL

Leave the database fields blank to use the included PostgreSQL 17 service. To share a server with other apps, give Centlet its **own database and login**. A fresh install needs only five fields in `.env`. The new Compose template automatically skips the bundled database and puts the files and keys in one host folder.

**Already using Centlet?** Keep your current settings to stay on the bundled database. To switch, follow [the migration procedure](#move-from-bundled-postgresql). Use the app, Compose file and database section from the same release, starting with v0.2.3. Changing the host does not move records, attachments or keys.

### Start with a new database

1. On your PostgreSQL 17 server, create an empty database and a dedicated login that owns it. Use your usual database manager or run these commands in `psql` as the server administrator. Choose unused names. The password prompt keeps the password out of SQL history.

```sql
CREATE ROLE centlet LOGIN;
\password centlet
CREATE DATABASE centlet OWNER centlet;
REVOKE ALL ON DATABASE centlet FROM PUBLIC;
```

2. In the supplied `.env`, fill in these fields. Keep the automatic settings directly below them. Use single quotes around the password, especially if it contains a dollar sign or a hash.

```dotenv
CENTLET_DB_HOST=host.docker.internal
CENTLET_DB_PORT=5432
CENTLET_DB_NAME=centlet
CENTLET_DB_USER=centlet
CENTLET_DB_PASSWORD='replace-with-your-password'
```

3. Run `docker compose up -d --wait` and check `docker compose ps`. Only `web` should be running in this project. Centlet creates the tables, checks the encryption key on subsequent starts and stops if it cannot use the configured database. It never creates or changes PostgreSQL logins on an external server.

[Docker Desktop](https://docs.docker.com/desktop/features/networking/networking-how-tos/) resolves `host.docker.internal` to the computer running Docker. Allow connections from Docker for the Centlet database and login only. Keep PostgreSQL off the public internet. On Linux Docker Engine, use a reachable private hostname or configure the host gateway first.

**Connection security.** The Docker Desktop host alias defaults to a local connection without TLS. Other hosts default to `CENTLET_DB_SSL=verify-full`. Use a DNS name matching a trusted server certificate. For a private CA, put its public certificate in `storage/private/app/db-ca.crt` before starting. Use `CENTLET_DB_SSL=disable` only on a trusted local connection. Never share `.env` or the output of `docker compose config`.

**Permissions.** Use a dedicated login without superuser, role creation, database creation, replication, row security bypass or memberships. The single login owns its schema and can change it. For stronger separation, create a second unprivileged login for the app, grant it `CONNECT` on this database, and use it for `CENTLET_DB_USER` and `CENTLET_DB_PASSWORD`. Put the original owner's credentials in `CENTLET_DB_OWNER` and `CENTLET_DB_OWNER_PASSWORD`. Startup then uses the owner to update the schema. The web and reminder connections use the restricted login. Protect access to Docker and the host in either mode.

### Back up and restore external PostgreSQL

Keep two matching pieces together. Save a full backup of the Centlet database on your PostgreSQL server and the **entire** host `storage/` folder. With the supplied external settings, `storage/files/` holds encrypted receipts, account backups and logs. `storage/private/app/master` unlocks the encrypted records. **Losing that key makes the records unreadable.** Preserve file permissions, restrict access and encrypt off-site copies. Keep a secure copy of `.env` or recreate the settings on the destination.

1. Stop writes with `docker compose stop web`. Use your server backup tool or [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html) as a backup operator with access to every row, including tables with forced row security. The bundled backup scripts only work with the bundled service.

```sh
pg_dump -U postgres -Fc -d centlet -f centlet.dump
```

2. Copy the entire host folder while the app is stopped. Restart the source with `docker compose start web` if keeping it in service.
3. To recover, create the same role names and an empty database with the same owner on the destination. Passwords may change. Copy the folder back before starting Centlet. Restore only a trusted archive. Run the following on the **destination** with your database administrator account. The last command invalidates restored sessions and pending codes.

```sh
pg_restore --exit-on-error --single-transaction -U postgres -d centlet centlet.dump
psql -U postgres -d centlet -v ON_ERROR_STOP=1 -c "TRUNCATE sessions, challenges, mail"
```

4. Set the destination's connection details in `.env`. Start the same Centlet version with `docker compose up -d --wait`. Check the balances, open a receipt and verify a saved backup before retiring the old copy. Keep outbound delivery off during test restores.

### Move from bundled PostgreSQL

Use this once to move an existing installation to a dedicated database on another PostgreSQL 17 server. Keep the original installation for rollback. Do not start two copies against the same files.

1. First upgrade the source **in bundled mode** so all receipts are already on disk. Stop writes with `docker compose stop web`, leave `db` running and make a [full backup](#backups-and-updates). Keep the dump, both folders and the old configuration together.
2. Set up a separate destination folder with the new Compose file and template. Use a new Compose project name for testing. Follow [the new database steps](#start-with-a-new-database) but **do not start Centlet yet**. Use the single login that owns the new empty database. Copy the old storage contents into `storage/files/` and the original private `app/master` and `app/mail.json` into `storage/private/app/`. Preserve permissions. The bundled PostgreSQL passwords are unnecessary here.
3. On the destination, use PostgreSQL's [archive list](https://www.postgresql.org/docs/17/app-pgrestore.html) to leave out the old role policies. Centlet recreates the policies for the new login at startup. The example assumes the new database and its owner are both named `centlet`. Use the trusted dump from step 1. Run this in PowerShell with the PostgreSQL tools installed.

```powershell
pg_restore --list database.dump | Where-Object { $_ -notmatch ' POLICY public ' } | Set-Content restore.list -Encoding ascii
if ($LASTEXITCODE) { throw 'Unable to read the archive' }
pg_restore -U postgres --role=centlet --no-owner --no-privileges --use-list=restore.list --exit-on-error --single-transaction -d centlet database.dump
if ($LASTEXITCODE) { throw 'Restore failed' }
psql -U postgres -d centlet -v ON_ERROR_STOP=1 -c "TRUNCATE sessions, challenges, mail"
if ($LASTEXITCODE) { throw 'Session reset failed' }
```

4. Start the destination with `docker compose up -d --wait`. Verify sign-in, balances, an existing receipt and a saved backup. If a check fails, stop the destination and investigate before accepting new entries. The old installation remains available with its original settings and volume.

## Storage folder

The web container mounts `${CENTLET_STORAGE:-./storage}` at `/storage`. This is a Docker host path, separate from the private keys and PostgreSQL volume. The default is next to `compose.yaml`. Each installation needs its own storage folder. Keep it out of public web roots, source control and shared folders. The host owner and the application user (Linux UID 1000) need access.

| Folder | Contents |
| --- | --- |
| `uploads/<account ID>/YYYY/MM/` | Encrypted receipts grouped by upload month in UTC, then by a two-character prefix. Earlier database files use their migration month. |
| `backups/<account ID>/` | Encrypted account ZIPs managed in Settings. Download through Centlet to get a portable file. |
| `temp/` | Encrypted restore uploads. Abandoned uploads expire after one hour of inactivity. |
| `logs/` | Private diagnostic files for the web service and background worker. See [Service logs](#service-logs). |
| `scripts/` | Reserved for local operator use. Centlet never runs scripts from storage. |

`centlet.config` identifies the storage format. Use `.env` to set the location. To move the files, stop Centlet with `docker compose stop`, copy the entire folder preserving permissions, then set `CENTLET_STORAGE` to the new absolute path in `.env`. Use forward slashes on Windows, for example `CENTLET_STORAGE=D:/Finance/storage`. Run `docker compose up -d --wait`. Check an attachment and a saved backup before removing the previous copy. Replacing the path alone leaves files at the old location.

**Storage protection during updates**. Keep the original `.env` and mount. The first upgrade checks for matching account folders if the database has uploads or saved backups. Centlet pairs PostgreSQL with `centlet.storage-id` in the storage root, `uploads/` and `backups/`. Copy all three files with the data. Startup stops if a paired folder is missing or belongs to another database. A missing marker during use also blocks writes. This protects against an accidental change of mount. It cannot prevent host-side deletion, detect an older copy of the same folder or recreate files already lost.

If startup reports a storage mismatch, stop the web service and check `CENTLET_STORAGE`, your Compose project directory and the database selection. Restore the complete matching folder and permissions, then run `docker compose up -d --wait`. Never create or copy marker files on their own to bypass the check. When the original folder is lost, restore a verified account ZIP on a fresh installation or recover the complete installation from matching backups.

## Service logs

Open **Settings → Logs → View logs** to review your own diagnostics. Select files or categories and choose **Download selected**. This creates a local `.tar.gz` archive. Centlet sends nothing to support automatically.

Installation-wide technical logs live under `storage/logs/`. The default storage budget is 500 MiB. Rotation happens at midnight UTC or 20 MiB per file, compression after 7 days, and expiration after 30 days. Financial history has a separate lifecycle in PostgreSQL.

See [Diagnostics and audit history](diagnostics.md) for the directory tree, configuration, DEBUG timer, support workflow, privacy rules, audit growth and recovery procedures.

## Backups and updates

The default private folder is outside the project. On Windows, paste `%USERPROFILE%\.centlet\centlet-cloud` into File Explorer. On macOS and Linux, open `~/.centlet/centlet-cloud`. Compose uses a separate folder for each project name. A custom `CENTLET_KEYS` setting overrides this location.

**Upgrading from the old folder layout?** Before starting the new version, stop the previous installation and back up your database and keys. If the old folder `cloud-private` still contains your keys, move its `admin` and `app` directories together into the empty private folder above. Never overwrite an existing set of keys. Confirm the new folder has `admin/password`, `app/database`, `app/master` and `app/mail.json`. Keep the previous PostgreSQL volume. If you already moved your keys, skip this step.

**For one account**, open **Settings → Backup & restore**. Only the current account is included.

Use **Attachment health → Check** to verify stored files without changing them. The background check reads the encrypted originals and checks hashes, decryption and formats. Its result is dated. If files are unavailable, keep the original storage and keys and check the [attachment logs](diagnostics.md) before restoring. A visible thumbnail alone cannot confirm that the original still exists.

1. Open the folder beside **Automatic backups**, then choose **Backup list → New backup**. The folder stays available when scheduling is off. The account ZIP includes records, categories, budgets, payment history, subscriptions, debts, warranties, display preferences, reminder timing and the actual encrypted attachments. Credentials, sessions, PINs, delivery permissions, connected bots and audit history stay outside the ZIP.
2. The backup runs on the server. You can close the page, refresh or sign out. Reopen **Backup manager → Backup list** to see the current stage. Progress counts records, then files, then bytes verified. Centlet checks references, file hashes, decryption and formats, then reads the encrypted ZIP back and compares its SHA-256 digest to the original stream. A green check marks a verified ZIP. A missing or damaged file fails the backup. Use its reference in [Backups logs](diagnostics.md) to investigate. Failed automatic jobs preserve the last good copy. Test a restore periodically.
3. Choose **Download** and keep a protected copy off the server. The name `backup_YYYYMMDD_HHMMSS.zip` and creation time use your reminder time zone. The server encrypts saved backups. **Downloaded ZIPs contain readable records and the keys for their attachments.** Anyone with the file can recover the contents. Encrypt your off-site storage.
4. Choose **Restore** on a saved copy or **Restore from file** and select the verified ZIP directly. Confirm the destination account first. Restoring replaces its financial records and preferences. Keep the page open until any file upload completes. Once the server accepts the restore, you can refresh or sign out. Centlet shows progress when you return. The restore result commits with your records. A malformed archive rolls back the changes. If you lose your connection, check the last result in **Backup & restore** before trying again.
5. Turn on **Automatic backups** to use the saved schedule. Open the folder and choose **Settings** to set hourly, daily or Monday backups in your reminder time zone. Turning off the switch preserves the schedule and existing copies. Keep 1–100 automatic copies and up to 20 manual backups. Each verified copy includes its own files, so budget disk space for the entire retention period. Account ZIPs are limited to 16 GiB, 1,000,000 transactions, 500,000 records per other type and 500,000 file references. These are archive limits. The browser still loads the active ledger into memory.

**Older backups** have a clock icon labeled **Legacy**. They still need the original encrypted files. Use **Include files in older downloads** to package available host files with a legacy ZIP. For these older two-part downloads, extract the archive and restore `database.zip`. Copy the contents of `attachments/` into the destination's `uploads/<account ID>/` with the year and month folders intact. Restore from an earlier host copy if a file was already missing. Old JSON backups up to 80 MiB are also supported.

Legacy saved backups keep their linked objects on the host. Unreferenced objects become eligible for cleanup after 24 hours. Verified backups have independent copies. [Excel and CSV exports](using-centlet.md#import-and-export) are for reading and moving selected records.

**For an external database**, follow [external backup and recovery](#back-up-and-restore-external-postgresql).

**For a full bundled installation**, keep the PostgreSQL database, storage folder, private folder and a protected copy of your server's `.env`. The master key in `app/master` inside the private folder is needed to read encrypted records. Docker stores the database outside the project folder in `centlet-cloud_dbdata`. A source ZIP or account export alone cannot restore the installation.

If you started with the two Docker files, create a `scripts` subfolder alongside `compose.yaml`. Save [Backup Centlet.bat](https://raw.githubusercontent.com/buildneststudio/Centlet/main/scripts/Backup%20Centlet.bat) on Windows or [backup.sh](https://raw.githubusercontent.com/buildneststudio/Centlet/main/scripts/backup.sh) on Linux and macOS in that subfolder.

1. Leave the database running. On Windows, double-click **scripts → Backup Centlet.bat**. On Linux or macOS, run `sh scripts/backup.sh` from the project directory.
2. Look for the success message. The launcher runs [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html) in custom format, then checks that `pg_restore` can read the archive. Each run creates a timestamped directory under `~/.centlet/backups` with a `database.dump` file. On Windows, open `%USERPROFILE%\.centlet\backups`. To choose a different location, set `CENTLET_BACKUP_DIR` in the shell before running the script. A `.partial` file means the backup is incomplete.
3. Protect the dump as sensitive data. Save the private folder separately, preserve permissions and record your Centlet version. Keep a copy off the host. The dump contains accounts, file references, authentication records and sessions. Store a matching copy of the storage folder and the original keys separately. Pause writes during the backup.

### Test recovery on a separate installation

Use an isolated host and an **empty** Docker volume. Use the same Centlet release and PostgreSQL major version. Set up the original private folder and matching storage folder at their configured paths before starting anything. Keep the test installation private and disable outbound delivery during recovery.

1. Start only PostgreSQL with `docker compose up -d --wait db`. Check the project name and volume before continuing.
2. Create the application role in that fresh cluster, then copy the archive from its protected location. Substitute the path to your own dump.

```sh
docker compose exec -T db psql -U postgres -d centlet -v ON_ERROR_STOP=1 -c "CREATE ROLE centlet_app NOLOGIN"
docker compose cp "/path/to/database.dump" db:/tmp/centlet-restore.dump
docker compose exec -T db pg_restore --exit-on-error --single-transaction -U postgres -d centlet /tmp/centlet-restore.dump
```

3. Stop on any error. After a successful restore, invalidate the old sessions and pending verification requests in the **restored copy**. Remove the temporary archive and start Centlet. Startup uses the original keys to configure the application role.

```sh
docker compose exec -T db psql -U postgres -d centlet -v ON_ERROR_STOP=1 -c "TRUNCATE sessions, challenges, mail"
docker compose exec -T db rm /tmp/centlet-restore.dump
docker compose up -d --wait
```

4. Sign in, check balances and open a saved attachment. Verify the restored data before relying on the backup.

### Switch to Docker updates

Switch once if your Compose file builds `./app`, uses a bundled `centlet:local-…` image or pins a release digest. The default project name and mounts are unchanged.

1. Back up the full installation as described above. Check the project name with `docker compose ls`. Keep the same server, Docker context, operating system account and project name. Preserve any custom `-p`, `CENTLET_KEYS`, `CENTLET_STORAGE` or port settings.
2. Keep the current folder, `.env`, storage and keys. Save a copy of the old YAML. Replace only `compose.yaml` with [the registry version](https://raw.githubusercontent.com/buildneststudio/Centlet/main/compose.yaml). Carry forward any custom mounts or settings. Run `docker compose config --images` and check for Centlet and PostgreSQL 17.
3. Follow the update steps below. Verify your account, balances and an existing attachment. If your accounts appear empty, stop and check your project and paths before adding data. Never use `docker compose down -v` to update.

### Update the Docker image

Back up before each upgrade. In the same folder run the following.

```sh
docker compose pull
docker compose up -d --wait
docker compose ps
```

With the default `latest` tag, the next pull picks up the most recent tested push to `main`. To update Centlet alone, use `docker compose pull web` for the first command. For a fixed release, set `CENTLET_VERSION=0.2.5` in `.env` and pull again. Check release notes for configuration or migration requirements. A previous image alone cannot undo database changes.

The first upgrade from database attachments writes and verifies the files on the host before committing the schema change. Allow enough disk space and time for the migration. For an upgrade from the old five-service layout, remove retired containers with `--remove-orphans` only if this Compose project is dedicated to Centlet.

For an offline installer with `centlet.tar`, load the bundled image first with `docker image load -i centlet.tar` and run `docker compose up -d --wait`. The Windows launcher loads it automatically. A source installer with `build: ./app` requires `docker compose up -d --build --wait` after replacing the sources.

## Startup and isolation

- In bundled mode, `db` runs PostgreSQL 17 on the internal Docker network. It waits for the administrative password on a new install. The PostgreSQL port stays private.
- `web` creates missing directories and generates credentials only for a new installation. Partial or invalid key sets stop startup. The short-lived setup process waits for PostgreSQL, takes a transaction lock, checks the master key and applies schema changes before the HTTP listener starts.
- The supervisor drops its setup privileges before starting the web and reminder processes. Both run as UID 1000 with a read-only application filesystem. The provisioning mount sits beneath a root-only directory. The runtime sees application keys under `/keys` read-only. A child process exit stops the container so Docker can restart the pair.
- One Centlet web container is intended for one installation. Use a dedicated host account for Docker and keep access to its socket restricted. Check backups, delivery and restore procedures before exposing the site to users.

## Mail and reminders

Docker Compose reads `.env` next to `compose.yaml`. After changes, use `docker compose up -d --wait`. A plain restart reuses the old environment. Shell variables, even empty ones, can override the file.

### Email

Before anyone signs up, enter your SMTP settings in `.env` and save the file. Replace the example values with those from your email provider.

```dotenv
SMTP_HOST=smtp.example.com
SMTP_PORT=465
SMTP_USER=mail@example.com
SMTP_PASSWORD='your-app-password'
SMTP_FROM=
```

- Fill in `SMTP_HOST`, `SMTP_PORT` (465 or 587), `SMTP_USER` and `SMTP_PASSWORD`. If your SMTP username is not an email address, also supply `SMTP_FROM` as a plain address your provider allows. Use single quotes around passwords to preserve dollar signs and spaces.
- Run `docker compose exec -T --user node web node server/configure.js` for the active email and routing modes. Add `--verify` to test the TLS connection and SMTP login. Verification sends no email. Test delivery by signing up with a mailbox you control before inviting anyone.
- With no SMTP on a fresh installation, only localhost and the local test inbox work. Anyone with Docker access can read those codes. Use a fresh installation for real users. Changing SMTP does not verify existing test accounts.
- Restrict access to `.env`, your backups, Docker and its socket. On Linux use `chmod 600 .env`. SMTP and Telegram credentials in `.env` are visible to Docker administrators and in rendered Compose output. Never send either file or output to support.

### Telegram

Each user can connect their own bot in **Settings → Reminders**. For one account you can instead fill in all three Telegram fields in `.env`. Use its exact login email for `TELEGRAM_ACCOUNT_EMAIL`, its bot token for `TELEGRAM_BOT_TOKEN` and a positive private chat ID for `TELEGRAM_CHAT_ID`. Start a chat with the bot first. Keep all three fields blank if unused. This option requires SMTP from `.env`. The server checks the email association for every reminder. A personal bot takes priority. Disconnecting it pauses Telegram until the account enables reminders again.

Scheduled email and Telegram delivery run with SMTP enabled. Each enabled channel gets at most one daily summary starting at 08:00 in the account’s time zone. Summaries include a count and omit financial details. Browser reminders work while Centlet is open. Marking a reminder as read leaves delivery and payment records unchanged.

### Existing installations

Keep the original private folder and PostgreSQL volume. Older installs with no SMTP fields in `.env` still read `app/mail.json` in that folder. Its default location is `%USERPROFILE%\.centlet\centlet-cloud` on Windows or `~/.centlet/centlet-cloud` on Linux and macOS. A valid SMTP block in `.env` takes priority as a whole. A partial block stops startup and identifies the fields to check. Old private settings are never overwritten.

## Hosting on a network

### Cloudflare Tunnel

The standard setup uses a **host service on the same computer** and a dedicated hostname. Keep Centlet's Docker port on `127.0.0.1`. Avoid port forwarding on your router.

1. Complete [Server setup](../README.md#server-setup) with SMTP in `.env`. On the server, check `http://127.0.0.1:4175/health` for `{"ok":true}`.
2. In the correct Cloudflare tunnel add a [published application route](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/). Choose your hostname, leave **Path** empty and use **HTTP** with **127.0.0.1:4175**. Use the port you chose if you changed it. A connector in a separate container or on a different machine has its own localhost.
3. Keep [HTTP Host Header](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/origin-parameters/#httphostheader) blank and enable [HTTPS redirection](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/). Open `https://your-hostname/health`, then `https://your-hostname/`. Sign in separately on each address. Both use the same records.
4. For a private site, [close sign-ups](#control-sign-ups) and restrict the domain with Cloudflare Access before sharing it.

Centlet sends `Cache-Control: private, no-store, no-transform` on HTML pages to keep proxies from rewriting them. The page scripts also [opt out of Rocket Loader](https://developers.cloudflare.com/speed/optimization/content/rocket-loader/ignore-javascripts/). These defaults need no extra tunnel settings. Centlet keeps its same-origin script policy. Other assets and API responses remain eligible for compression.

Cloudflare skips automatic [Web Analytics](https://developers.cloudflare.com/web-analytics/get-started/) and [JavaScript Detections](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/javascript-detections/#if-your-origin-sends-a-no-transform-header) injection on these pages. If you use a custom firewall rule that requires the JavaScript Detections result, review how it handles a missing result before deploying. To check an update, inspect the main document's response headers in the browser. The health endpoint does not serve HTML.

| Symptom | Check |
| --- | --- |
| Local health fails | Run `docker compose ps` and `docker compose logs --tail 30 web` on the main server. Check SMTP fields and port. |
| Local health works, public health shows 404 | Check the hostname, route path and tunnel selected in Cloudflare. Check for an earlier matching rule and confirm every connector on this tunnel can reach Centlet. |
| 502 | Check that the connector can reach the local HTTP service. Use IPv4 `127.0.0.1` to avoid an IPv6 localhost mismatch. |
| Health works, sign-in page shows 403 | Check SMTP status, HTTPS, preserved Host and any pinned domain below. Health only checks the database and application. |
| App opens but no email arrives | Run the SMTP check above, verify your allowed sender and check the provider’s delivery log. |

### Advanced options

You can skip these on a new installation. Explicit settings take priority over automatic detection. A hostname saved by an older wizard in `app/tunnel-origin` remains pinned. If you previously tried both origin variables, clear `CENTLET_PUBLIC_ORIGIN` and set `CENTLET_TUNNEL_ORIGIN=auto` to intentionally switch to automatic mode. Reapply Compose.

| Setting | Purpose |
| --- | --- |
| `CENTLET_ALLOW_SIGNUPS` | [Allow new accounts](#control-sign-ups) across this server. Defaults to `true`. |
| `CENTLET_PORT` | Local HTTP port, default 4175. The older `CENTLET_CLOUD_PORT` is still accepted. |
| `CENTLET_STORAGE` | Uploads, backups and logs. Defaults to `./storage`. |
| `CENTLET_KEYS` | Private directory. Defaults to `~/.centlet/<project-name>` with bundled PostgreSQL. The [external template](#external-postgresql) uses `./storage/private` and sets `CENTLET_STORAGE` to `./storage/files`. |
| `CENTLET_TUNNEL_ORIGIN` | `off` for local only, `auto` for host Cloudflare Tunnel or an exact HTTPS origin such as `https://finance.example.com` to restrict access to one domain alongside localhost. |
| `CENTLET_PUBLIC_ORIGIN` | An exact HTTPS address for a public-only reverse proxy. Leave the tunnel option unset. |
| `CENTLET_TRUSTED_PROXY` | Optional exact peer IP for client rate limits. Configure only when the peer exclusively represents your trusted proxy. |

Automatic mode is designed for the shipped loopback-only port and trusted host. It accepts HTTPS requests with a Cloudflare Ray header and an intact DNS hostname from loopback or the Docker gateway. It checks each browser API origin against the request host and binds new sessions to that origin. These headers do not authenticate a connector. Keep other local processes trusted. If other proxies, untrusted tenants or a different network layout can reach the listener, pin a hostname and restrict the network. Never expose the automatic listener directly to the public or a LAN.

By default, requests through the gateway share a rate limit. With a dedicated trusted proxy, Centlet reads `CF-Connecting-IP` for the tunnel and `X-Real-IP` on a public-only reverse proxy. The proxy must overwrite incoming client headers. Review [Cloudflare's client IP guidance](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip) before changing this. A shared Docker gateway is unsuitable for a trusted proxy override.

## Operator notes

The app role uses PostgreSQL row-level security for records, files and preferences. Record bodies, files, Telegram credentials and authenticator secrets are encrypted on the server. The operator controls the keys. Email addresses, usernames, preferences, identifiers and operational metadata remain visible to database administrators.

The session cookie uses Secure, HttpOnly and SameSite=Strict. Idle sessions expire after 12 hours with a seven-day maximum. The app currently loads an account’s ledger in memory and sends the full ledger on each save. Test your actual workload and review rate limits, recovery and deployment security before any public launch.

- The authentication budget is 100 public authentication requests per source in ten minutes. A second factor consumes another request. The independent login budget is ten attempts per email in ten minutes. PostgreSQL shares the limits and sessions across processes. Keep application secrets consistent across replicas. Never share them across environments. Each web process uses up to ten ordinary database connections and three for counters. Budget additional connections for maintenance, workers and monitoring.
- Each process uses up to six password workers. On smaller machines the process reserves one logical CPU for other work when possible. The FIFO queue holds up to 1,024 waiting jobs for up to 25 seconds. Cancelled clients leave the queue. New credentials use versioned Argon2id with 19 MiB, two passes, one lane, a random salt and a server-side secret derived from the master key. This profile follows [OWASP guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Existing scrypt credentials upgrade after successful verification, including the second factor where enabled. A first login for an older account can take longer. Preserve the original key with a protected backup.
- Keep proxy and application logs free of cookies, bodies, addresses, verification codes and account identifiers. The web process logs per-minute counts, status and timing summaries using fixed action names. Watch the count over two seconds, 429 responses and 5xx errors. The web process limits in-flight save request bodies to 96 MiB total and still permits 80 MiB per request. Configure compatible upload limits and timeouts at the proxy. Limit request rates there too.

## Providing source for a custom build

Centlet uses [AGPL v3 only](../LICENSE). Release images offer the source of the tagged commit on the sign-in screen and in Settings. A local build has no download link unless you supply the source archive before building the image.

If you modify Centlet and make it available over a network, give everyone using that version a prominent way to download its corresponding source at no charge. Include the changes, build and installation scripts, applicable notices and license. Keep private settings, keys, logs, database contents and user uploads out of the source.

For a custom build from Git, commit your intended changes first. Use a clean checkout, review `git ls-files` and check that `git status --short` shows no changes. Run these commands from the project root before deploying that version.

```sh
git archive --format=zip --prefix=Centlet/ --output=app/public/Centlet-source.zip HEAD
docker compose -f compose.yaml -f app/compose.build.yaml up -d --build --wait
```

The archive is available to anyone who can reach the sign-in page. Download it and verify the contents before opening access. Regenerate it for each new build. For installations without a Git checkout, prepare an equivalent reviewed archive of the matching source and place it at the same path before building.

## Troubleshooting

- **Start fails.** Check that Docker is running, Linux containers are enabled and port 4175 is available. Run `docker compose ps -a`, then `docker compose logs --tail=30 web db` to see which step failed. Remove private information before sharing logs.
- **No code arrives.** In local mode, open the test inbox after requesting a code. Press **R** or rerun `docker compose exec -T --user node web node server/inbox.js`. Codes expire in ten minutes. In SMTP mode, check the mail provider and worker.
- **The app opened with no records after a move.** Stop and check that Compose is using your original volume and keys. Avoid deleting volumes or generating replacement keys.
