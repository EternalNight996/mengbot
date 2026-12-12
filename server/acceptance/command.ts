import { spawn, spawnSync } from "node:child_process";

import type { AcceptanceResult } from "./types.ts";

const DEFAULT_TIMEOUT_MS = 20_000;
const OUTPUT_CHARS = 400;

export interface CommandRun {
  code: number | null;
  output: string;
  timedOut?: boolean;
}

/** Kill the whole process tree: `shell: true` puts cmd.exe in front, and killing only it leaves the real child
 * holding the pipes open (the check then hangs instead of failing at its timeout). */
function killTree(child: ReturnType<typeof spawn>): void {
  if (child.pid === undefined) return;
  if (process.platform === "win32") {
    try { spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); } catch { /* best effort */ }
  } else {
    try { process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ }
  }
  try { child.kill("SIGKILL"); } catch { /* already gone */ }
}

/** Run one command line and report its exit code. Never throws: a failure to start is a failed check, not a crash. */
export function runCommand(command: string, cwd: string, timeoutMs: number): Promise<CommandRun> {
  return new Promise((resolve) => {
    let output = "";
    let settled = false;
    const finish = (result: CommandRun) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...result, output: result.output.replace(/\s+/g, " ").trim().slice(0, OUTPUT_CHARS) });
    };
    const child = spawn(command, { cwd, shell: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
    const timer = setTimeout(() => {
      killTree(child);
      finish({ code: null, output, timedOut: true });
    }, Math.max(1, timeoutMs));
    const collect = (chunk: Buffer) => { if (output.length < OUTPUT_CHARS * 2) output += chunk.toString("utf8"); };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    child.on("error", (error) => finish({ code: null, output: `${output} ${error.message}` }));
    child.on("close", (code) => finish({ code, output }));
  });
}

export async function checkCommand(
  spec: string,
  cwd: string,
  timeoutMs: number,
  run: (command: string, cwd: string, timeoutMs: number) => Promise<CommandRun> = runCommand,
): Promise<AcceptanceResult> {
  const wanted = spec.trim();
  if (!wanted) return { ok: false, detail: "no command was given to check" };
  const { code, output, timedOut } = await run(wanted, cwd, timeoutMs || DEFAULT_TIMEOUT_MS);
  const tail = output ? `: ${output}` : "";
  if (code === 0) return { ok: true, detail: `\`${wanted}\` exited 0${tail}` };
  if (timedOut) return { ok: false, detail: `\`${wanted}\` timed out after ${timeoutMs || DEFAULT_TIMEOUT_MS}ms${tail}` };
  const why = code === null ? "could not start" : `exited ${code}`;
  return { ok: false, detail: `\`${wanted}\` ${why}${tail}` };
}
