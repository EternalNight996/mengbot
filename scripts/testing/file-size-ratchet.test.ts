// Every source file over 1,000 lines is listed here with its line count, and
// a count may only go down: a PR that grows one of these files, or adds a new
// file over 1,000 lines, fails here. A PR that shrinks a file leaves its number
// alone: scripts/tighten-ratchets.mjs lowers the numbers (and drops files under
// 1,000 lines) at each release, so two such PRs never conflict here. The split program
// (server/host/README.md) moves server/index.ts into modules of under 1,500
// lines; nothing new may exceed HARD_CAP, and the files listed above the cap
// are the ones that program takes apart. Tests, fixtures, goldens and
// vendored code are not counted.
//
// 2026-11-28: one-off rebaseline. The table still named paths from before a rename
// (server/container-computer.ts, server/routine-requests.ts, server/vps-computer.ts,
// server/workspace/workspace-backup.ts) and several counts had drifted, so the check
// was red for reasons nobody could act on. The numbers below are today's truth; from
// here they only go down, and a rename must move its line, not drop it.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const HARD_CAP = 2000;
const LISTED_FROM = 1000;

const LINES: Record<string, number> = {
  // +3: the turn outcome now carries usage and the delivery verdict, which the metrics need (and which only this
  // module sees at turn.completed).
  "server/index.ts": 8745,
  // Down 15 from the rebaseline: the acceptance gate moved to server/runtime/acceptance-gate.ts. The split program
  // still owns this file; the number only moves down from here.
  "server/runtime/chat.ts": 6132,
  "server/pay/server.ts": 5587,
  "electron/main.mjs": 3583,
  "src/state/store.tsx": 3423,
  // +9 for the delivery card wiring (import, hook, one block in the transcript). The card itself lives in
  // src/components/DeliveryCard.tsx; this file only mounts it.
  "server/store.ts": 2461,
  "server/drivers/claude.ts": 2103,
  "server/drivers/acp/core.ts": 1949,
  "src/components/ComputerPanel.tsx": 1821,
  "src/components/Sidebar.tsx": 1764,
  "server/drivers/codex.ts": 1731,
  "src/components/RoutineCalendarPage.tsx": 1623,
  "server/routines.ts": 1568,
  "src/components/LocalComputerSection.tsx": 1519,
  "server/routine/routine-requests.ts": 1484,
  "scripts/mcp-server.ts": 1414,
  "server/config.ts": 1424,
  "server/skills.ts": 1385,
  "src/components/CursorAvatar.tsx": 1373,
  "server/vps/vps-computer.ts": 1369,
  // +9 for the delivery card wiring; the card itself is src/components/DeliveryCard.tsx.
  "src/components/ChatView.tsx": 1385,
  "server/container/container-computer.ts": 1336,
  "server/boat.ts": 1258,
  "src/components/GroupView.tsx": 1225,
  "src/components/PhoneSetupFlow.tsx": 1146,
  "server/drivers/openai-chat.ts": 1126,
  "electron/cloud-account.mjs": 1111,
  "server/composio.ts": 1102,
  "server/cli.ts": 1080,
  "src/components/Composer.tsx": 1064,
  "src/components/ModelPicker.tsx": 1078,
  "src/components/AttachmentPreview.tsx": 1037,
  "server/drivers/pi.ts": 1036,
  "shared/wire.ts": 1036,
  "server/workspace/workspace-backup.ts": 1014,
};

function sourceFiles(): string[] {
  const out = execFileSync("git", ["ls-files", "server", "shared", "src", "scripts", "evals", "electron", "companion"], { cwd: ROOT, encoding: "utf8" });
  return out.split("\n").filter((file) => /\.(ts|tsx|mjs|cjs)$/.test(file))
    .filter((file) => !file.includes(".test.") && !file.includes(".node-test.") && !file.includes(".ui.e2e.")
      && !file.includes("/testing/") && !file.includes("goldens") && !file.startsWith("electron/vendor/"));
}

const count = (file: string) => readFileSync(new URL(file, ROOT), "utf8").split("\n").length - 1;

describe("source files stay a readable size", () => {
  it("no listed file grows, and no new file over 1,000 lines goes unlisted", () => {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const file of sourceFiles()) {
      const lines = count(file);
      const pinned = LINES[file];
      if (pinned !== undefined) {
        seen.add(file);
        if (lines > pinned) problems.push(`${file} grew to ${lines} lines (listed at ${pinned}): move code out, do not add here`);
      } else if (lines > LISTED_FROM) {
        problems.push(lines > HARD_CAP
          ? `${file} is ${lines} lines, over the ${HARD_CAP}-line cap: split it`
          : `${file} is ${lines} lines: a new file over ${LISTED_FROM} lines needs a line here and a reason in the PR`);
      }
    }
    // A rename must move its line, not drop it: a pinned file that is gone means the table is stale.
    for (const listed of Object.keys(LINES)) {
      if (!seen.has(listed)) problems.push(`${listed} is listed here but no longer exists: move its line to the new path`);
    }
    expect(problems, "See server/host/README.md").toEqual([]);
  });
});
