<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="app/public/assets/centlet-full-dark.svg">
    <img src="app/public/assets/centlet-full-light.svg" width="248" alt="Centlet">
  </picture>
</p>

<p align="center">
  Track income, spending, budgets, subscriptions, debts and warranties on your own server.
</p>

<p align="center">
  <a href="https://github.com/buildneststudio/Centlet/actions/workflows/release.yml"><img src="https://img.shields.io/github/actions/workflow/status/buildneststudio/Centlet/release.yml?branch=main&amp;label=build&amp;logo=githubactions&amp;logoColor=white" alt="Build status on main"></a>
  <a href="https://github.com/buildneststudio/Centlet/releases/latest"><img src="https://img.shields.io/github/v/release/buildneststudio/Centlet?label=release&amp;color=1063c8" alt="Latest release"></a>
  <a href="https://github.com/buildneststudio/Centlet/pkgs/container/centlet"><img src="https://raw.githubusercontent.com/buildneststudio/Centlet/refs/heads/badges/image-downloads.svg" alt="Container image downloads on GHCR" title="Total image downloads on GitHub, refreshed daily"></a>
  <a href="https://github.com/buildneststudio/Centlet/releases"><img src="https://img.shields.io/github/downloads/buildneststudio/Centlet/total?label=release%20downloads&amp;color=7151c7&amp;logo=github&amp;logoColor=white" alt="Release file downloads"></a>
  <a href="https://github.com/buildneststudio/Centlet/stargazers"><img src="https://img.shields.io/github/stars/buildneststudio/Centlet?style=flat&amp;label=%E2%98%85%20stars&amp;color=986800" alt="GitHub stars"></a>
  <br>
  <a href="#quick-start"><img src="https://img.shields.io/badge/Docker%20Compose-1063c8?logo=docker&amp;logoColor=white" alt="Docker Compose"></a>
  <a href="https://github.com/buildneststudio/Centlet/pkgs/container/centlet"><img src="https://img.shields.io/badge/Linux%20%C2%B7%20AMD64%20%2F%20ARM64-394454?logo=linux&amp;logoColor=white" alt="Linux · AMD64 / ARM64"></a>
  <a href="compose.yaml"><img src="https://img.shields.io/badge/PostgreSQL%2017-326794?logo=postgresql&amp;logoColor=white" alt="PostgreSQL 17"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/AGPL--3.0-157363?logo=gnu&amp;logoColor=white" alt="AGPL-3.0"></a>
</p>

<p align="center">
  <a href="https://github.com/buildneststudio/Centlet/releases/latest/download/Centlet-Docker.zip"><strong>Download Docker files</strong></a> &nbsp;·&nbsp;
  <a href="#features">Features</a> &nbsp;·&nbsp;
  <a href="#quick-start">Install&nbsp;&amp;&nbsp;update</a> &nbsp;·&nbsp;
  <a href="docs/using-centlet.md">User&nbsp;guide</a> &nbsp;·&nbsp;
  <a href="https://github.com/buildneststudio/Centlet/issues/new">Feedback</a>
</p>

<p align="center">
  <a href="https://demo.centlet.pro"><strong>Demo</strong></a> (coming soon) &nbsp;·&nbsp; Email <code>demo@centlet.com</code> &nbsp;·&nbsp; Password <code>#Centlet2026</code><br>
  Use sample data only in this shared account.
</p>

![Centlet on desktop in light mode with monthly spending and upcoming bills, alongside the mobile budget dashboard in dark mode](docs/screenshots/dashboard.png)

<details>
<summary><strong>More screenshots</strong> · Transactions, reports, backups and data transfers</summary>

[View the dark dashboard on desktop and mobile](docs/screenshots/dark-mode.png) or select a screenshot below to enlarge it.

