# WealthBridge — Financial Comparison & Application Management

A full-stack portfolio application for comparing loans, investments and insurance, submitting applications, and managing review workflows. Catalog data is illustrative, not live financial quotes or lending decisions.

## Features

- React user and administrator dashboards, search and product comparison.
- EMI, SIP, FD and RD calculators, budgeting and rule-based recommendations.
- Application tracking, private document uploads, administrator review and browser OCR.
- MongoDB notifications and authenticated Socket.IO updates.
- Password hashing, role-based access, HTTP-only cookies, CSRF checks, JWT revocation and authenticator-based 2FA with recovery codes.
- Dark mode and partial English, Hindi and Telugu localization.
- Optional Claude assistant, SMTP delivery, Redis catalog cache and BullMQ email worker; these require separate configuration.

## Architecture

```mermaid
flowchart LR
  B[React browser] -->|Same-origin REST / session cookie| E[Express API]
  B <-->|Socket.IO| E
  E --> M[(MongoDB)]
  E --> D[Private document directory]
  E -. optional .-> A[Claude API]
  E -. optional .-> R[Redis / BullMQ]
  R -. optional worker .-> S[SMTP]
```

The Vite development server proxies API and socket traffic to Express. In production Express serves the compiled React frontend from the same origin.

## Local setup

Use Node.js 22.19.0 and a running MongoDB instance.

```sh
npm ci
npm --prefix frontend ci
```

Copy .env.example to .env (PowerShell: `Copy-Item .env.example .env`). Set MONGODB_URI, a private random JWT_SECRET of at least 32 characters, and CLIENT_ORIGIN=http://localhost:5173. Never commit .env. Generate a secret privately using `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.

```sh
npm run seed
npm test
npm run build
npm run dev
```

Seed inserts missing illustrative catalog entries; it does not reset the database or create a sample user. Register a user with an @gmail.com address. To bootstrap an administrator, privately configure ADMIN_NAME, ADMIN_EMAIL (@admin.com), ADMIN_PASSWORD (12+ characters) and run npm run create-admin. Remove bootstrap credentials afterward. Further administrator registration requires an invitation.

Frontend: http://localhost:5173. API: http://localhost:5000. Health: /api/health.

## Application workflow

Submitted → Documents Under Review → Bank Review → Approved → Disbursed. Rejection is supported at permitted review stages. Status changes record history and notify the applicant.

## Deployment on Render with MongoDB Atlas

1. Create an Atlas database and a dedicated database user with read/write access to the application database. Configure network access for the hosting service. Prefer restricted outbound IP ranges when available.
2. Create a Render Node web service connected to this repository and select the fix/production-readiness branch until the reviewed changes are merged.
3. Build: `npm ci && npm --prefix frontend ci && npm run build`. Start: `npm start`. Health check: `/api/health`.
4. Configure NODE_VERSION=22.19.0, NODE_ENV=production, TRUST_PROXY=true, MONGODB_URI (Atlas connection string), JWT_SECRET (private random value), and CLIENT_ORIGIN (exact HTTPS service origin without trailing slash).
5. For persistent document uploads, attach a private persistent disk on a supported paid plan and set UPLOAD_DIRECTORY to a directory on that disk. Without it, uploaded files may disappear on restart or redeploy. Use only synthetic documents in a temporary demo.
6. Seed the intended demo database and bootstrap an administrator using a secure environment with access to Atlas. Do not expose credentials or administrator invitations in the public demo.
7. Check health, registration, login, reload, product comparison, applications, admin review, logout, and 2FA with a disposable test account.

Optional AI, email and queue services can remain disabled for the portfolio demo. See .env.example for configuration. Keep JWT_SECRET stable: the current authenticator encryption derives its key from it, so rotation requires a migration.

## Testing and limitations

Run npm test and npm run build before deployment. Automated tests cover access control, uploads, workflow transitions, cookies, CSRF, revocation and TOTP primitives; database mocks do not replace real database and browser testing. The latest 2FA and localization changes require verification. This is a portfolio demonstration, not a certified financial service.

## Screenshots and live demo

Live URL and screenshots will be added after deployment and browser verification. Suggested screenshots: product comparison, calculators, user application tracking and admin review, using synthetic data only.

## Interview preparation

See [the interview guide](docs/INTERVIEW.md) for architecture, API, database and security discussion points.
