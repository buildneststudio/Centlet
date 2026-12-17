# Centlet diagnostics

## Share a problem with support

1. Note the time, time zone, what you tried and what you expected. Wait a moment after reproducing the problem for buffered events to reach disk.
2. Sign in, unlock the app and open **Settings → Logs → View logs**. Refresh to get the latest file list. Only categories with events attributed to this account appear.
3. Search by file name or set the inclusive UTC date range. Open a file to see the newest events first, 50 at a time. The view stays anchored while new requests arrive. Reopen the file to include newer events. Use **Find** to search the selected snapshot for an event, code or request reference. **Warnings & errors** narrows the results. Expand an event for the full request ID and technical fields. **Files** returns to your selection.
4. Tick individual files, a whole folder or **Select all** for the current results. A dash means partial selection. Changing a filter clears the selection. Times and sizes reflect your account's events. Sizes describe readable content before compression. Active files can grow before download.
5. Choose **Download selected**. Extract the `centlet-logs-YYYY-MM-DD_HHMMSS.tar.gz` file locally and inspect the contents. A file previously compressed on the server appears as a regular `.log` inside the compressed archive.
6. Send only the files needed for the issue, through a private support channel you trust. Even technical timestamps and operation names can reveal patterns of use. The archive is unencrypted. Keep it private and delete it when no longer needed. Never send your storage directory, database dump, private keys, environment file or receipts.

Centlet does not upload diagnostics or contact support. An account archive includes a `manifest.json` with package version, UTC export time, Node version, OS family and architecture, PostgreSQL version, log policies, category names and basic health flags. It excludes installation paths and other accounts' events. Someone who cannot sign in can give the operator the time of the issue. A pre-login event with no verified account association stays on the host.

## Host storage

