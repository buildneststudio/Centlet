# Centlet

Centlet is a personal finance app you can run on your own server. Track expenses, income, subscriptions and debts, set monthly budgets and compare reports. Each person signs in to a private account.

[Quick start](#quick-start) · [Update](#update-centlet) · [Server setup](#server-setup) · [Using Centlet](docs/using-centlet.md) · [Backups](#back-up-your-installation) · [Feedback](#feedback)

## Quick start

To try Centlet on your computer, you only need Docker. Compose starts the app and PostgreSQL, creates the keys and prepares the database. The local test inbox works without an email provider.

**Setting up a server for real accounts?** Start with [Server setup](#server-setup) on a fresh installation. If you already run Centlet, follow the [update guide](docs/self-hosting.md#backups-and-updates) to preserve your data and keys.

### 1. Get the files

Start [Docker Desktop](https://www.docker.com/products/docker-desktop/) with Linux containers, or use Docker Engine with the Compose plugin on Linux. The Docker image supports x86-64 and ARM64.

For a **new installation**, save these two files in an empty Centlet folder.

1. Download [compose.yaml](https://raw.githubusercontent.com/buildneststudio/Centlet/main/compose.yaml) and keep its name.
2. Download [.env.example](https://raw.githubusercontent.com/buildneststudio/Centlet/main/.env.example) and save it as `.env`. Leave it unchanged for local testing.

If you downloaded a release ZIP instead, extract it and use the Compose file inside. Its image stays on that release. The two files above follow tested updates on `main`.

### 2. Start Centlet

<!-- local-image -->

Open a terminal in the folder containing `compose.yaml` and run this command.

```sh
docker compose up -d --wait
```

On Windows, if your download includes the `scripts` folder, you can double-click **Start Centlet.bat** there instead.

Open **[http://localhost:4175](http://localhost:4175/)** on the same computer. The first start may take a few minutes.

### 3. Create a test account

1. Choose **Sign up**, enter a new test address such as `alex@example.test` and select **Continue**. Only new addresses receive a sign-up code. If you already have an account, choose **Sign in** beside **Already registered?** to keep your email and enter your password.
2. Run the following command in your terminal, or open **scripts → Centlet Test Inbox.bat** if included in your download.

   ```sh
   docker compose exec -T --user node web node server/inbox.js
   ```

3. Enter the six-digit code within 10 minutes. Choose **Verify email**, then set your username and password.
4. Select **Create account**. Set up an authenticator and save the recovery codes, or choose **Skip for now**.
5. Choose your currency, time zone and appearance. New accounts start in **Light** mode. Choose **System** to follow your device. Select **Open Centlet** and try **Home → Add new → Add expense**.

Anyone with Docker access can read the test inbox. Keep this installation private.

To stop Centlet, run `docker compose stop` or open **scripts → Stop Centlet.bat**. Repeat step 2 to start it again. Your records stay in place.

## Update Centlet

[Back up first](#back-up-your-installation). For an older source install or a bundled ZIP, follow the [one-time switch](docs/self-hosting.md#switch-to-docker-updates) before your first pull.

In the same folder, on the same Docker host, run the following after a successful [build](https://github.com/buildneststudio/Centlet/actions/workflows/release.yml).

```sh
docker compose pull
docker compose up -d --wait
```

Keep your existing `.env`, storage, private keys and database volume. To stay on a specific release, set `CENTLET_VERSION=0.1.0` in `.env` before pulling. Remove the setting to follow `latest` again. Check the [upgrade guide](docs/self-hosting.md#backups-and-updates) before changing versions.

## Feedback

[Report a bug or suggest a feature](https://github.com/buildneststudio/Centlet/issues/new). For bugs, include your Centlet version, operating system, steps to reproduce and what you expected. Issues are public. Use sample data and leave out real transactions, contact details, diagnostic archives, keys, codes and `.env` files.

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

For a full installation, run **scripts → Backup Centlet.bat** on Windows or `sh scripts/backup.sh` on macOS or Linux. If you started with two files, download [the Windows script](https://raw.githubusercontent.com/buildneststudio/Centlet/main/scripts/Backup%20Centlet.bat) or [the shell script](https://raw.githubusercontent.com/buildneststudio/Centlet/main/scripts/backup.sh) into a `scripts` subfolder first. This saves a PostgreSQL dump. Save the other three items separately.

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
| `app/compose.build.yaml` | Optional override for local development |
| `.env.example` | Blank settings template |

To run local source changes, use `docker compose -f compose.yaml -f app/compose.build.yaml up -d --build --wait`. Use a separate test project for development. See [Testing](docs/testing.md) and [Publishing a release](docs/releases.md).
