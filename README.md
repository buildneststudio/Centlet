<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="app/public/assets/centlet-full-dark.svg">
    <img src="app/public/assets/centlet-full-light.svg" width="248" alt="Centlet">
  </picture>
</p>

<p align="center">
  Track spending, plan budgets and manage subscriptions and debts on your own server.
</p>

<p align="center">
  <a href="https://github.com/buildneststudio/Centlet/actions/workflows/release.yml"><img src="https://img.shields.io/github/actions/workflow/status/buildneststudio/Centlet/release.yml?branch=main&amp;label=build&amp;logo=githubactions&amp;logoColor=white" alt="Build status on main"></a>
  <a href="https://github.com/buildneststudio/Centlet/releases/latest"><img src="https://img.shields.io/github/v/release/buildneststudio/Centlet?label=release&amp;color=1063c8" alt="Latest release"></a>
  <a href="https://github.com/buildneststudio/Centlet/pkgs/container/centlet"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Fbuildneststudio%2FCentlet%2Fcentlet&amp;query=%24.downloadCount&amp;label=image%20downloads&amp;color=0969c3&amp;logo=docker&amp;logoColor=white" alt="Container image downloads on GHCR"></a>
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
<summary><strong>More screenshots</strong> · Categories, payments and PDF reports</summary>

[View the dark dashboard on desktop and mobile](docs/screenshots/dark-mode.png) or select a screenshot below to enlarge it.

| Expenses by category | Category details |
| :---: | :---: |
| [![Grouped expenses with totals and spending shares](docs/screenshots/expenses.jpg)](docs/screenshots/expenses.jpg) | [![Grocery payments and remaining budget](docs/screenshots/category.jpg)](docs/screenshots/category.jpg) |
| **Monthly spending** | **Budget by category** |
| [![Spending over twelve months](docs/screenshots/spending.jpg)](docs/screenshots/spending.jpg) | [![Monthly budget and spending by category](docs/screenshots/budget.jpg)](docs/screenshots/budget.jpg) |
| **Subscriptions** | **Debt payments** |
| [![Subscription prices and renewal dates](docs/screenshots/subscriptions.jpg)](docs/screenshots/subscriptions.jpg) | [![Debt balances and installment progress](docs/screenshots/debts.jpg)](docs/screenshots/debts.jpg) |
| **Cash flow** | **PDF preview** |
| [![Cash flow from income to spending and remaining money](docs/screenshots/flow.jpg)](docs/screenshots/flow.jpg) | [![Monthly PDF overview with optional transaction details](docs/screenshots/report-pdf.jpg)](docs/screenshots/report-pdf.jpg) |

</details>

## Features

[<img src="docs/icons/entries.svg" width="26" align="absmiddle" alt="Entry guide">](docs/using-centlet.md#record-entries-and-debts "Entry guide") &nbsp;**Expenses & income** · Track entries, group expenses by category and attach receipts.

[<img src="docs/icons/budgets.svg" width="26" align="absmiddle" alt="Budget guide">](docs/using-centlet.md#use-monthly-budgets "Budget guide") &nbsp;**Budgets** · Set a monthly total, category limits or both.

[<img src="docs/icons/subscriptions.svg" width="26" align="absmiddle" alt="Subscription price history">](docs/using-centlet.md#explore-reports "Subscription price history") &nbsp;**Subscriptions** · See price changes and upcoming renewals.

[<img src="docs/icons/debts.svg" width="26" align="absmiddle" alt="Repayment guide">](docs/using-centlet.md#record-entries-and-debts "Repayment guide") &nbsp;**Debts** · Track what you owe and what others owe you.

[<img src="docs/icons/reports.svg" width="26" align="absmiddle" alt="Report guide">](docs/using-centlet.md#explore-reports "Report guide") &nbsp;**Reports** · Compare spending, income and cash flow. [Export a PDF](docs/using-centlet.md#review-a-month) for any period.

[<img src="docs/icons/reminders.svg" width="26" align="absmiddle" alt="Reminder setup">](docs/self-hosting.md#mail-and-reminders "Reminder setup") &nbsp;**Reminders** · Choose in-app, browser, email or Telegram alerts.

[<img src="docs/icons/accounts.svg" width="26" align="absmiddle" alt="Account settings">](docs/self-hosting.md#accounts-and-app-lock "Account settings") &nbsp;**Private accounts** · Keep records separate. Add two-factor sign-in.

[<img src="docs/icons/backups.svg" width="26" align="absmiddle" alt="Backup and restore guide">](docs/self-hosting.md#backups-and-updates "Backup and restore guide") &nbsp;**Backups** · Schedule backups and include receipts in ZIP downloads.

<details>
<summary><strong>More features and settings</strong></summary>

- **Dashboard** · Compare spending with last month and open a category to see its budget and payments.
- **Everyday edits** · Zoom in on a receipt, keep your place after saving and [undo eligible changes](docs/using-centlet.md#record-entries-and-debts) within 10 seconds.
- **Search and filters** · Search notes, filter by category or browse months by activity type.
- **Personalization** · Choose category icons, a time zone and [one of 165 currencies](docs/self-hosting.md#account-currency). When switching currencies, keep your amounts or apply your own exchange rate.
- **Flexible budgets** · Change a limit for [one month or future months](docs/using-centlet.md#use-monthly-budgets). Track what you’ve spent and what’s left in each category.
- **Payment history** · Review automatic renewals and change a plan’s price without altering past charges. Partial payments and fixed installments update your debt balance and monthly totals.
- **Reports** · Compare past and projected subscription payments, see category trends and follow your income through the cash flow diagram. Choose [rolling periods, calendar years or custom dates](docs/using-centlet.md#explore-reports).
- **Mobile** · [Install Centlet on iOS or Android](docs/using-centlet.md#add-centlet-to-your-phone). Choose light, dark or system mode.
- **Account security** · Set up an authenticator, save recovery codes, end other sessions or [lock this device with a PIN](docs/self-hosting.md#accounts-and-app-lock).
- **Backup and restore** · Save copies hourly, daily or weekly. [Restore your account](docs/self-hosting.md#backups-and-updates) from a saved copy or an uploaded ZIP.
- **Self-hosting** · Run Centlet with PostgreSQL in Docker Compose. Configure [email and Telegram](docs/self-hosting.md#mail-and-reminders), choose a [storage folder](docs/self-hosting.md#storage-folder) and [download your own logs](docs/diagnostics.md).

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

Open **[localhost:4175](http://localhost:4175/)** and choose **Sign up**.

<details>
<summary><strong>Where do I get my verification code?</strong></summary>

With the default local setup, use a test address such as `alex@example.test`. Read the code in your terminal.

```sh
docker compose exec -T --user node web node server/inbox.js
```

Keep test mode local. Anyone with Docker access can read the test inbox.

</details>

## Server setup

For real accounts, [configure email](docs/self-hosting.md#email) in `.env` **before the first sign-up**. Each user gets a private account with optional two-factor authentication.

[Hosting guide](docs/self-hosting.md) · [Backups](docs/self-hosting.md#backups-and-updates) · [Troubleshooting](docs/self-hosting.md#troubleshooting) · [Tests](docs/testing.md) · [Releases](docs/releases.md)

© 2026 Centlet contributors · [GNU AGPL v3 only](LICENSE)
