# SRC Security Remediation Plan and Completion Tracker

**Owner:** SRC engineering  
**Baseline:** PR #14 source assessment  
**Last updated:** 2026-12-05  
**Target:** 98% of applicable, testable product/security requirements with no waived critical/high security controls.

## Current verified status

This is a source/CI status, not a production certification. Percentages are not asserted until the requirements inventory and test evidence are complete.

| Workstream | Current state | Evidence / next gate |
|---|---|---|
| Password hashing and session revocation | Implemented | scrypt, JWT validation, DB session digest; add rotation policy |
| Role authorization and staff scopes | Implemented baseline | Add complete route × role × ownership matrix |
| PAN encryption | Implemented baseline | AES-256-GCM; add key rotation and restore rehearsal |
| Scheme TEST/live separation | Implemented | readiness endpoint reported testEnabled true/liveEnabled false by operator; preserve live-off gate |
| Standard payment webhook transaction | Implemented on security branch | event ID reservation + capture + stock/invoice changes share transaction; add PostgreSQL concurrency tests |
| Audit event foundation | Implemented on security branch | migration 022, immutable trigger, allowlisted writer, payment-captured event; broaden event coverage |
| CodeQL | Workflow added in PR #14 | Initial PR run succeeded; triage findings and enable repository alerts |
| Admin MFA | TOTP implemented on branch | AES-256-GCM encrypted TOTP secret, one-time hashed recovery codes, login challenge, replay protection; staged enforcement via `SRC_ADMIN_MFA_REQUIRED=true`; step-up/reset workflow and UAT validation remain |
| Email verification | Implemented for new customer registrations on branch | migration 024, hashed single-use 24-hour token, verify/resend APIs and static verification page; SMTP configuration and end-to-end mail/UAT tests remain |
| Shared/distributed rate limiting | Implemented for auth, scheme-payment, admin and staff route groups on security branch | migration 023 + atomic PostgreSQL fixed-window counters; CI unit tests; multi-instance integration verification remains |
| CSP/HSTS | CSP report-only baseline added | migrations 026, API report collector and Cloudflare report-only header; review reports, tune and enforce CSP; HSTS only after HTTPS validation |
| Supply-chain scans | Partial | CodeQL only; add dependency review, secret scanning and image scan |
| Recovery/operations | Unverified | Neon PITR, restore drill, alerting and incident runbooks |
| Independent security testing | Not performed | DAST and scoped penetration test before live launch |

## Implementation sequence

### Gate A — security foundations (current PR)
- [x] Source assessment and prioritized findings.
- [x] CodeQL workflow for JavaScript/TypeScript and Java.
- [x] Atomic standard payment webhook event reservation and capture.
- [x] Append-only audit event table and safe metadata writer.
- [x] Payment-captured event audit record.
- [x] CI build, tests, static checks and CodeQL completed successfully on the previous PR head; rerun after the latest route-throttling commit.
- [ ] Disposable-Postgres integration test for duplicate/concurrent webhook delivery.
- [ ] Migration 022 reviewed and applied in non-production UAT.

### Gate B — identity and privileged access
- [ ] Mandatory MFA for ADMIN and SUPER_ADMIN.
- [ ] Hashed, single-use recovery codes and MFA reset audit.
- [ ] Step-up authentication for role changes, PAN access/export and payment administration.
- [ ] Email verification for new accounts; no silent privilege escalation.
- [ ] Session inventory, revoke-all, inactivity/absolute lifetime policy and JWT key rotation.
- [ ] Negative tests for bypass, replay, expired challenge, recovery and session revocation.

### Gate C — abuse prevention and audit coverage
- [x] Shared PostgreSQL rate limiter with atomic fixed-window upsert for authentication routes (migration 023).
- [x] Shared throttling covers password recovery, scheme-payment initiation, admin/staff API groups and MFA endpoints.\n- [ ] Multi-instance verification, account/IP combination controls, cleanup and route-specific tuning.
- [ ] Separate limits for login, registration, reset, verification, OTP, payment and admin operations.
- [ ] Account/IP combination controls, lockout safeguards and privacy-conscious retention.
- [ ] Audit login success/failure, role/scope changes, KYC/PAN access, exports, scheme changes, refunds and admin actions.
- [ ] Redaction tests prove secrets, PAN, OTP, passwords and bearer tokens never enter logs/audit metadata.

