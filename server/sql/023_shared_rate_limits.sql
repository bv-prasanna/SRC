-- Shared database-backed fixed-window throttling across API instances.
CREATE TABLE IF NOT EXISTS src_rate_limit_buckets (
 bucket_key char(64) NOT NULL,
 window_start timestamptz NOT NULL,
 hits integer NOT NULL CHECK(hits > 0),
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(bucket_key,window_start)
);
CREATE INDEX IF NOT EXISTS src_rate_limit_buckets_expiry_idx ON src_rate_limit_buckets(expires_at);
