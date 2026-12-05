# SRC Security Architecture and Threat Model

## System boundaries
- Browser storefront and staff/admin pages are static assets delivered by Cloudflare Pages.
- Node/Express API runs on Render and owns authentication, authorization, business rules, payment verification and database access.
- PostgreSQL/Neon stores accounts, sessions, orders, inventory, scheme memberships, payment events and audit records.
- Razorpay is an external payment processor. Provider webhooks enter through raw-body API routes and must be authenticated before processing.
- SMTP is an external delivery dependency for password recovery and other account notifications.
- The retained Spring Boot backend is not the current Render deployment target and must not be deployed with its legacy defaults.

## Assets requiring protection
1. Account credentials, password-reset tokens, session/JWT material.
2. Staff roles, permissions, customer ownership and scheme/member records.
3. PAN ciphertext, PAN last-four value, consent and member contact/address data.
4. Order totals, payment references, inventory reservations and fulfillment state.
5. Razorpay API credentials, webhook signing secrets, PAN encryption key, JWT secret and database credentials.
6. Audit history, deployment configuration, migration history and backup material.

## Trust boundaries and controls
| Boundary | Main threats | Required controls |
|---|---|---|
| Browser → API | spoofed identity, CSRF, XSS, token theft, oversized payloads | TLS, strict schemas, secure token handling, CSP, CORS allowlist, no-store on PII |
| API → database | SQL injection, privilege escalation, data leakage, concurrency races | parameterized SQL, least-privilege DB role, transactions, row locks, migrations |
| API → Razorpay | credential theft, wrong amount/order, timeouts, duplicate requests | server-side amount calculation, TLS, secret storage, bounded timeout, reconciliation |
| Razorpay → API | forged webhook, replay, duplicate/out-of-order delivery | raw-body HMAC, provider event ID uniqueness, atomic transaction, legal state machine |
| Staff → privileged API | horizontal/vertical privilege escalation, scope bypass | DB-backed role checks, object ownership, scoped permissions, mandatory admin MFA |
| API → logs/audit | accidental PAN/secret leakage, tampering | allowlisted metadata, append-only table, access control, retention and redaction |
| CI → deploy | vulnerable dependency, secret in commit, compromised action | CodeQL, dependency/secret/image scans, pinned actions, protected branches and review |
| Operations → database | destructive migration, unavailable key, failed restore | backups/PITR, migration lock, tested restore, key escrow/rotation procedure |

## Threat scenarios and expected defenses

### T1 — Credential stuffing and brute force
**Impact:** account takeover and privilege abuse.  
**Controls present:** scrypt password hashing; generic invalid-credential response; database-backed shared auth throttling on this branch.  
**Remaining:** MFA for privileged accounts, per-account throttling, lockout/recovery abuse tests, anomaly alerts.

### T2 — Privilege escalation or IDOR
**Impact:** staff or customer reads/modifies another user's orders, member records or business section.  
**Controls present:** active DB session validation, role checks, staff section scopes, some owner predicates.  
**Remaining:** route-by-route authorization inventory and negative matrix tests for every role and object owner/scope.

### T3 — Forged or replayed payment webhook
**Impact:** unpaid order marked paid, inventory deducted twice, fulfillment triggered incorrectly.  
**Controls present:** raw-body HMAC verification; event reservation and order/inventory capture now share one transaction on this branch; immutable payment audit record.  
**Remaining:** disposable-PostgreSQL concurrent duplicate/retry/out-of-order tests, reconciliation of ambiguous provider outcomes, explicit refund/chargeback handling.

### T4 — PAN disclosure or encryption-key loss
**Impact:** sensitive identity data exposure or permanent inability to decrypt legitimate records.  
**Controls present:** AES-256-GCM, random IV, membership-code AAD, masked display helper.  
**Remaining:** verify every read/export path, key versioning, controlled re-encryption, restricted operator access and restore rehearsal with key recovery.

### T5 — API abuse through distributed instances
**Impact:** brute-force and OTP/payment abuse bypasses per-process counters.  
**Controls present:** shared PostgreSQL fixed-window limiter on auth routes on this branch; fail-closed if storage unavailable.  
**Remaining:** extend to password recovery, scheme payment and sensitive admin actions; test simultaneous requests across multiple API instances; define retention cleanup.

### T6 — Browser script injection and data exfiltration
**Impact:** stolen tokens, user data, malicious checkout overlay.  
**Controls present:** Helmet defaults, frame denial and basic static response headers.  
**Remaining:** inventory inline scripts/third parties, CSP report-only rollout and enforcement, browser storage audit, HSTS after HTTPS topology verification.

### T7 — CI/dependency compromise
**Impact:** malicious code or vulnerable package reaches deployed service.  
**Controls present:** CodeQL workflow for JavaScript/TypeScript and Java in PR #14.  
**Remaining:** dependency review, secret scanning, container scanning, immutable action SHAs, branch protection and reviewed deployment permissions.

### T8 — Migration/backup failure
**Impact:** downtime, inconsistent schema, unrecoverable PAN/customer records.  
**Controls present:** migration ledger and advisory lock.  
**Remaining:** least-privilege database roles, Neon retention/PITR evidence, restore drill, rollback runbook, key recovery test.

## Data classification and logging rules
- **Restricted:** passwords, reset tokens, JWTs, API/webhook secrets, PAN, PAN ciphertext and database credentials. Never log or expose.
- **Sensitive:** email, phone, address, membership identifiers, payment details. Minimize, mask and use no-store responses.
- **Internal:** role changes, event IDs, order IDs and operational states. Log only with purpose, actor and retention controls.
- Audit metadata is allowlisted in code; never pass request bodies or full provider payloads to audit logging.

## Security assumptions requiring operator verification
- Render, Cloudflare, Neon and Razorpay account MFA and least-privilege access are enabled.
- Production domains are HTTPS-only before HSTS is enabled.
- Render proxy topology matches the configured Express trust-proxy policy.
- Database backups/PITR are enabled at the selected plan and can be restored.
- Razorpay has approved the actual business model before any live scheme collection.
- Live payment flags and credentials remain disabled during UAT.

## Release decision
The architecture is **not production-approved** until all high-risk items in `SECURITY_REMEDIATION_PLAN.md` are closed with test evidence and independent security testing. A code scan or readiness endpoint alone is not sufficient.