| Transactions | Warranties |
| :---: | :---: |
| [![Money in and out by date with daily totals](docs/screenshots/transactions.jpg)](docs/screenshots/transactions.jpg) | [![Warranty coverage, expiry dates and open claims](docs/screenshots/warranties.jpg)](docs/screenshots/warranties.jpg) |
| **Grouped by category** | **Category details** |
| [![Category totals, entry counts and warranties](docs/screenshots/expenses.jpg)](docs/screenshots/expenses.jpg) | [![Grocery payments and remaining budget](docs/screenshots/category.jpg)](docs/screenshots/category.jpg) |
| **Monthly spending** | **Budget by category** |
| [![Spending over twelve months](docs/screenshots/spending.jpg)](docs/screenshots/spending.jpg) | [![Monthly budget and spending by category](docs/screenshots/budget.jpg)](docs/screenshots/budget.jpg) |
| **Subscriptions** | **Debt payments** |
| [![Subscription prices and renewal dates](docs/screenshots/subscriptions.jpg)](docs/screenshots/subscriptions.jpg) | [![Debt balances and installment progress](docs/screenshots/debts.jpg)](docs/screenshots/debts.jpg) |
| **Cash flow** | **PDF preview** |
| [![Cash flow from income to spending and remaining money](docs/screenshots/flow.jpg)](docs/screenshots/flow.jpg) | [![Monthly PDF overview with optional transaction details](docs/screenshots/report-pdf.jpg)](docs/screenshots/report-pdf.jpg) |
| **Backup manager** | **Excel export** |
| [![Verified backups on desktop and automatic backup settings on mobile](docs/screenshots/backup-manager.png)](docs/screenshots/backup-manager.png) | [![Excel export with original attachments included](docs/screenshots/export.jpg)](docs/screenshots/export.jpg) |
| **Import preview** | **Account logs** |
| [![Transaction rows ready to import](docs/screenshots/import.jpg)](docs/screenshots/import.jpg) | [![Account log files grouped by activity](docs/screenshots/logs.jpg)](docs/screenshots/logs.jpg) |

</details>

## Features

