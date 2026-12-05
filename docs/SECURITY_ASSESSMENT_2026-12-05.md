# SRC Enterprises — Security Assessment and Remediation Plan

**Assessment date:** 2026-12-05  
**Repository:** \`bv-prasanna/SRC\`, branch \`main\`  
**Scope:** Cloudflare Pages, Node/Express API, Neon/PostgreSQL migrations, Razorpay integrations, Render configuration, CI, and retained Spring Boot backend.

**Assessment limitation:** Source-code review only. No authenticated penetration test, live infrastructure configuration review, database inspection, or provider-side verification was performed. This is not a security certification.

## Executive assessment

SRC has useful security foundations: server-side role checks backed by active database sessions, scrypt password hashing, signed 12-hour JWTs with revocable session digests, strict Zod validation in key flows, parameterized SQL, Helmet, selected rate limits, AES-256-GCM PAN encryption, raw-body Razorpay webhook verification, scheme-event deduplication, and a fail-closed TEST-only scheme payment gate.

**SRC is not yet cleared for production customer data or live payments.** This branch adds atomic standard-payment webhook event reservation + order capture and an append-only audit-event store with allowlisted metadata. Admin TOTP MFA and new-account email verification are now implemented on this branch, with staged enforcement and integration validation still required. Shared rate limits cover auth, MFA, scheme-payment, admin and staff route groups. A report-only CSP and privacy-minimized report collector are present; enforcement, HSTS, broad audit coverage, dependency/secret scanning, operational reconciliation, and backup/restore evidence remain incomplete or unverified.

## Existing controls observed

| Area | Source evidence | Status |
|---|---|---|
| Password storage | \`server/src/identity.ts\`: scrypt, per-password random salt, timing-safe comparison | Implemented |
| Sessions | \`server/src/jwt.ts\`: HS256, issuer/audience, 12-hour expiry, 48-byte secret minimum | Implemented; rotation plan needed |
| Revocation | \`server/src/access.ts\`: JWT jti digest checked against active DB session and active user | Implemented |
| RBAC | \`requireRole\` checks database role on each protected request | Implemented; route/scope matrix needed |
| Validation | Zod on identity, catalogue, checkout and scheme payment flows | Partial; inventory all routes |
| SQL safety | Reviewed query paths use parameterized SQL | Positive; full scan needed |
| HTTP headers | Helmet plus Cloudflare \`_headers\` with nosniff, referrer policy, frame denial and permissions policy | Partial; CSP/HSTS absent from static headers |
| Rate limits | PostgreSQL fixed-window shared counters for auth, MFA, scheme-payment, admin and staff route groups (migration 023) | Partial; multi-instance tests and route-specific tuning required |
| PAN | AES-256-GCM, random IV, membership-code AAD, last-four masking helper | Implemented; key lifecycle/access review needed |
| Scheme payments | Explicit TEST flag, requires \`rzp_test_\`, readiness hardcodes live false | Strong fail-closed control |
| Scheme webhook | Raw-body HMAC, event ID, unique event record and transaction | Implemented; replay/state tests need expansion |
| Standard-order webhook | Raw-body HMAC; this branch reserves event ID and captures order/inventory in one DB transaction | Implemented in branch; concurrency/replay tests required |
| Migrations | Advisory lock and migration ledger | Implemented; operational rollback/runbook needed |
| Container | Multi-stage Node 22 Alpine, non-root runtime user | Positive; digest pinning/image scan needed |
| CI | Static checks, Node tests and new PR/push/scheduled CodeQL workflow in PR #14 | Workflow passed once on PR #14; findings still require triage |

## Findings and remediation priorities

### High — before production customer data or privileged operations

1. **Admin MFA staged:** this branch implements TOTP enrollment/login challenge, AES-256-GCM encrypted secrets, hashed single-use recovery codes and TOTP replay protection. Set `SRC_ADMIN_MFA_REQUIRED=true` only after every existing administrator has enrolled. Step-up authentication for sensitive actions and PostgreSQL integration tests remain.
2. **Email verification implemented for new accounts:** migration 024 adds a nullable verified timestamp (existing users are backfilled as verified); new registrations get hashed one-time 24-hour tokens, resend and verify endpoints. Configure SMTP and validate mail delivery, expiry and resend abuse before rollout.
3. **Rate limiting partially remediated:** this branch adds shared PostgreSQL fixed-window throttling for authentication routes. Apply migration 023 before deployment. Extend the shared limiter to scheme-payment initiation and sensitive admin mutations; add account dimensions, cleanup/retention and multi-instance integration tests.
4. **Standard payment webhook is not atomic:** in \`server/src/commerce.ts\`, duplicate-event lookup, capture/inventory transaction and event insertion are separate. Reserve the unique event ID and apply payment/order/inventory state in one transaction with row locks; test concurrent duplicates and out-of-order delivery.
5. **Audit trail partially implemented:** this branch adds an append-only `security_audit_events` table, mutation-rejection trigger, allowlisted metadata writer and payment-captured audit event. Extend coverage to auth, role/scope changes, PAN access, member exports, scheme edits, refunds/reconciliation and privileged actions. Include actor, action, target, timestamp, request ID and safe metadata. Never log passwords, bearer tokens, PAN, OTPs, API keys, webhook secrets or full payment payloads.
6. **Browser policy incomplete:** Cloudflare \`_headers\` has no explicit CSP or HSTS. Inventory inline scripts/styles and third-party origins; deploy CSP report-only, resolve violations, then enforce. Add HSTS only after every relevant subdomain is HTTPS-only. Do not guess a CSP that breaks Razorpay or current pages.
7. **Secrets/key lifecycle:** document JWT rotation (currently invalidates sessions), PAN key rotation/re-encryption and restore procedure, Razorpay key/webhook rotation. Never replace the PAN key while encrypted customer rows exist.
8. **Backup/restore evidence:** verify Neon backup/PITR, retention, TLS, least-privilege roles and alerts; complete and document a restore drill.
9. **Object-level authorization:** review every \`scopedAccess\`, role, agent assignment and workspace endpoint for cross-user/cross-tenant access. Add role × route × ownership/scope negative tests.
10. **Browser token/data storage:** inspect all frontend pages for localStorage/sessionStorage use of bearer tokens or PII. Prefer in-memory tokens or secure HttpOnly cookies with CSRF protections; sensitive API responses must use \`Cache-Control: no-store\`.

### Medium

11. Add CodeQL for JavaScript/TypeScript and Java, dependency review, lockfile enforcement, secret scanning and container scanning. Pin Actions to immutable commit SHAs as a follow-up.
12. Add structured JSON logs, correlation IDs, redaction, retention and alerts for auth abuse, webhook failures, payment backlog, DB saturation and repeated 5xx.
13. Add standard-goods payment reconciliation, refund/chargeback workflow, stock-reservation expiry and provider-vs-database reconciliation before real fulfillment.
14. The retained \`backend/\` Spring Boot code has HTTP Basic auth, CSRF disabled, in-memory admin users and JPA \`ddl-auto:update\` defaults. Current Render blueprint deploys \`server/Dockerfile\`, not this backend. Mark the Spring backend retired/non-deployable or harden it independently; never deploy with defaults.
15. \`TRUST_PROXY=true\` currently sets Express trust proxy to one hop. Verify Render/Cloudflare topology and trust only known proxy hops. Keep CORS restricted to exact approved origins and explicit methods/headers.
16. Pin Node image digest, use reproducible lockfile installs (\`npm ci\`), scan image, set resource limits and verify graceful shutdown/read-only filesystem where practical.

## Immediate safety settings

- Keep \`SRC_PAYMENTS_ENABLED=false\`.
- Keep \`SRC_SCHEME_SUBSCRIPTIONS_ENABLED=false\`.
- Keep \`SRC_SCHEME_PAYMENT_TEST_MODE_ENABLED=true\` only during controlled UAT; otherwise set it to \`false\`.
- Keep \`liveEnabled=false\`; do not add live keys or enable live collection.
- Never use real customer PAN/PII in UAT.
- Never run destructive migrations, seed scripts or integration tests against customer data.
- Never put secrets in chat, screenshots, GitHub, logs or source files.
- Do not deploy the legacy Spring backend.

## Closure evidence checklist

- [ ] CodeQL findings clean or triaged
- [ ] Dependency and secret scans enabled and findings triaged
- [ ] Node unit and integration suites pass
- [ ] Java backend formally retired or independently secured/tested
- [x] Admin TOTP MFA and new-account email verification implemented on branch (integration/UAT tests pending)
- [ ] Shared rate limiting verified across instances
- [ ] Role/scope authorization matrix tested for all routes
- [x] Standard payment webhook event reservation and order capture share one transaction (branch implementation)
- [ ] Concurrent duplicate and out-of-order webhook integration tests pass
- [ ] Scheme webhook replay, duplicate and out-of-order tests pass
- [x] CSP report-only baseline and collector implemented; [ ] violations reviewed and policy enforced
- [ ] Audit events and sensitive-data redaction tested
- [ ] Database restore drill completed
- [ ] Secret rotation and PAN key recovery procedure tested
- [ ] Independent DAST/penetration test completed
- [ ] Live payment remains disabled pending provider/legal approval and operational readiness

## BuildPro parity

Treat security as part of Definition of Done: CI evidence, negative tests, consistent API errors/statuses, auditable role changes, environment separation, rollback runbooks and acceptance criteria for every security change. This report records SRC source findings; it does not claim BuildPro-specific controls are present until implementation and evidence are verified in SRC.
