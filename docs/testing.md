# Testing Centlet

[Back to setup](../README.md) · [Self-hosting guide](self-hosting.md)

These checks are for developers. Running the app requires none of these steps. Run commands from the project folder and keep test projects separate from real accounts.

## Unit and installer tests

With Node.js 24 installed, run `node --test tests/unit/*.test.cjs` in the project folder. These checks use in-memory fixtures and temporary directories. They cover the ledger, dates, budgets, settings, logging, and the contents of both installers. No database or npm install is required.

## Accounts and browser

To check the PostgreSQL switch first, run `node --test tests/integration/postgres-config.cjs` on a host with Docker Compose. This renders fresh, legacy, external and isolated test configurations without starting containers or loading your real `.env`.

Use a new PowerShell window for the following commands. The separate project name, key directory and port keep the test data away from the default installation.

```powershell
$env:CENTLET_PORT = '4195'
$env:COMPOSE_ENV_FILES = '.env.example'
$env:CENTLET_BUNDLED_DB = '1'
$env:CENTLET_DB_HOST = $env:CENTLET_DB_PORT = $env:CENTLET_DB_NAME = ''
$env:CENTLET_DB_USER = $env:CENTLET_DB_PASSWORD = $env:CENTLET_DB_SSL = ''
$env:CENTLET_DB_OWNER = $env:CENTLET_DB_OWNER_PASSWORD = ''
$env:CENTLET_ALLOW_SIGNUPS = 'true'
$env:CENTLET_PUBLIC_ORIGIN = 'http://localhost:4195'
$env:CENTLET_TUNNEL_ORIGIN = ''
$env:SMTP_HOST = $env:SMTP_FROM = $env:SMTP_USER = $env:SMTP_PASSWORD = ''
$env:TELEGRAM_ACCOUNT_EMAIL = $env:TELEGRAM_CHAT_ID = $env:TELEGRAM_BOT_TOKEN = ''
$env:CENTLET_KEYS = "$env:USERPROFILE\.centlet\centlet-check"
$env:CENTLET_TRUSTED_PROXY = ''
$env:CENTLET_STORAGE = "$env:TEMP/centlet-check-storage"
$env:CENTLET_LOG_ADMIN_ID = [guid]::NewGuid().ToString()
New-Item -ItemType Directory -Force -Path "$env:CENTLET_KEYS/app","$env:CENTLET_KEYS/admin"
docker compose -p centlet-check -f compose.yaml -f app/compose.build.yaml up -d --build --wait --remove-orphans
Get-Content -Raw -Encoding utf8 tests/integration/accounts.cjs | docker compose -p centlet-check exec -T --user node web node
Get-Content -Raw -Encoding utf8 tests/integration/diagnostics.cjs | docker compose -p centlet-check exec -T --user node web node
Get-Content -Raw -Encoding utf8 tests/load/logging.cjs | docker compose -p centlet-check exec -T --user node web node
```

To check closed sign-ups on this test stack, run the following after the account tests. Reopen sign-ups before running browser tests.

```powershell
$env:CENTLET_ALLOW_SIGNUPS = 'false'
docker compose -p centlet-check -f compose.yaml -f app/compose.build.yaml up -d --wait web
Get-Content -Raw -Encoding utf8 tests/integration/accounts.cjs | docker compose -p centlet-check exec -T --user node web node - --closed
$env:CENTLET_ALLOW_SIGNUPS = 'true'
docker compose -p centlet-check -f compose.yaml -f app/compose.build.yaml up -d --wait web
```

The startup and reminder processes share the web container. The account suite checks email verification, password rules, optional 2FA, recovery codes, session revocation, account isolation, conflicting saves, scheduled retention, archive integrity and late attachment recovery. It also simulates a failed Telegram delivery and checks that retrying leaves the successful email alone.

Set `-e TEST_RECORDS=100100` before `--user node` in the account integration command to exercise a large ledger. With at least 10,000 entries the suite times 20 creates, 20 edits and 20 deletions through the local HTTP API. It reports median, 95th percentile and maximum times in milliseconds, then checks the ledger and revision. These timings exclude browser rendering and file uploads.

The diagnostic integration suite uses disposable accounts, including the temporary administrator ID above. It checks scope, locked sessions, archive selection, pagination, audit rollback, role permissions and the DEBUG switch. For a second run without a designated administrator, clear the environment override and recreate the QA web container. Use a new UUID for each administrator run.

The logging load suite writes 100,000 synthetic events into a temporary directory in the test mount. It verifies counts, rotation, selected gzip and active files, link rejection and simulated notification results. One storage warning is expected during the link test. The measurement covers the logging component alone. The separate account workload below exercises more of the application.