[<img src="docs/icons/entries.svg" width="26" align="absmiddle" alt="Transaction guide">](docs/using-centlet.md#record-entries-and-debts "Transaction guide") &nbsp;**Transactions** · See income and spending together, check daily totals or group by category.

[<img src="docs/icons/warranties.svg" width="26" align="absmiddle" alt="Warranty guide">](docs/using-centlet.md#track-a-warranty "Warranty guide") &nbsp;**Warranties** · Keep receipts with purchases, log claims and get a reminder 7 or 30 days before expiry.

[<img src="docs/icons/budgets.svg" width="26" align="absmiddle" alt="Budget guide">](docs/using-centlet.md#use-monthly-budgets "Budget guide") &nbsp;**Budgets** · Set monthly and category limits, then see how much you have left.

[<img src="docs/icons/subscriptions.svg" width="26" align="absmiddle" alt="Subscription price history">](docs/using-centlet.md#explore-reports "Subscription price history") &nbsp;**Subscriptions** · Check upcoming renewals, record payments and compare past prices.

[<img src="docs/icons/debts.svg" width="26" align="absmiddle" alt="Repayment guide">](docs/using-centlet.md#record-entries-and-debts "Repayment guide") &nbsp;**Debts** · Track money borrowed or lent, installment progress and outstanding balances.

[<img src="docs/icons/reports.svg" width="26" align="absmiddle" alt="Report guide">](docs/using-centlet.md#explore-reports "Report guide") &nbsp;**Reports** · Explore cash flow and [preview a PDF](docs/using-centlet.md#review-a-month) with or without individual transactions.

[<img src="docs/icons/reminders.svg" width="26" align="absmiddle" alt="Reminder setup">](docs/self-hosting.md#mail-and-reminders "Reminder setup") &nbsp;**Reminders** · Choose in-app, browser, email or Telegram alerts.

[<img src="docs/icons/accounts.svg" width="26" align="absmiddle" alt="Account settings">](docs/self-hosting.md#accounts-and-app-lock "Account settings") &nbsp;**Private accounts** · Each user has separate records and optional two-factor sign-in. Hosts can [close sign-ups](docs/self-hosting.md#control-sign-ups).

[<img src="docs/icons/backups.svg" width="26" align="absmiddle" alt="Backup and restore guide">](docs/self-hosting.md#backups-and-updates "Backup and restore guide") &nbsp;**Backup manager** · Schedule verified backups of records and receipts. Restore, download or delete a saved copy even when the schedule is paused.

[<img src="docs/icons/transfers.svg" width="26" align="absmiddle" alt="Import and export guide">](docs/using-centlet.md#import-and-export "Import and export guide") &nbsp;**Import and export** · Preview Excel or CSV imports. Export one year or your entire history, with optional images and PDFs.

<details>
<summary><strong>More features and settings</strong></summary>

- **Dashboard** · Compare spending with last month. On mobile, check income and remaining money directly below the chart.
- **Receipts** · Track uploads on the Save button. Zoom, share or download in the report viewer. Use [Attachment health](docs/self-hosting.md#backups-and-updates) to check for missing or damaged files.
- **Large accounts** · Centlet compresses account data at sign-in and sends only the changes when you save a subscription or debt.
- **Search and edits** · Filter by direction, source or category. Keep your place after editing and [undo eligible changes](docs/using-centlet.md#record-entries-and-debts) within 10 seconds.
- **Installment purchases** · Link a warranty to the item once. Only payments count as spending, and coverage stays on file after the last payment.
- **Personalization** · Choose category icons, a time zone and [one of 165 currencies](docs/self-hosting.md#account-currency). When switching currencies, keep your amounts or apply your own exchange rate.
- **Flexible budgets** · Change a limit for [one month or future months](docs/using-centlet.md#use-monthly-budgets). Track what you’ve spent and what’s left in each category.
- **Payment history** · Review automatic renewals and change a plan’s price without altering past charges. Partial payments and fixed installments update your debt balance and monthly totals.
- **Reports** · Start with this month or select [another period](docs/using-centlet.md#explore-reports). Scroll through the PDF, then download or share it. Notes and attachments stay out of the export.
- **Mobile** · [Install Centlet on iOS or Android](docs/using-centlet.md#add-centlet-to-your-phone). Choose light, dark or system mode.
- **Account security** · Set up an authenticator, save recovery codes, end other sessions or [lock this device with a PIN](docs/self-hosting.md#accounts-and-app-lock).
- **Backup and restore** · Choose hourly, daily or weekly backups. [Restore your account](docs/self-hosting.md#backups-and-updates) from a saved copy or a verified ZIP. After the server accepts the restore, you can sign out and check progress later.
- **Spreadsheet templates** · Start with an example row for transactions, subscriptions, debts, payments or warranties. Review additions and skipped rows before importing.
- **Diagnostics** · [Search account logs](docs/diagnostics.md) by request reference, filter warnings and errors, and download selected files.
- **Self-hosting** · Use the included PostgreSQL or [connect your own server](docs/self-hosting.md#external-postgresql). Centlet checks that the [storage folder](docs/self-hosting.md#storage-folder) matches the database before starting.

</details>

## Quick start

Use [Docker Desktop](https://www.docker.com/products/docker-desktop/) with Linux containers or Docker Engine with Compose. Centlet supports x86-64 and ARM64.

**First install** — [Download both files](https://github.com/buildneststudio/Centlet/releases/latest/download/Centlet-Docker.zip) and extract them into an empty folder. The ZIP contains only [`compose.yaml`](https://raw.githubusercontent.com/buildneststudio/Centlet/main/compose.yaml) and a blank [`.env`](https://raw.githubusercontent.com/buildneststudio/Centlet/main/.env.example). If downloading separately, save `.env.example` as `.env`. For real accounts, [set up email](#server-setup) first.

**Updating** — [Back up first](docs/self-hosting.md#backups-and-updates), then use your existing folder. Keep your `.env`, storage, keys and database volume. [Switching from a source build or bundled ZIP?](docs/self-hosting.md#switch-to-docker-updates)

Run the same two commands in that folder to install or update.

```sh
docker compose pull
docker compose up -d --wait
```

Open **[localhost:4175](http://localhost:4175/)**. On a new installation, choose **Sign up** to create your first account.

<details>
<summary><strong>Where do I get my verification code?</strong></summary>

With the default local setup, use a test address such as `alex@example.test`. Read the code in your terminal.

```sh
docker compose exec -T --user node web node server/inbox.js
```

Keep test mode local. Anyone with Docker access can read the test inbox.

</details>

## Server setup

PostgreSQL is included by default. To [use your own PostgreSQL server](docs/self-hosting.md#external-postgresql), fill in the five database fields in `.env` before the first start. Switching servers requires a separate data migration.

For real accounts, [configure email](docs/self-hosting.md#email) in `.env` **before the first sign-up**. Each user gets a private account with optional two-factor authentication.

Sign-ups are open by default. To [close sign-ups](docs/self-hosting.md#control-sign-ups) after creating your account, set `CENTLET_ALLOW_SIGNUPS=false` in `.env` and run `docker compose up -d --wait`. Upgrading from v0.2.1 or earlier? Use the [updated Compose file](compose.yaml) for this option and keep your existing `.env`.

[Hosting guide](docs/self-hosting.md) · [Backups](docs/self-hosting.md#backups-and-updates) · [Troubleshooting](docs/self-hosting.md#troubleshooting) · [Tests](docs/testing.md) · [Releases](docs/releases.md)

© 2026 Centlet contributors · [GNU AGPL v3 only](LICENSE)
