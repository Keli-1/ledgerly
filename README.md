# Ledgerly — Envelope budgeting

![Screenshot](docs/screenshot.webp)

Give every cedi a job: plan each month's money before spending it, across all your accounts.

**Live demo:** https://keli-ledgerly.onrender.com *(free hosting: the first visit after a quiet spell can take up to a minute to wake up, and demo data resets then)*

## Features
- Accounts (bank, mobile money, cash, savings, credit) and transfers
- Monthly budget with rollover and Ready to Assign
- CSV import with duplicate detection and auto-categorisation
- Reports: income vs spending, spending by category, net worth

## Demo accounts
Password for all: `password` (there are one-click buttons on the login page)

| Role | Email |
|------|-------|
| Demo budget | demo@ledgerly.test |

## Tech
- **Back end:** Node.js 22 with zero npm dependencies: a custom HTTP router, built-in `node:sqlite` database, scrypt password hashing, HMAC-signed tokens, role and ownership checks on every route
- **Front end:** vanilla JavaScript single-page app with hash routing and escaped HTML templates

## Run locally
```bash
node server.js          # http://localhost:3009
```
Requires Node.js 22.5+. The database (`data/app.db`) is created and filled with demo data on first start.

## Credits
Original code by [Ernest Kekeli Wemegah](https://keli-1.github.io), inspired by the features of Actual Budget. Photos from [Unsplash](https://unsplash.com).
