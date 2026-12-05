# SRC Security Test Plan

## Test environments and safety
- Use isolated disposable PostgreSQL for integration and concurrency tests.
- Use Razorpay Test Mode credentials only; never use live keys.
- Use synthetic customer identities and PAN-shaped test values only; no real PAN/PII.
- Never run load, destructive, migration or webhook replay tests against production.
- Mask all credentials and provider payloads in CI artifacts.

## Required test suites

| ID | Area | Positive cases | Negative / abuse cases | Evidence |
|---|---|---|---|---|
| AUTH-01 | Passwords | scrypt hash verifies | wrong password, malformed hash, timing-safe comparison | unit tests |
| AUTH-02 | Sessions | active token accepted | expired/revoked token, disabled user, altered JWT | unit/integration |
| AUTH-03 | MFA | TOTP enrollment, encrypted secret, login challenge, recovery code | expired/replayed challenge, reused recovery code, invalid key, MFA downgrade | unit + PostgreSQL integration |
| AUTH-03A | Admin step-up | recent TOTP authorizes `/api/admin` mutation for 10 minutes | stale session, replayed code, missing step-up column, non-admin bypass | PostgreSQL integration |
| AUTH-04 | Email verification | new account receives and consumes one-time token | expired/reused token, account enumeration, resend flood, SMTP failure | unit + mail integration |
| RBAC-01 | Roles | allowed role accesses resource | CUSTOMER/AGENT cross-role access, inactive user | route matrix |
| RBAC-02 | Object scope | assigned staff sees permitted records | guessed IDs, other section/member/order | integration |
| RATE-01 | Shared limits | requests allowed within quota | multi-instance burst, reset boundary, spoofed forwarded IP | integration |
| PAY-01 | Signature | valid Razorpay HMAC accepted | missing/wrong signature, body tampering | unit |
| PAY-02 | Webhook idempotency | unique event processed once | concurrent duplicate, retry after rollback, out-of-order event | disposable PG |
| PAY-03 | Payment association | amount/currency/order/provider status match | mismatch, uncaptured payment, wrong order | integration |
| PAY-04 | State machine | legal capture transition | double capture, cancelled/refunded order capture | integration |
| PAN-01 | Encryption | ciphertext decrypts with correct key/AAD | wrong key, modified IV/tag/ciphertext, altered AAD | unit |
| PAN-02 | Privacy | only masked digits returned | ciphertext/full PAN in API/log/audit | integration/redaction |
| AUD-01 | Audit | safe event persisted | update/delete rejected; secret/PII metadata dropped | unit/integration |
| WEB-01 | Headers | report-only CSP reaches collector; headers present | CSP violation, insecure origin, framing | browser + report collector |
| DB-01 | Migrations | ordered idempotent migration ledger | partial failure rollback, concurrent migrator | disposable PG |
| OPS-01 | Recovery | restore to isolated DB | restore failure, missing key, missing env config | restore drill |
| SUP-01 | Supply chain | scans run on PR/schedule | vulnerable dependency, committed secret, vulnerable image | CI |

## Required authorization matrix

Test every protected route for: anonymous, CUSTOMER, AGENT with no scope, AGENT with correct scope, AGENT with wrong scope, ADMIN, SUPER_ADMIN, inactive user, expired session and revoked session. For object endpoints also test owner, non-owner, unknown ID and cross-section/tenant ID.

## Exit criteria
- All critical/high tests pass.
- No unresolved critical/high CodeQL, dependency, secret or container findings.
- Webhook concurrency/replay tests pass against PostgreSQL.
- Audit redaction and immutable-trigger tests pass.\n- MFA RFC TOTP vectors and authenticated encryption tests pass; PostgreSQL challenge/recovery replay tests pass.\n- Email verification end-to-end test proves expiry, one-time use and SMTP failure cleanup.\n- CSP report-only events arrive without retaining full URLs or query strings.
- Coverage thresholds are measured from CI; do not claim a percentage without the generated report.
- Independent DAST/penetration testing is completed before enabling live payments.
