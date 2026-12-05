# SRC Node.js rollout status

Current code is **not production-ready**. This file is intended to prevent accidental deployment of incomplete commerce flows.

## Active business sections
- Crackers: catalogue and demo videos only; no online order, prebooking, collection scheduling, scheme signup or payment.
- Housekeeping: normal commerce candidate; currently product catalogue and purchase enquiries only.
- Stationery: normal commerce candidate; currently product catalogue and purchase enquiries only.
- Future sections can be added by admin; they must go through merchant/legal review before payment enablement.

## Database SQL order
Apply from the `server/` working directory to a new PostgreSQL database:
```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/001_init.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/002_business_sections.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/003_scheme_drafts.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/004_content.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/005_standard_orders.sql
```
The versioned migration runner is implemented in server/src/migrate.ts with advisory locking and a migration ledger. Current security branch adds migrations 022–027 (audit events, shared rate limits, email verification, administrator MFA and CSP reports). Back up first, inspect the ledger and apply through npm run migrate; verify /ready after applying. A tested rollback/schema-drift process remains required before production. `npm run maintenance:cleanup` provides explicit-confirmation retention cleanup for expired sessions/tokens, MFA challenges, rate-limit buckets and old CSP reports; audit events are retained.

## Current Node routes
- GET /health
- GET /api/catalog/sections
- GET /api/catalog/sections/:slug/products
- GET /api/catalog/products
- GET /api/catalog/categories
- GET /api/catalog/media
- GET /api/catalog/promotions
- POST /api/enquiries (only housekeeping/stationery; enquiry is not a sale)
- Admin product CRUD, section create/update, content creation, internal scheme draft management, enquiry listing

## Security controls currently present
- scrypt password hashes, signed JWTs and database-backed session revocation
- Database-backed role checks and staff section scopes
- AES-256-GCM PAN encryption and masked display helper
- Razorpay raw-body webhook signature checks; standard-order capture/event reservation now atomic on the security branch
- Shared PostgreSQL fixed-window rate limiting for auth, MFA, scheme-payment, admin and staff routes on the security branch
- TOTP MFA for Admin/Super Admin with encrypted secrets, single-use recovery codes, login challenge, 10-minute admin mutation step-up across admin, billing, staff and agent API groups and staged enforcement
- New-customer email verification with one-time expiring tokens and verification landing page
- CSP report-only baseline with privacy-minimized API report collector
- Append-only audit event store foundation; payment-capture audit record
- CodeQL workflow for JavaScript/TypeScript and Java

## Critical unfinished work
- MFA enforcement rollout (`SRC_ADMIN_MFA_REQUIRED=true` only after enrollment), step-up authentication, mail-delivery UAT and MFA reset/recovery support
- Persistent admin screens integrated with Node APIs; current demo role picker is not authentication
- Product categorization and product administration UX for three sections
- Stock availability, tax invoicing, customer addresses, delivery coverage and returns
- Housekeeping/stationery cart with authenticated checkout, gateway, refund, reconciliation and fulfillment
- Broader security audit coverage, distributed throttling on all sensitive routes, CSP/HSTS rollout, role/object-scope matrix, concurrency integration tests, measured coverage and real browser UAT
- Deployment to srcenterprises.in, DNS, backups and monitoring
- Crackers scheme requires independent legal review and payment-provider written permission before activation

Never expose server secrets, bearer tokens or provider credentials to browser users. Do not deploy this branch until migrations 022 through 027 are applied to the UAT database; /ready now checks these security schema requirements. Live payments remain disabled.
