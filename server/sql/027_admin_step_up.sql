ALTER TABLE user_sessions
 ADD COLUMN IF NOT EXISTS step_up_at timestamptz;
CREATE INDEX IF NOT EXISTS user_sessions_step_up_idx
 ON user_sessions(user_id,step_up_at DESC) WHERE step_up_at IS NOT NULL;
