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
  <a href="https://github.com/buildneststudio/Centlet/actions/workflows/release.yml"><img src="https://github.com/buildneststudio/Centlet/actions/workflows/release.yml/badge.svg?branch=main" alt="Build status"></a>
  <a href="https://github.com/buildneststudio/Centlet/releases/latest"><img src="https://img.shields.io/github/v/release/buildneststudio/Centlet?color=2563eb&amp;label=release" alt="Latest release"></a>
  <a href="https://github.com/buildneststudio/Centlet/pkgs/container/centlet"><img src="https://img.shields.io/badge/Docker-GHCR-2563eb?logo=docker&amp;logoColor=white" alt="Docker image on GHCR"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-16a34a" alt="AGPL v3 license"></a>
</p>

<p align="center">
  <a href="https://github.com/buildneststudio/Centlet/releases/latest/download/Centlet-Docker.zip"><strong>Download Docker files</strong></a> &nbsp;·&nbsp;
  <a href="#quick-start">Install &amp; update</a> &nbsp;·&nbsp;
  <a href="docs/using-centlet.md">User guide</a> &nbsp;·&nbsp;
  <a href="https://github.com/buildneststudio/Centlet/issues/new">Feedback</a>
</p>

<p align="center">
  <a href="https://demo.centlet.pro"><strong>Demo</strong></a> (coming soon) &nbsp;·&nbsp; Email <code>demo@centlet.com</code> &nbsp;·&nbsp; Password <code>#Centlet2026</code><br>
  Use sample data only in this shared account.
</p>

![Centlet on desktop in light mode with monthly spending and upcoming bills, alongside the mobile budget dashboard in dark mode](docs/screenshots/dashboard.png)

<details>
<summary><strong>More screenshots</strong> · Expenses, subscriptions, debts and reports</summary>

Select a screenshot to view it at full size.

| Expenses | Subscriptions |
| :---: | :---: |
| [![Expenses by date and category](docs/screenshots/expenses.jpg)](docs/screenshots/expenses.jpg) | [![Subscription prices and renewal dates](docs/screenshots/subscriptions.jpg)](docs/screenshots/subscriptions.jpg) |
| **Monthly spending** | **Budget by category** |
| [![Spending over twelve months](docs/screenshots/spending.jpg)](docs/screenshots/spending.jpg) | [![Monthly budget and spending by category](docs/screenshots/budget.jpg)](docs/screenshots/budget.jpg) |
| **Debt payments** | **Cash flow** |
| [![Debt balances and installment progress](docs/screenshots/debts.jpg)](docs/screenshots/debts.jpg) | [![Cash flow from income to spending and savings](docs/screenshots/flow.jpg)](docs/screenshots/flow.jpg) |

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
