ALTER TABLE app_users
 ADD COLUMN IF NOT EXISTS mfa_enabled boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS mfa_secret_ciphertext text,
 ADD COLUMN IF NOT EXISTS mfa_pending_secret_ciphertext text,
 ADD COLUMN IF NOT EXISTS mfa_last_used_step bigint NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS user_mfa_recovery_codes (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id bigint NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 code_hash char(64) NOT NULL,
 used_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,code_hash)
);
CREATE INDEX IF NOT EXISTS user_mfa_recovery_codes_user_idx
 ON user_mfa_recovery_codes(user_id) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS mfa_login_challenges (
 token_hash char(64) PRIMARY KEY,
 user_id bigint NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mfa_login_challenges_expiry_idx
 ON mfa_login_challenges(expires_at);
