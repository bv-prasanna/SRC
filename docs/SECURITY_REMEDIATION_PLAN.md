# SRC Security Remediation Plan and Completion Tracker

**Owner:** SRC engineering  
**Baseline:** PR #14 source assessment  
**Last updated:** 2026-12-05  
**Target:** 98% of applicable, testable requirements, with no waived critical/high security controls.

## Current verified status

This is source-code implementation status, not production certification. CI and operational evidence must be completed before release.

| Workstream | Current state | Evidence / next gate |
|---|---|---|
| Password hashing and session revocation | Implemented | scrypt, signed JWT and DB session digest; key rotation policy remains |
| Role authorization and staff scopes | Baseline implemented | Complete route × role × ownership/scope matrix remains |
| PAN encryption | Baseline implemented | AES-256-GCM; key rotation and restore rehearsal remain |
| Scheme TEST/live separation | Implemented | Keep live payment flags disabled |
| Standard payment webhook transaction | Implemented on branch | Event reservation and capture share transaction; PostgreSQL concurrency tests remain |
| Audit event foundation | Implemented on branch | Append-only table, trigger, allowlisted writer; broaden event coverage |
| CodeQL | Workflow added | Initial run succeeded; latest head checks pending and findings need triage |
| Administrator MFA | TOTP flow implemented on branch | Encrypted seeds, one-time recovery codes, login challenge, replay protection and 10-minute step-up for admin mutations under `/api/admin`, `/api/billing`, `/api/staff` and `/api/agent`; extend to privileged non-admin routes and complete UAT |
| New-account email verification | Implemented on branch | Hashed one-time 24-hour tokens, resend API and verification page; SMTP end-to-end test remains |
| Shared rate limiting | Implemented on branch | PostgreSQL buckets for auth, MFA, scheme payment, admin and staff; multi-instance tests and cleanup remain |
| CSP/HSTS | CSP report-only implemented | Privacy-minimized collector and report storage; tune/enforce CSP; HSTS deferred pending HTTPS verification |
| Supply-chain scans | Workflows added on branch | npm audit, Gitleaks and Trivy image scan plus weekly Dependabot updates; latest run and findings triage pending |
| Recovery/operations | Unverified | Backup/PITR review, restore drill, alerts and incident runbooks remain |
| Independent security testing | Not performed | DAST and scoped penetration test required before live launch |

## Implementation sequence

### Gate A — security foundations
- [x] Source assessment, threat model and prioritized findings.
- [x] CodeQL workflow for JavaScript/TypeScript and Java.
- [x] Atomic standard-payment webhook event reservation and capture.
- [x] Append-only audit-event table and safe metadata writer.
- [x] Shared PostgreSQL rate-limit foundation.
- [ ] PostgreSQL integration tests for duplicate/concurrent webhook delivery.
- [ ] Migration review and application in non-production UAT.

### Gate B — identity and privileged access
- [x] TOTP MFA enrollment and login challenge for ADMIN and SUPER_ADMIN; enrollment revokes pre-MFA sessions.
- [x] AES-256-GCM encrypted TOTP seeds and hashed, single-use recovery codes.
- [x] MFA replay protection, recovery-code rotation, audited break-glass Super Admin reset CLI and audit events.
- [x] New customer email verification with one-time, expiring token and resend API.
- [ ] Configure mail delivery and test verification email end to end.
- [ ] Enroll every existing administrator and store recovery codes securely.
- [ ] Set `SRC_ADMIN_MFA_REQUIRED=true` only after all administrators have enrolled.
- [x] Recent TOTP step-up for admin mutations under `/api/admin`, `/api/billing`, `/api/staff` and `/api/agent`; 10-minute expiry, shared rate limit and audit event.\n- [ ] Verify every high-risk route, including any privileged endpoint outside the covered API groups.
- [ ] Audited MFA device reset/recovery support and PostgreSQL concurrency tests.
- [ ] Session inventory, revoke-all, inactivity/absolute lifetime policy and JWT key rotation.

