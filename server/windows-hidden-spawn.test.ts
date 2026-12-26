// Regression guard for the Windows black-console complaint: background helpers launched by the desktop app or its
// server must not allocate a visible console. Behavior is checked where the launcher accepts an injected spawn/run;
// the remaining modules import node:child_process directly, so their real call sites are audited in source here.
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";

// The Electron-side helpers are plain ESM without declarations; load them through require with the narrow shapes used here.
const require = createRequire(import.meta.url);
const { createNativePointerHelper } = require("../electron/cua-fast-pointer.mjs") as {
  createNativePointerHelper: (options: {
    platform: string;
    spawnImpl: (command: string, args: readonly string[], options: Record<string, unknown>) => unknown;
  }) => { start(): Promise<boolean> };
};
const { createAndroidDeviceController } = require("../electron/android-device.mjs") as {
  createAndroidDeviceController: (options: {
    run: (binary: string, args: readonly string[], options: Record<string, unknown>) => Promise<{ stdout: string; stderr: string }>;
    resolveBinary: () => string;
  }) => { status: (options: { fresh: boolean }) => Promise<unknown> };
};

function source(relativePath: string): string {
  return readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");
}

/** The options object of a call begins at its marker; windowsHide must be in that same argument object. */
function expectHiddenCall(text: string, marker: string, label: string): void {
  const at = text.indexOf(marker);
  expect(at, `${label}: marker not found: ${marker}`).toBeGreaterThanOrEqual(0);
  const call = text.slice(at, at + 700);
  expect(call, `${label}: ${marker}`).toContain("windowsHide: true");
}

