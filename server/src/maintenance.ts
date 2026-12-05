import "dotenv/config";
import pg from "pg";
if(!process.env.DATABASE_URL)throw Error("DATABASE_URL required");
if(process.env.SRC_MAINTENANCE_CONFIRM!=="RUN_SAFE_CLEANUP")throw Error("Set SRC_MAINTENANCE_CONFIRM=RUN_SAFE_CLEANUP explicitly");
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
const client=await pool.connect();
try{
 await client.query("BEGIN");
 const results={
  expiredSessions:await client.query("DELETE FROM user_sessions WHERE expires_at<now()"),
  expiredPasswordResets:await client.query("DELETE FROM password_reset_tokens WHERE expires_at<now() OR used_at<now()-interval '30 days'"),
  expiredEmailVerifications:await client.query("DELETE FROM email_verification_tokens WHERE expires_at<now() OR used_at<now()-interval '30 days'"),
  expiredMfaChallenges:await client.query("DELETE FROM mfa_login_challenges WHERE expires_at<now()"),
  expiredRateLimits:await client.query("DELETE FROM src_rate_limit_buckets WHERE expires_at<now()"),
  oldCspReports:await client.query("DELETE FROM security_csp_reports WHERE created_at<now()-interval '90 days'")
 };
 await client.query("COMMIT");
 for(const [name,result] of Object.entries(results))console.log(name+":",result.rowCount||0);
 console.log("Safe security-data cleanup completed. Append-only audit events were retained.");
}catch(e){await client.query("ROLLBACK").catch(()=>{});console.error("Cleanup failed:",e instanceof Error?e.message:"Unknown failure");process.exitCode=1}
finally{client.release();await pool.end()}
