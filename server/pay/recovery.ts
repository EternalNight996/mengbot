// Break-glass recovery: run on the server, inside the pay container, when Cloud OIDC is unavailable.
//   docker exec mengbot-pay node --experimental-strip-types recovery.ts
// Print the Set-Cookie value and paste it into the admin browser (devtools → Application → Cookies).
// This does not create a user or change passwords; it only signs a short-lived super-admin session.
import { adminSecretProblem, signSession } from "./admin-auth.ts";

// Same required key the service validates at startup: no derived fallback, so a recovery session can never be
// signed with a guessable key.
const secret = String(process.env.PAY_ADMIN_SECRET ?? "").trim();
const problem = adminSecretProblem(secret);
if (problem) {
  console.error(problem);
  process.exit(1);
}
const email = (process.argv[2] ?? "recovery@local").trim();
const hours = Math.min(12, Math.max(1, Number(process.argv[3] ?? 2) || 2));
const token = signSession(Date.now() + hours * 60 * 60 * 1000, secret, "super_admin", email, "", 0);
console.log("pay_admin=" + encodeURIComponent(token) + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + hours * 3600);
console.error("Recovery session valid for " + hours + " hour(s). Copy the pay_admin cookie into admin.mengbot.com.cn.");
