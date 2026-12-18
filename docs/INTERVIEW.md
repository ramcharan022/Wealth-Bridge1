# WealthBridge interview guide

## 60-second explanation

WealthBridge is a full-stack financial comparison and application management platform. React provides user and administrator dashboards, Express exposes REST APIs, and MongoDB stores users, financial products, applications and notifications. Users compare illustrative products, calculate estimated payments and submit applications. Administrators review documents and update application status. Socket.IO delivers updates. The browser uses HTTP-only JWT cookies, CSRF checks and optional authenticator-based two-factor authentication.

## Questions to practice

| Question | Answer |
|---|---|
| Why React? | Reusable components and state-driven dashboards. |
| Why Express? | Routing, validation, middleware and REST API implementation. |
| Why MongoDB? | Flexible product and application documents, references and indexes. |
| How does login work? | Verify bcrypt password, verify OTP if enabled, issue signed JWT in HTTP-only cookie. |
| Why HTTP-only cookies? | Browser JavaScript cannot directly read the session cookie. XSS remains a risk. |
| How do you prevent CSRF? | SameSite Strict cookies, custom verification header and restricted origins. |
| How does logout work? | Persist a token digest in the revocation registry, disconnect matching sockets and clear the cookie. |
| How does 2FA work? | Time-based six-digit codes, encrypted secret, atomic counter update and hashed one-use recovery codes. |
| What happens when 2FA changes? | Increment account session version and rotate current cookie; older sessions fail validation. |
| How is authorization enforced? | Server middleware checks active account and role; user application queries are scoped to owner. |
| How are uploads protected? | Private storage, file limits and signature validation, authenticated download routes. |
| How do notifications work? | Persist notification in MongoDB and emit to the authenticated user's Socket.IO room. |
| How is deployment designed? | Build React, serve static assets and API from Express on one origin, connect to Atlas. |
| What are the limitations? | Illustrative catalog, partial localization, optional services need credentials, persistent uploads require durable storage. |

## Database entities

User: account, role, status, security settings. Bank and product collections: loan, investment and insurance details. Application: applicant reference, product reference, documents, status and history. Notification: user reference and read status. ActivityLog: administrator audit events. AdminInvitation: hashed invitation token and expiry. RevokedSession: token digest and expiry.

## Demo checklist

Use synthetic data and a disposable account. Register, log in, compare products, calculate EMI, submit an application with a synthetic document, review it as an administrator, verify notification and history, log out. Test 2FA separately and save recovery codes privately. Never show credentials or real financial documents.

Explain the features you personally understand and have verified. Do not claim real banking integration, measured performance gains, or production certification.
