# SRC deployment guidance

**Authoritative deployment runbook:** [DEPLOY_SRC_CLOUDFLARE.md](DEPLOY_SRC_CLOUDFLARE.md)

This file is retained as a pointer for older links. The current architecture is a Cloudflare Pages static frontend, Render Node/Express API and PostgreSQL/Neon database for staging/UAT. Do not use the former browser-only prototype instructions below (retired).

Before any UAT deployment of the current security branch:
1. Review PR #14 and wait for latest Static checks, Node backend verification, Cloudflare Pages build and CodeQL results.
2. Back up the intended non-production database and inspect the migration ledger.
3. Apply all pending migrations using cd server && npm run migrate. Migrations 022 and 023 add the audit event store and shared authentication rate-limit buckets. Migration 023 is required before auth endpoints can pass the shared throttle; /ready checks both.
4. Confirm /ready returns {"status":"ready"} and test login, logout, password recovery and role-scoped pages.
5. Keep all live payment flags disabled. Use Razorpay Test Mode only for controlled tests.
6. Do not deploy the retained legacy Spring Boot backend.

The application remains staging/UAT only. See SECURITY_REMEDIATION_PLAN.md for outstanding release gates and SECURITY_TEST_PLAN.md for required evidence.
