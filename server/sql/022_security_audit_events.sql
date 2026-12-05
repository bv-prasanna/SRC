-- Append-only, PII-minimized security and business audit trail.
CREATE TABLE IF NOT EXISTS security_audit_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_user_id bigint REFERENCES app_users(id) ON DELETE SET NULL,
 action varchar(100) NOT NULL CHECK (action ~ '^[a-z][a-z0-9_.-]{2,99}$'),
 target_type varchar(64) NOT NULL CHECK (target_type ~ '^[a-z][a-z0-9_.-]{1,63}$'),
 target_id varchar(128),
 request_id varchar(128),
 metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata)='object'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS security_audit_events_created_idx ON security_audit_events(created_at DESC);
CREATE INDEX IF NOT EXISTS security_audit_events_target_idx ON security_audit_events(target_type,target_id,created_at DESC);
CREATE INDEX IF NOT EXISTS security_audit_events_actor_idx ON security_audit_events(actor_user_id,created_at DESC);
CREATE OR REPLACE FUNCTION src_reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'security_audit_events is append-only';
END;
$$;
DROP TRIGGER IF EXISTS security_audit_events_immutable ON security_audit_events;
CREATE TRIGGER security_audit_events_immutable
 BEFORE UPDATE OR DELETE ON security_audit_events
 FOR EACH ROW EXECUTE FUNCTION src_reject_audit_mutation();