describe("Windows background launches hide their console windows", () => {
  it.each([
    ["video-assembly ffmpeg/ffprobe", "server/video-assembly/engine.ts", "child = spawn(file, args, {"],
    ["quick-record MP4 exporter ffmpeg", "electron/quick-record-export.cjs", "child = spawn(binary, args, {"],
    ["cua-fast-pointer PowerShell helper", "electron/cua-fast-pointer.mjs", "const proc = spawnImpl(\"powershell.exe\""],
    ["MCP stdio gate upstream", "server/mcp/mcp-gate.ts", "const child = spawn(resolved.command, resolved.args, {"],
    ["shared spawnCli entry", "server/procs.ts", "const start = () => spawn("],
    ["shared execCli entry", "server/procs.ts", "const child = execFile(resolved.command"],
    ["dsh-gui cua-driver CLI call", "server/drivers/dsh-gui/cua-cli.ts", "child = spawnImpl(command, args, { windowsHide: true"],
    ["dsh-gui cua-driver daemon", "server/drivers/dsh-gui/cua-cli.ts", "child = spawnImpl(options.driverPath, [\"serve\""],
  ])("%s", (_label, file, marker) => {
    expectHiddenCall(source(String(file)), String(marker), String(_label));
  });

  it.each([
    ["MCP bridge liveness probe", "server/mcp/mcp-bridge.ts", "const child = spawn(probe.command, probe.args, {"],
    ["MCP bridge stdio child", "server/mcp/mcp-bridge.ts", "const child = spawn(command, args, {"],
    ["pi extension stdio MCP server", "server/drivers/pi-mcp-extension.ts", "this.child = spawn(def.command, def.args ?? [], {"],
    ["Windows SAPI voice list + synthesis", "server/tts/system-voices.ts", "const defaultRun: Runner"],
    ["cloudflared download helper", "server/tunnel.ts", "const child = spawn(process.execPath, [prepareEntry"],
    ["CLI-supervised server child", "server/cli.ts", "child = spawn(entry.command, entry.args, {"],
    ["companion MagicDNS refresh", "companion/src/listener.ts", "[\"status\", \"--json\"],"],
    ["server Tailscale CLI probe", "server/tailscale.ts", "function run(cli: string"],
    ["container runtime probe", "server/container/container-computer.ts", "const { stdout } = await run(resolved.command"],
    ["container runtime exec", "server/container/container-computer.ts", "const { stdout, stderr } = await run(resolved.command"],
    ["local VM profile rescue", "server/local/local-vm-profiles.ts", "await run(command, args, { timeout: 5 * 60_000"],
    ["storefront rebuild command", "server/pay/market.ts", "const { stdout, stderr } = await run(command, {"],
    ["Caddy archive extraction", "server/caddy.ts", "spawnSync(\"tar\", [\"-xzf\""],
    ["Caddy background server", "server/caddy.ts", "const child: ChildProcess = spawn(options.binary"],
    ["lent git clone/fetch", "server/lent/lent-clone.ts", "const child = spawn(\"git\", ["],
    ["login-shell PATH probe", "server/env/env-path.ts", "[\"-l\", \"-i\", \"-c\""],
    ["Android adb bridge", "electron/android-device.mjs", "const result = await run(binary, args, {"],
    ["cua-driver permissions probe", "electron/cua.mjs", "await execFileAsync(binary, [\"permissions\", \"status\", \"--json\"]"],
  ])("%s", (_label, file, marker) => {
    expectHiddenCall(source(String(file)), String(marker), String(_label));
  });

  it("hides every local-VM rescue command and keeps the diff helper covered", () => {
    const text = source("server/local/local-vm-profiles.ts");
    expect(text.match(/await run\(command, args, \{ timeout: 5 \* 60_000[^\n]*windowsHide: true \}\);/g)).toHaveLength(2);
    expect(text.match(/windowsHide: true/g)).toHaveLength(3);
    expectHiddenCall(text, "await run(\"/usr/bin/diff\", [\"-qr\", staging, durable]", "local VM diff");
  });

  it("keeps audio TTS synthesis hidden on both Windows runners (list and speak share defaultRun)", () => {
    const text = source("server/tts/system-voices.ts");
    expect(text).toContain("const defaultRun: Runner");
    expect(text.match(/windowsHide: true/g)).toHaveLength(1);
    expect(text).toContain("execFileAsync(file, args, {");
  });

  it("quick-record settings, core and renderer start no child process at all", () => {
    for (const file of ["electron/quick-record-settings.cjs", "electron/quick-record-core.cjs", "electron/quick-record-renderer.js"]) {
      const text = source(file);
      expect(text, file).not.toMatch(/child_process|\bspawnSync\s*\(|\bspawn\s*\(|\bexecFile\s*\(|\bexecSync\s*\(/);
    }
  });

  it("vendored electron-updater hides cmd.exe/PowerShell for every Windows-reachable spawn", () => {
    const vendor = source("electron/vendor/electron-updater.cjs");
    const base = vendor.slice(vendor.indexOf("spawnSyncLog(cmd, args = [], env = {})"), vendor.indexOf("exports2.BaseUpdater = BaseUpdater"));
    expect(base).toContain('shell: true,\n          windowsHide: true\n        });');
    expect(base).toContain("const params = { stdio, env, detached: true, windowsHide: true };");
    const verifier = vendor.slice(vendor.indexOf("function preparePowerShellExec(command, timeout)"), vendor.indexOf("function verifySignature(publisherNames"));
    expect(verifier).toContain("shell: true,");
    expect(verifier).toContain("windowsHide: true,");
    // Both the real verification call and the old-Windows probe go through the same helper.
    expect(vendor).toContain("(0, child_process_1.execFile)(...preparePowerShellExec(");
    expect(vendor).toContain("(0, child_process_1.execFileSync)(...preparePowerShellExec(");
  });

  it("passes the cua-driver 0.82.1 telemetry opt-out explicitly into the embedded daemon environment", () => {
    const hostOptions = require("../electron/cua-host-options.mjs") as {
      CUA_DAEMON_ENVIRONMENT: ReadonlyArray<{ name: string; value: string }>;
      createEmbeddedHost: (sdk: unknown, binary: string, hostBundleId: string) => { options?: { environment?: unknown } };
    };
    const { CUA_DAEMON_ENVIRONMENT, createEmbeddedHost } = hostOptions;
    expect(CUA_DAEMON_ENVIRONMENT).toEqual([{ name: "CUA_DRIVER_RS_TELEMETRY_ENABLED", value: "0" }]);
    let seen: { environment?: unknown } = {};
    class Host { static withOptions(options: { environment?: unknown }) { seen = options; return { options }; } }
    const Options = { new: <T extends object>(partial: T) => ({ ...partial }) };
    createEmbeddedHost({ EmbeddedCuaDriverHost: Host, EmbeddedDriverHostOptions: Options }, "cua-driver-background.exe", "com.mengbot.app");
    expect(seen.environment).toEqual([{ name: "CUA_DRIVER_RS_TELEMETRY_ENABLED", value: "0" }]);
    expect(seen.environment).not.toBe(CUA_DAEMON_ENVIRONMENT);
  });

  it("gives adb every background call windowsHide:true and leaves its environment intact", async () => {
    const calls: Array<{ binary: string; args: readonly string[]; options: Record<string, unknown> }> = [];
    const controller = createAndroidDeviceController({
      run: async (binary: string, args: readonly string[], options: Record<string, unknown>) => {
        calls.push({ binary, args, options });
        return { stdout: "List of devices attached\n\n", stderr: "" };
      },
      resolveBinary: () => "/trusted/adb",
    });
    const status = await controller.status({ fresh: true });
    expect(status).toMatchObject({ available: true });
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call.options.windowsHide).toBe(true);
      expect(call.options.env).toEqual({ ...process.env, ADB_TRACE: "" });
    }
  });

  it("starts the cua-fast-pointer PowerShell helper hidden and keeps its piped stdio", async () => {
    const spawned: Array<{ command: string; args: readonly string[]; options: Record<string, unknown> }> = [];
    const helper = createNativePointerHelper({
      platform: "win32",
      spawnImpl: (command: string, args: readonly string[], options: Record<string, unknown>) => {
        spawned.push({ command, args, options });
        const proc = Object.assign(new EventEmitter(), { exitCode: null as number | null, kill: () => true });
        const stdout = new PassThrough();
        const stderr = new PassThrough();
        const stdin = new PassThrough();
        stdin.on("data", (chunk: Buffer) => { if (String(chunk).includes("P")) stdout.write("ok P\n"); });
        Object.assign(proc, { stdout, stderr, stdin });
        return proc;
      },
    });
    await helper.start();
    expect(spawned).toHaveLength(1);
    expect(spawned[0]).toMatchObject({ command: "powershell.exe", options: { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] } });
    expect(spawned[0]!.args).toContain("-NonInteractive");
  });
});