Compose binds `${CENTLET_STORAGE:-./storage}` to `/storage`. The same directory must remain mounted after container recreation, host restarts or updates. Follow the [storage move procedure](self-hosting.md#storage-folder) before changing paths. Give each installation a private, dedicated volume with a single Centlet writer. The web process consolidates events from its background worker. Do not share a writable log path across replicas. No network collector is required.

Centlet creates directories at startup, then creates daily JSON Lines files as events arrive. UTC dates and millisecond timestamps avoid local daylight saving changes. New directories request mode 0700 and files 0600. On Docker Desktop and other shared mounts, also restrict access on the host using filesystem permissions. Grant the Linux application user (UID 1000) access. Never serve the directory over HTTP.

| Directory under `logs/` | File prefix | Examples of events |
| --- | --- | --- |
| `application/` | `application` | Version, startup, shutdown, fixed-label request summaries, ledger saves, renewals, installment processing |
| `request/` | `request` | API action, status, outcome, elapsed milliseconds and request ID |
| `system/` | `system` | Startup checks, package version changes, policy, slow requests over two seconds outside bulk transfers and restores |
| `error/` | `system_error` | Errors, fatal failures, storage failures and dropped batches |
| `security/` | `security` | Access denials, throttling, PIN and password actions, factor management, diagnostic exports and DEBUG changes |
| `authentication/` | `authentication` | Login, logout, verification, session creation, expiry and revocation |
| `database/` | `database` | PostgreSQL migration results, connection, statement or commit errors |
| `backups/` | `backup` | Manual and automatic jobs, stages, record and file counts, ZIP size, elapsed time, failures, restore, pruning, downloads |
| `transfers/` | `transfers` | Template requests, previews, imports and exports, format, row counts, skips and files |
| `notifications/email/` | `email` | Verification and reminder delivery results |
| `notifications/telegram/` | `telegram` | Connection changes and reminder delivery |
| `scheduler/` | `scheduler` | Maintenance, job scheduling and paused delivery |
| `integrations/` | `integrations` | External delivery failures |
| `attachments/` | `attachments` | Queue wait, upload time, committed files, verification, unavailable files and cleanup |

A daily stream starts with a name such as `request_2026-12-13.log`. Size rotation adds `_1`, `_2` and so on. Gzip adds `.gz`. A private `.log.idx` sidecar holds pseudonymous account tags, offsets, lengths and timestamps. Keep indexes with their files. A missing index is rebuilt at startup. Previous `centlet-YYYY-MM-DD-web.jsonl` and worker files remain host-only and follow the age and space limits. They have no account association. Unrelated files are outside the policy.

The operator can correlate events across host files using a request ID. `scope` is derived using an installation key and an internal account ID. It is removed on read for previews and downloads. One identifier can link activity across days. Treat host logs and indexes as private. The app never provides a global log viewer, including for a DEBUG administrator.

## Investigate a backup

Find the reference from **Backup manager → Backup list** in the Backups file for the relevant UTC date. Match the full request ID across related events. The last stage indicates whether Centlet was reading records, checking files or verifying the ZIP. Check available disk space for `SPACE`, mount permissions for `PERMISSION` and the original uploads folder for `ATTACHMENT`. For `STORAGE_MISMATCH`, follow the [storage guide](self-hosting.md#storage-folder). Keep the original storage folder and keys intact.

For slow saves, compare `upload_wait` (waiting for buffer space), `upload_received` (reading the body) and the total request duration. Only `attachment_upload` confirms a committed upload. A busy queue returns `UPLOAD_BUSY` and keeps the editor open for retry.

For unavailable files, run **Settings → Backup & restore → Attachment health**. Check `FILE_REFERENCE` for an absent account entry, `FILE_MISSING` for an absent file, `FILE_UNREADABLE` for access errors, `FILE_DAMAGED` for failed integrity or format checks and `FILE_DECRYPT` for an encryption mismatch. Repeated reads of one file can create several log entries. A check cannot reconstruct lost originals.

If a restore loses its connection, check for a successful `restore_result` and reload your account before retrying. A cancelled HTTP request can coexist with a committed restore. A log helps identify the outcome. Recovery still requires a valid backup.

## Configuration and temporary DEBUG

Copy the desired lines from [the example environment](../.env.example) into `.env` next to `compose.yaml` and run `docker compose up -d --wait web`. Sizes use 1,048,576 bytes per MiB.

| Variable | Default | Meaning |
| --- | --- | --- |
| `CENTLET_STORAGE` | `./storage` | Persistent host folder |
| `CENTLET_LOG_LEVEL` | `info` | Minimum severity. DEBUG adds aggregated database statement count and time per eligible request. INFO includes API results and lifecycle events. WARN includes rejections and slow operations. ERROR records failures. FATAL records critical failures. The legacy `off` option suppresses ordinary events. Configuration notices and cleanup remain active. |
| `CENTLET_LOG_RETENTION_DAYS` | 30 | 1–365 UTC days including today |
| `CENTLET_LOG_COMPRESSION_ENABLED` | true | Set to `false` to leave inactive files uncompressed |
| `CENTLET_LOG_COMPRESSION_AFTER_DAYS` | 7 | 1–365 UTC days |
| `CENTLET_LOG_MAX_FILE_SIZE_MB` | 20 | 1–128 MiB before rotation |
| `CENTLET_LOG_MAX_TOTAL_SIZE_MB` | 500 | 1–102400 MiB for managed logs and indexes combined |
| `CENTLET_LOG_ADMIN_ID` | empty | Optional account UUID authorized to change the installation DEBUG timer |

To temporarily increase detail, the operator can verify a trusted account and set its exact UUID in `CENTLET_LOG_ADMIN_ID`. For example, an operator can look up the UUID locally in PostgreSQL using `SELECT id FROM users WHERE email = 'owner@example.org' AND ready;`. Keep that lookup private. No account receives this permission automatically.

The designated account opens **Settings → Logs → View logs → Temporary DEBUG**, chooses 15 minutes, 30 minutes, 1 hour or 24 hours and selects **Apply**. The change affects all processes in this installation. Select **Off** and apply to end early. Expiration or a restart restores the configured threshold. Refresh for current status. A permanent `CENTLET_LOG_LEVEL=debug` also applies after expiration. Leave the baseline at INFO for routine use.

## Retention and recovery

- The writer checks at startup, hourly and across UTC midnight. Compression applies to inactive files only. Oldest eligible logs are removed first at the size cap, with a preference for preserving error, authentication and security events on the same day. The app warns at 85% of the limit. Actual history may be shorter than the retention period.
- Reads pin selected files during use. An active download sees a bounded snapshot. A streamed export holds no temporary archive on the server. Retry with a smaller selection if a file rotated, the link expired or the transfer exceeded five minutes. Up to two operations per account and eight active account slots are allowed. Each archive accepts up to 8,192 files.
- Keep spare space for gzip work files, database writes and backups. Technical logs are best effort. Each process buffers up to 4,096 events and normally flushes each second or at 512 queued events. A crash, sustained overload, full disk or permission problem can lose technical events. Repeated storage warnings are throttled in Docker. A log failure does not bypass transaction checks.
- For missing logs, first check the UTC dates, account, level, delivery mode and storage path. Check `docker compose ps`, `docker compose logs --tail=50 web db`, free disk space and permissions. Fix ownership, space or the mount and restart the web service. A broken file may need operator review. Preserve a private copy before repair. Never edit active files, copy another installation's files into the directory or replace paths with links. Database server, image build and reverse proxy logs have independent retention and access controls.
- Log fields follow an allowlist. Errors retain a fixed description, approved codes and selected source basenames with line numbers. No arbitrary exception strings, SQL, cookies, credentials, headers, query strings, message text, attachments or financial amounts are copied into support files. The projection runs again on read. Successful polling, static assets and page interactions do not produce individual log events. See the [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) for general operational precautions.

## Financial history

PostgreSQL triggers record inserts, edits and deletes of records and meaningful preference changes in `financial_audit`. The runtime cannot directly read, insert, change, truncate or delete this history under the installed permissions. In [single-login external mode](self-hosting.md#external-postgresql) the login owns the schema and can change those permissions. Use a separate setup owner to keep schema changes out of the runtime login. The same database transaction covers the change and its audit entry. If a write fails or the response is interrupted, reload before retrying to confirm the committed state.

The database stores the user and record IDs, operation, UTC-capable timestamp, transaction and request references, source, fingerprints and encrypted projections of approved financial fields. Debt snapshots include installment IDs, dates and amounts. Categories include names. Notes, attachments and credentials are excluded. Ordinary preferences and reminder options are stored as structured fields. A connected flag represents Telegram. The recurring source describes the automatic marker in a newly created payment. It is not proof that a bank paid a charge.

Existing records acquire a snapshot on their next write. Older values can have only a fingerprint. Restoring an account creates new history for the replacement. History is outside log cleanup, personal ZIP exports and support downloads. Include the database and original keys in operator backups. History grows with changes, especially bulk restores, currency conversions and long payment schedules. Monitor database size and define a separate, reviewed retention and deletion policy for your deployment. There is no automatic purge of the audit table, including after account removal.
