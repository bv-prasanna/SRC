-- Email verification for newly registered accounts. Existing accounts remain verified
-- to avoid unexpectedly locking out established customers and administrators.
DO $
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema='public' AND table_name='app_users' AND column_name='email_verified_at'
 ) THEN
  ALTER TABLE app_users ADD COLUMN email_verified_at timestamptz;
  -- Preserve access for accounts that existed before verification was introduced.
  UPDATE app_users SET email_verified_at=now();
 END IF;
END $;

CREATE TABLE IF NOT EXISTS email_verification_tokens (
 token_hash char(64) PRIMARY KEY,
 user_id bigint NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL,
 used_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_verification_tokens_expiry_idx
 ON email_verification_tokens(expires_at);
