# WealthBridge

WealthBridge is a React and Express application backed by MongoDB. The Express server serves the built frontend in production and exposes authenticated REST and Socket.IO APIs.

## Local setup

1. Install Node.js 20 or newer and run `npm install` in this directory.
2. Run `npm --prefix frontend install`.
3. Copy `.env.example` to `.env`. Set a private random `JWT_SECRET` of at least 32 characters and configure `MONGODB_URI`.
4. Start MongoDB locally or provide a reachable MongoDB URI.
5. Run `npm run create-admin` with `ADMIN_NAME`, `ADMIN_EMAIL` (`@admin.com`), and a unique `ADMIN_PASSWORD` (at least 12 characters) set in `.env`.
6. Run `npm run dev`. The React app is at `http://localhost:5173` and the API is at `http://localhost:5000`.

To create a user account, register with an `@gmail.com` address. Admin registration requires a single-use invitation created by a signed-in administrator under Settings. Admins may also be bootstrapped with the explicit CLI command above.

For production, run `npm run build` and `npm start`; configure `CLIENT_ORIGIN`, MongoDB, and a production-grade JWT secret in the environment. Uploaded documents are stored under `uploads/applications` and are not served from a public static directory.

## Application workflow

`Submitted → Documents Under Review → Bank Review → Approved → Disbursed`, with `Rejected` supported from the review stages. Each status change records the previous status, new status, administrator, timestamp, and remarks. Notifications are stored in MongoDB and delivered to the owner's Socket.IO room.

The `npm run seed` command is intended for local demo data only; it clears existing collections before inserting sample products and a sample user. Do not run it against production data.

## Production checks
Use Node 20+, a remote MongoDB URI, NODE_ENV=production, a private JWT_SECRET, and CLIENT_ORIGIN set to the deployed origin. Build with `npm ci && npm --prefix frontend ci && npm run build`, then start with `npm start`. Health endpoint: `/api/health`. Set UPLOAD_DIRECTORY to a private persistent disk path. Demo reset requires ALLOW_DESTRUCTIVE_SEED=true and DEMO_USER_PASSWORD (12+ characters), and is blocked in production. Stop duplicate Vite processes before starting development.