For the optional browser suite, install Microsoft Edge and make Playwright available to Node. Keep the isolated site running on `http://localhost:4195` and run `node tests/e2e/browser.cjs`. It creates synthetic accounts and checks receipt zoom, diagnostic selections, date controls, archive downloads, delayed responses, interrupted saves and stale tabs. It checks scrolling over the list and in the page margin, verifies the final row clears the dock, edits row 119 of a 129-entry category, releases a long press, undoes a deletion, edits a renewal on the second report page and downloads a PDF with transaction details. For final device checks, try pinch zoom and sharing a report on a phone with synthetic data.

When finished, remove only the disposable project with `docker compose -p centlet-check down --volumes`. Delete only its generated `%USERPROFILE%\.centlet\centlet-check` folder and close the PowerShell window to discard temporary settings.

## Storage and transfer checks

Run this PowerShell example from the repository. Use a disposable project with synthetic data. The test intentionally moves a test marker and a test receipt temporarily, so run it only on this isolated stack. The stack has its own database, keys and storage and publishes no ports.

```powershell
$qa = @('compose','-p','centlet-transfer-check','--env-file','.env.example','-f','compose.yaml','-f','app/compose.build.yaml','-f','tests/load/compose.yaml')
docker @qa up --build -d --wait
Get-Content -Raw -Encoding UTF8 tests/integration/transfers.cjs | docker @qa exec -T -e QA_TRANSFERS=large web node -
Get-Content -Raw -Encoding UTF8 tests/load/overlap.cjs | docker @qa exec -T --user node web node -
```

Omit `-e QA_TRANSFERS=large` for a short run. The large run covers 120,000 transactions across 10 years, 120 plans and debts, 120 warranties and 385 attachments. One expense holds five 10 MiB PDFs. The checks compare exported bytes, verify one-use account-bound downloads, restore into a separate test account, check for a missing file and its recovery, reject incomplete backups and repeat a 10,000-row import. The overlap test starts two full five-file saves at once, requires both to succeed without retry and compares all ten downloads to the originals. When finished, remove only the disposable stack with `docker @qa down --volumes`.

The short run also checks all five Excel templates, the unchanged sample safeguard, a 10,000-row Excel preview, a confirmed import, and direct and ZIP workbook exports.

### Full backup volume test

Use a fresh, isolated transfer stack as above. Allow at least 45 GiB of free disk space. The full run generates one million synthetic transactions, one category and 1,024 distinct encrypted 10 MiB PDFs. It checks progress, rejects a duplicate request, signs out and back in, verifies the ZIP, restores the ledger and compares every file against its original SHA-256. Use `smoke` in place of `10GiB` to run with 1,000 transactions and five PDFs. No existing account or external database is required.

```powershell
Get-Content -Raw -Encoding UTF8 tests/load/backup-volume.cjs | docker @qa exec -T --user node -e QA_BACKUP_VOLUME=10GiB web node -
```

The smoke run sends all five 10 MiB PDFs in one authenticated save, checks the wire size and the saved transaction, then verifies all five hashes after backup and restore. The full run measures server backup and restore independently of browser performance. Remove the disposable stack after verification.

## Optional capacity test

Use a fresh terminal and a Docker Compose version that supports `!override` and `!reset`. This resource-intensive run creates its own database and keys and publishes no ports. The tests generate synthetic users and records. Run it on a machine with spare capacity.

```sh
docker compose -p centlet-capacity -f compose.yaml -f app/compose.build.yaml -f tests/load/compose.yaml up -d --build --wait --remove-orphans
docker compose -p centlet-capacity -f compose.yaml -f app/compose.build.yaml -f tests/load/compose.yaml exec -T --user node web node /qa/run.cjs
```

The runner checks a population of 100,000 test accounts, session lookups, sign-ins, concurrent edits and mixed traffic. The population size measures stored users. Interpret it separately from simultaneous sign-ins, error rates and response times. Some tests exercise server functions directly and omit the HTTP rate limiter. A local run cannot establish a public deployment’s maximum user count.

The mixed runs use full-ledger edits to preserve the baseline. To compare the current single-transaction editor at the same peak rates, run this additional check while the isolated project is still running. It schedules 40 sign-ins, 40 edits and 1,000 session checks per second for 25 seconds. The sign-in step calls the authentication function directly. State, logout, edits and session checks use loopback HTTP. A full queue of 256 pending operations is a test failure. Check the completed count, backlog and mismatches alongside the latency percentiles.

```sh
docker compose -p centlet-capacity -f compose.yaml -f app/compose.build.yaml -f tests/load/compose.yaml exec -T -e CENTLET_SYNTHETIC=yes -e QA_HTTP=yes -e QA_MIXED=yes -e QA_PEAK=yes -e QA_SINGLE_EDIT=yes --user node web node < tests/load/concurrency.cjs
```

A `backlog` error means the load generator reached its limit of 256 pending operations and skipped a scheduled request. Count those as missed throughput even if every completed response matched.

Clean up only the capacity project after reviewing its output.

```sh
docker compose -p centlet-capacity -f compose.yaml -f tests/load/compose.yaml down --volumes
```