### Gate C — abuse prevention and audit coverage
- [x] Shared PostgreSQL fixed-window rate limiting for auth and password recovery.
- [x] Shared throttling for MFA, scheme-payment, admin and staff route groups.
- [ ] Multi-instance tests, account/IP combination controls and route-specific tuning.
- [x] Explicit safe cleanup command for expired sessions, reset/verification tokens, MFA challenges, rate-limit buckets and 90-day CSP reports; append-only audit events are retained.
- [ ] Audit role/scope changes, KYC/PAN access, exports, scheme changes, refunds and privileged actions.
- [ ] Verify secrets, PAN, OTPs, passwords and bearer tokens never enter logs or audit metadata.

### Gate D — payment and data integrity
- [x] Standard payment webhook event reservation and capture share one transaction on this branch.
- [ ] Concurrent duplicate webhook and provider retry integration tests.
- [ ] Scheme webhook replay/out-of-order tests.
- [ ] Reconciliation queue for ambiguous provider outcomes, refunds and chargebacks.
- [ ] PAN key versioning, controlled re-encryption, dual-key rollback and restore drill.
- [ ] Verify payment state machine prevents illegal transitions.

### Gate E — browser, infrastructure and supply chain
- [x] CSP report-only baseline, rate-limited report collector and privacy-minimized storage.
- [ ] Review browser reports, tune allowed sources, then enforce CSP.
- [ ] HSTS only after every production subdomain is verified HTTPS-only.
- [ ] Verify exact CORS allowlist and trusted proxy chain.
- [x] Add npm dependency audit, Gitleaks secret scan, Trivy container scan and weekly Dependabot updates.\n- [ ] Review latest scan results, remediate or document advisories, and pin GitHub Actions to immutable commit SHAs.
- [ ] Neon least-privilege roles, TLS, PITR/retention and tested restore.
- [ ] Structured logs, request IDs, redaction, metrics and alerts.

### Gate F — release assurance
- [ ] Full Node unit/integration suite and measured coverage report.
- [ ] Java backend retired or separately hardened; never deploy with legacy defaults.
- [ ] Route/role/object-scope authorization matrix passes.
- [ ] DAST and independent penetration-test findings triaged.
- [ ] UAT sign-off, deployment/rollback runbooks and incident response drill.
- [ ] Provider/legal approval before any live scheme or fireworks-related collection.
- [ ] Live payment flags remain false until all approvals and release gates pass.

## Migration and environment prerequisites

This branch adds migrations `022`–`027`: audit events, shared rate limits, email verification, administrator MFA and CSP reports. Back up the non-production database, inspect the migration ledger and run `npm run migrate` from `server/`. The API readiness check requires the new tables.

Configure:
- `SRC_MFA_ENCRYPTION_KEY`: 32 random bytes encoded as 64 hex characters; back it up securely.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, optional `SMTP_USER`/`SMTP_PASS`, and `APP_PUBLIC_URL`.
- `SRC_ADMIN_MFA_REQUIRED=false` during administrator enrollment; set true only after every ADMIN/SUPER_ADMIN has enrolled and stored recovery codes.

Do not apply migrations to production without an approved change, verified backup and rollback plan.

## Release safety invariants

1. Keep `SRC_PAYMENTS_ENABLED=false`.
2. Keep `SRC_SCHEME_SUBSCRIPTIONS_ENABLED=false`.
3. Use scheme TEST mode only for controlled test UAT; otherwise keep it false.
4. Keep `liveEnabled=false`; do not configure live credentials during remediation.
5. Never run test/seed/migration commands against customer production data without an approved change, backup and rollback plan.
6. Never expose credentials, JWTs, PAN, OTPs or webhook secrets in logs, source, screenshots or chat.
7. Do not deploy the legacy Spring Boot service until separately secured.

## Definition of Done

A control is complete only when code, migration, documentation, positive tests, negative tests, CI evidence and operational instructions exist. A passing static scan alone is not proof of security. Any critical/high issue blocks production release; the 98% target cannot override that rule.
