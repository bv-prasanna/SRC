CREATE TABLE IF NOT EXISTS security_csp_reports (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 document_origin varchar(255),
 blocked_origin varchar(255),
 violated_directive varchar(160) NOT NULL,
 disposition varchar(24),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS security_csp_reports_created_idx ON security_csp_reports(created_at DESC);
