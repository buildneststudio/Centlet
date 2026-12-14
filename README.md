# Centlet

Centlet is a personal finance app you can run on your own server. Track expenses, income, subscriptions and debts, set monthly budgets and compare reports. Each person signs in to a private account.

[Quick start](#quick-start) · [Server setup](#server-setup) · [Using Centlet](docs/using-centlet.md) · [Backups](#back-up-your-installation) · [Troubleshooting](docs/self-hosting.md#troubleshooting)

## Quick start

To try Centlet on your computer, you only need Docker. Compose starts the app and PostgreSQL, creates the keys and prepares the database. The local test inbox works without an email provider.

**Setting up a server for real accounts?** Start with [Server setup](#server-setup) on a fresh installation. If you already run Centlet, follow the [update guide](docs/self-hosting.md#backups-and-updates) to preserve your data and keys.

### 1. Get the files

Install and start [Docker Desktop](https://www.docker.com/products/docker-desktop/) with Linux containers, or use Docker Engine with the Compose plugin on Linux. On GitHub, choose **Code → Download ZIP** or download **Centlet.zip** from a release when available. Extract the ZIP and open the folder containing `compose.yaml`.

### 2. Start Centlet

<!-- local-image -->

**Windows** — Open `scripts` and double-click **Start Centlet.bat**. Wait for the browser to open.

**macOS, Linux or PowerShell** — Run this command in the folder containing `compose.yaml`.

```sh
docker compose up -d --build --wait
```

Open **[http://localhost:4175](http://localhost:4175/)** on the same computer. The first start may take a few minutes.

### 3. Create a test account

1. Choose **Sign up**, enter a new test address such as `alex@example.test` and select **Continue**. Only new addresses receive a sign-up code. If you already have an account, choose **Sign in** beside **Already registered?** to keep your email and enter your password.
2. Open **scripts → Centlet Test Inbox.bat** on Windows, or run the following command in your terminal.

   ```sh
   docker compose exec -T --user node web node server/inbox.js
   ```

3. Enter the six-digit code within 10 minutes. Choose **Verify email**, then set your username and password.
4. Select **Create account**. Set up an authenticator and save the recovery codes, or choose **Skip for now**.
5. Choose your currency, time zone and appearance. New accounts start in **Light** mode. Choose **System** to follow your device. Select **Open Centlet** and try **Home → Add new → Add expense**.

Anyone with Docker access can read the test inbox. Keep this installation private.

To stop Centlet, run `docker compose stop` or open **scripts → Stop Centlet.bat**. Repeat step 2 to start it again. Your records stay in place.

## Server setup

For real accounts, configure email **before the first sign-up**. Anyone who can reach the sign-up page can request an account.

1. Copy [`.env.example`](.env.example) to `.env` beside `compose.yaml` if it doesn't already exist. On Windows, **scripts → Configure Centlet.bat** opens or creates it.
2. Fill in **Email** in `.env`. Keep the quotes around the app password. Use port 465 for TLS or 587 for STARTTLS. Leave `SMTP_FROM` blank if the login is also the sender address.

   ```dotenv
   SMTP_HOST=smtp.example.com
   SMTP_PORT=465
   SMTP_USER=mail@example.com
   SMTP_PASSWORD='your-app-password'
   SMTP_FROM=
   ```

3. Save the file and [start Centlet](#2-start-centlet). To check your SMTP login without sending email, run the following command.

   ```sh
   docker compose exec -T --user node web node server/configure.js --verify
   ```

4. For HTTPS with [Cloudflare Tunnel](docs/self-hosting.md#cloudflare-tunnel), run the connector as a service on the same machine. Route your domain to `http://127.0.0.1:4175`. Leave **Path** and **HTTP Host Header** empty. Open the domain over HTTPS.

Keep `.env` private. Docker administrators can inspect its credentials. Never share your settings, verification codes or rendered Compose output. See the [server guide](docs/self-hosting.md) for Telegram, custom ports and proxy options.

## Back up your installation

For your own account, choose **Settings → Backup & restore → New backup**, then **Download**. Enable **Include attachments** before downloading if you need a copy of the files.

For a full installation, run **scripts → Backup Centlet.bat** on Windows or `sh scripts/backup.sh` on macOS or Linux. This saves a PostgreSQL dump. Save the other three items separately.

| What to keep | Default location |
| --- | --- |
| Database | Docker volume `centlet-cloud_dbdata`, backed up by the script |
| Encrypted uploads, saved backups and [logs](docs/diagnostics.md) | `storage/` beside `compose.yaml` |
| Private keys | `%USERPROFILE%\.centlet\centlet-cloud` on Windows or `~/.centlet/centlet-cloud` on macOS and Linux |
| Server settings, if configured | `.env` beside `compose.yaml` |

Keep backups and keys private. Read the [restore guide](docs/self-hosting.md#backups-and-updates) before moving servers. To use a different disk, see [moving storage](docs/self-hosting.md#storage-folder). Running `docker compose down -v` deletes the database volume.

## License

Copyright © 2026 Centlet contributors. Centlet is free software licensed under the [GNU Affero General Public License version 3 only](LICENSE) (`AGPL-3.0-only`). It comes without warranty.

You can modify Centlet, sell copies and charge for hosting under these terms. Keep the applicable copyright and license notices, identify changes and their dates, and provide the corresponding source as required. If you run a modified version over a network, prominently offer everyone who interacts with it free access to the corresponding source of that version. See [section 13](LICENSE).

Release images include a **Source code** download on the sign-in screen and in Settings. See [providing source for a custom build](docs/self-hosting.md#providing-source-for-a-custom-build). Third-party components retain their own licenses.

## Project layout

| Path | Contents |
| --- | --- |
| `app/public/` | Browser interface, styles and assets |
| `app/server/` | Accounts, ledger, PostgreSQL, backups and reminders |
| `scripts/` | Startup, configuration, backup and packaging tools |
| `docs/` | App, server, diagnostics, testing and release guides |
| `tests/` | [Unit, integration, browser and load tests](docs/testing.md) |
| `compose.yaml` | Docker services and storage |
| `.env.example` | Blank settings template |

See [Publishing a release](docs/releases.md) for the repository checklist and installer builds.