### Gate D — payment and data integrity
- [x] Standard payment webhook event reservation and capture are one transaction on this branch.
- [ ] Concurrent duplicate webhook and provider retry integration tests.
- [ ] Verify payment/order association, amount, currency, captured status and provider event identity.
- [ ] Scheme webhook lifecycle/replay/out-of-order tests; retain provider event uniqueness.
- [ ] Reconciliation queue for ambiguous provider outcomes, refunds and chargebacks.
- [ ] PAN key versioning, controlled re-encryption, dual-key rollback and restore drill.
- [ ] Confirm payment state machine prevents illegal transitions.

### Gate E — browser, infrastructure and supply chain
- [ ] Frontend inventory of inline scripts, third-party origins, token storage and PII caching.
- [ ] CSP report-only first; fix violations, then enforce tested policy.
- [ ] HSTS only after all production subdomains are HTTPS-only.
- [ ] Exact CORS allowlist and verified proxy trust chain.
- [ ] Dependency review, secret scanning, container scanning and lockfile strategy.
- [ ] Pin GitHub Actions to immutable SHAs after workflow compatibility review.
- [ ] Neon least-privilege roles, TLS, PITR/retention and tested restore.
- [ ] Structured logs, request IDs, redaction, metrics and alerts.

### Gate F — release assurance
- [ ] Full Node unit/integration suite and coverage report.
- [ ] Java backend retired or separately hardened; it must not deploy with legacy defaults.
- [ ] Route/role/tenant authorization matrix all pass.
- [ ] DAST and independent penetration test findings triaged.
- [ ] UAT sign-off, deployment/rollback runbooks and incident response drill.
- [ ] Provider/legal written approval before any live scheme or fireworks-related collection.
- [ ] Live payment feature flags remain false until all approvals and release gates pass.

## Migration prerequisites

The current security branch adds additive migrations `022_security_audit_events.sql` through `026_csp_reports.sql` (audit events, shared rate limits, email verification, admin MFA and CSP reports). Before deploying the branch to the existing Render API, apply migrations 022 and 023 to the intended non-production database using the established migration runner and a verified backup. The authentication middleware now fails closed with HTTP 503 if the shared rate-limit table is absent or unavailable; do not deploy the code before migration 023 is applied. Configure `SRC_MFA_ENCRYPTION_KEY` (32 random bytes as 64 hex characters), SMTP settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, optional credentials) and `APP_PUBLIC_URL` before deploying. The API refuses to start without the MFA encryption key. Enroll every ADMIN/SUPER_ADMIN, securely store their one-time recovery codes, then set `SRC_ADMIN_MFA_REQUIRED=true`. Validate the migration ledger and `/ready` after migrations. Do not apply these migrations to production without a reviewed change/backup/rollback plan.

## Release safety invariants

1. Keep `SRC_PAYMENTS_ENABLED=false`.
2. Keep `SRC_SCHEME_SUBSCRIPTIONS_ENABLED=false`.
3. Use `SRC_SCHEME_PAYMENT_TEST_MODE_ENABLED=true` only for controlled test-mode UAT; otherwise set false.
4. Keep readiness `liveEnabled=false`; do not configure live credentials during remediation.
5. Never run test/seed/migration commands against customer production data without an approved change, backup and rollback plan.
6. Never expose credentials, JWTs, PAN, OTPs or webhook secrets in logs, source, screenshots or chat.
7. Do not deploy the legacy Spring Boot service until separately secured.

## Definition of Done

A control is complete only when code, migration, documentation, positive tests, negative tests, CI evidence and operational instructions exist. A passing static scan alone is not proof of security. Any critical/high issue blocks production release; the 98% target cannot override that rule.
