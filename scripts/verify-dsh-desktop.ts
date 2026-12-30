// Manual check for the DeepSeek Harness desktop app as an engine: where its CLI is, whether it answers, and what its
// sessions look like. Read only — it spawns the app's bundled CLI for `--version` and one `session/list`, and never
// opens the app, resumes a session or writes one.
//
//   node --experimental-strip-types scripts/verify-dsh-desktop.ts [--limit 5]
import { versionFromProbe } from "../server/drivers/acp/version-probe.ts";
import { dshDesktopCliCandidates, resolveDshDesktopCli } from "../server/engine/dsh-desktop.ts";
import { listDesktopSessions } from "../server/engine/dsh-desktop-sessions.ts";
import { dshHome } from "../server/drivers/deepseek-credentials.ts";
import { execCli } from "../server/procs.ts";

const argv = process.argv.slice(2);
const limitAt = argv.indexOf("--limit");
const limit = limitAt >= 0 ? Number(argv[limitAt + 1] ?? "5") : 5;

function version(cli: string): Promise<string | null> {
  return new Promise((settle) => {
    execCli(cli, ["--version"], { timeout: 15_000, killSignal: "SIGKILL", maxBuffer: 64 * 1024, env: process.env }, (error, stdout, stderr) => {
      settle(error ? null : versionFromProbe(stdout, stderr));
    });
  });
}

const candidates = dshDesktopCliCandidates();
const cli = resolveDshDesktopCli();
const home = dshHome(process.env);
console.log("candidates:");
for (const candidate of candidates) console.log(`  ${candidate}`);
console.log(`bundled CLI: ${cli ?? "(not installed)"}`);
console.log(`DSH home:    ${home}`);

if (cli) {
  const answered = await version(cli);
  console.log(`version:     ${answered ?? "(no answer)"}`);
  if (!answered) {
    console.log("The app is not where its installer puts it, or its CLI does not start: the card would say not installed.");
  } else {
    const listed = await listDesktopSessions({ cli, env: process.env, home, limit });
    console.log(`sessions:    ${listed.sessions.length} (read only)`);
    if (listed.acpError) console.log(`acp note:    ${listed.acpError}`);
    for (const row of listed.sessions) {
      const when = row.lastActiveAt ? new Date(row.lastActiveAt).toISOString() : "(unknown time)";
      console.log(`  - ${row.sessionId} [${row.source}] ${when}`);
      console.log(`    cwd: ${row.cwd || "(unknown)"}`);
      console.log(`    first: ${row.firstMessage ?? "(no first message)"}`);
    }
    console.log("Nothing was resumed, opened or written: this run only asked the CLI for its list.");
  }
} else {
  console.log("The desktop app is not installed on this computer; the engine card would show its download page.");
}
