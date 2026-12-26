// Persistent, controlled Windows pointer helper for the live-call fast lane.
//
// Why this exists: the bundled @trycua/cua-driver 0.82.1 exposes move_cursor (real pointer with the desktop target),
// click, drag, scroll, press_key, type_text and hotkey, but NO mouse-button-down / mouse-button-up primitive; its drag
// accepts only a start and an end point (straight, bounded steps), so it cannot hold a button while following a curve
// at 60-120 Hz. This helper compiles a tiny fixed C# class once per app run inside one hidden Windows PowerShell
// process and then accepts only ASCII line commands over its private stdin pipe:
//   M <x> <y>   absolute SendInput move (primary-desktop physical pixels)
//   D/U <0|1|2> mouse button down/up (left/right/middle)
//   W <dy> <dx> wheel notches (vertical/horizontal)
//   R           release every button this helper is holding
//   S           report primary screen size; P ping; Q quit
// There is no scripting, key injection, keyboard access, shell, file or network operation here. Input is validated in
// Node before it is written. MB_CUA_FAST_DRY_RUN=1 exercises the full protocol and compilation without calling SendInput.
import { spawn } from "node:child_process";

export const CUA_FAST_POINTER_BUTTONS = Object.freeze({ left: 0, right: 1, middle: 2 });

/** The exact fixed PowerShell script (C# compiled once via Add-Type). Exported for tests/inspection only. */
export const CUA_FAST_POINTER_SCRIPT = "$ErrorActionPreference = 'Stop'\n$src = @'\nusing System;\nusing System.Runtime.InteropServices;\npublic static class MBFastPointer {\n  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }\n  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public MOUSEINPUT mi; }\n  [DllImport(\"user32.dll\", SetLastError = true)] static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);\n  [DllImport(\"user32.dll\")] static extern int GetSystemMetrics(int nIndex);\n  [DllImport(\"user32.dll\", SetLastError = true)] static extern bool SetProcessDpiAwarenessContext(IntPtr value);\n  [DllImport(\"user32.dll\")] static extern bool SetProcessDPIAware();\n  const uint MOVE = 0x0001u, ABSOLUTE = 0x8000u, VIRTUALDESK = 0x4000u, WHEEL = 0x0800u, HWHEEL = 0x01000u;\n  static readonly uint[] DownFlags = new uint[] { 0x0002u, 0x0008u, 0x0020u };\n  static readonly uint[] UpFlags = new uint[] { 0x0004u, 0x0010u, 0x0040u };\n  static void InitDpi() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { try { SetProcessDPIAware(); } catch { } } }\n  static void Send(uint flags, int dx, int dy, uint data) {\n    INPUT[] inputs = new INPUT[1];\n    inputs[0].type = 0; inputs[0].mi.dx = dx; inputs[0].mi.dy = dy; inputs[0].mi.mouseData = data; inputs[0].mi.dwFlags = flags; inputs[0].mi.time = 0; inputs[0].mi.dwExtraInfo = IntPtr.Zero;\n    uint sent = SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));\n    if (sent != 1) throw new InvalidOperationException(\"SendInput rejected with Win32 error \" + Marshal.GetLastWin32Error());\n  }\n  static void MoveAbs(int x, int y) {\n    int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = GetSystemMetrics(78), vh = GetSystemMetrics(79);\n    if (vw < 2) vw = GetSystemMetrics(0); if (vh < 2) vh = GetSystemMetrics(1);\n    if (vw < 2 || vh < 2) throw new InvalidOperationException(\"desktop metrics unavailable\");\n    long dx = ((long)x - (long)vx) * 65535L / (long)(vw - 1);\n    long dy = ((long)y - (long)vy) * 65535L / (long)(vh - 1);\n    if (dx < 0) dx = 0; if (dx > 65535) dx = 65535; if (dy < 0) dy = 0; if (dy > 65535) dy = 65535;\n    Send(MOVE | ABSOLUTE | VIRTUALDESK, (int)dx, (int)dy, 0);\n  }\n  static void ReleaseAll(bool[] held, bool dry) { for (int b = 0; b < 3; b++) { if (held[b]) { if (!dry) Send(UpFlags[b], 0, 0, 0); held[b] = false; } } }\n  static bool TryInt(string s, out int value) { return int.TryParse(s, System.Globalization.NumberStyles.Integer, System.Globalization.CultureInfo.InvariantCulture, out value); }\n  public static void Run(bool dry) {\n    InitDpi();\n    bool[] held = new bool[3];\n    string line;\n    while ((line = Console.In.ReadLine()) != null) {\n      line = line.Trim();\n      if (line.Length == 0) continue;\n      try {\n        if (line == \"Q\") { ReleaseAll(held, dry); Console.Out.WriteLine(\"bye\"); Console.Out.Flush(); return; }\n        if (line == \"P\") { Console.Out.WriteLine(\"ok\"); Console.Out.Flush(); continue; }\n        if (line == \"S\") { Console.Out.WriteLine(\"ok S \" + GetSystemMetrics(0) + \" \" + GetSystemMetrics(1)); Console.Out.Flush(); continue; }\n        string[] p = line.Split(new char[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);\n        if (p[0] == \"R\") { ReleaseAll(held, dry); Console.Out.WriteLine(\"ok\"); }\n        else if (p[0] == \"M\" && p.Length == 3) { int x, y; if (!TryInt(p[1], out x) || !TryInt(p[2], out y)) throw new ArgumentException(\"bad coordinates\"); if (!dry) MoveAbs(x, y); Console.Out.WriteLine(\"ok\"); }\n        else if ((p[0] == \"D\" || p[0] == \"U\") && p.Length == 2) { int b; if (!TryInt(p[1], out b) || b < 0 || b > 2) throw new ArgumentException(\"bad button\"); bool down = p[0] == \"D\"; if (!dry) Send(down ? DownFlags[b] : UpFlags[b], 0, 0, 0); held[b] = down; Console.Out.WriteLine(\"ok\"); }\n        else if (p[0] == \"W\" && p.Length == 3) { int dy, dx; if (!TryInt(p[1], out dy) || !TryInt(p[2], out dx)) throw new ArgumentException(\"bad wheel\"); if (!dry) { if (dy != 0) Send(WHEEL, 0, 0, unchecked((uint)(dy * 120))); if (dx != 0) Send(HWHEEL, 0, 0, unchecked((uint)(dx * 120))); } Console.Out.WriteLine(\"ok\"); }\n        else { Console.Out.WriteLine(\"err unknown command\"); }\n      } catch (Exception ex) { Console.Out.WriteLine(\"err \" + ex.Message.Replace('\\r', ' ').Replace('\\n', ' ')); }\n      Console.Out.Flush();\n    }\n    ReleaseAll(held, dry);\n  }\n}\n'@\nAdd-Type -TypeDefinition $src -Language CSharp\n$dry = [Environment]::GetEnvironmentVariable('MB_CUA_FAST_DRY_RUN') -eq '1'\n[MBFastPointer]::Run($dry)";

/** Encodes a script for powershell.exe -EncodedCommand (UTF-16LE base64). */
export function encodePowerShellCommand(script) {
  return Buffer.from(script, "utf16le").toString("base64");
}

export class NativePointerError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "NativePointerError";
    this.code = code;
  }
}

/**
 * Creates the lazy native pointer helper. Nothing is spawned until the first command (or start()/prewarm()).
 * Failures are thrown as NativePointerError with code "unavailable" | "timeout" | "helper_error"; a timed-out helper
 * is killed so a late reply can never be mistaken for the next command's acknowledgement.
 */
export function createNativePointerHelper({
  spawnImpl = spawn,
  platform = process.platform,
  dryRun = process.env.MB_CUA_FAST_DRY_RUN === "1",
  startTimeoutMs = 12_000,
  commandTimeoutMs = 2_500,
  log = () => {},
} = {}) {
  let child = null;
  let buffer = "";
  let stderrTail = "";
  let inflight = null;
  let tail = Promise.resolve();
  let ready = false;
  let disposed = false;

  function failInflight(error) {
    const current = inflight;
    if (!current) return;
    inflight = null;
    clearTimeout(current.timer);
    current.reject(error);
  }

  function onLine(line) {
    const current = inflight;
    if (!current) return;
    inflight = null;
    clearTimeout(current.timer);
    if (/^ok(\s|$)/.test(line) || line.trim() === "bye") { ready = true; current.resolve(line); return; }
    current.reject(new NativePointerError("helper_error", line.replace(/^err\s*/, "").trim() || "pointer helper returned an error"));
  }

  function ensureChild() {
    if (disposed) throw new NativePointerError("unavailable", "pointer helper has been disposed");
    if (platform !== "win32") throw new NativePointerError("unavailable", "native pointer helper is Windows-only");
    if (child && child.exitCode === null) return child;
    if (typeof spawnImpl !== "function") throw new NativePointerError("unavailable", "spawn is unavailable");
    buffer = "";
    stderrTail = "";
    ready = false;
    const proc = spawnImpl("powershell.exe", [
      "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodePowerShellCommand(CUA_FAST_POINTER_SCRIPT),
    ], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, MB_CUA_FAST_DRY_RUN: dryRun ? "1" : "0" } });
    child = proc;
    if (!proc || !proc.stdout || !proc.stdin) throw new NativePointerError("unavailable", "could not start powershell.exe for the pointer helper");
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (chunk) => {
      buffer += String(chunk);
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).replace(/\r$/, "");
        buffer = buffer.slice(newline + 1);
        onLine(line);
        newline = buffer.indexOf("\n");
      }
    });
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", (chunk) => { stderrTail = (stderrTail + String(chunk)).slice(-1200); });
    proc.stdin.on("error", () => {});
    proc.on("error", (error) => {
      if (child === proc) child = null;
      failInflight(new NativePointerError("helper_error", `pointer helper could not start: ${error?.message ?? error}`));
    });
    proc.on("exit", (code, signal) => {
      if (child === proc) { child = null; buffer = ""; ready = false; }
      const detail = stderrTail.replace(/\s+/g, " ").trim().slice(0, 240);
      failInflight(new NativePointerError("helper_error", `pointer helper exited (code=${code ?? "null"} signal=${signal ?? "none"})${detail ? `: ${detail}` : ""}`));
      log(`pointer helper exited code=${code ?? "null"}`);
    });
    return proc;
  }

  function sendCommand(command, timeoutMs) {
    return new Promise((resolve, reject) => {
      let proc;
      try { proc = ensureChild(); } catch (error) { reject(error); return; }
      const timer = setTimeout(() => {
        if (!inflight || inflight.timer !== timer) return;
        inflight = null;
        try { proc.kill(); } catch { /* already gone */ }
        if (child === proc) { child = null; ready = false; }
        reject(new NativePointerError("timeout", `pointer helper did not acknowledge within ${timeoutMs} ms`));
      }, timeoutMs);
      timer.unref?.();
      inflight = { resolve, reject, timer };
      try {
        proc.stdin.write(`${command}\n`);
      } catch (error) {
        if (inflight && inflight.timer === timer) {
          inflight = null;
          clearTimeout(timer);
          reject(new NativePointerError("helper_error", `pointer helper stdin failed: ${error?.message ?? error}`));
        }
      }
    });
  }

  function request(command, options = {}) {
    if (typeof command !== "string" || !/^[A-Z]( [0-9 -]{1,24})?$/.test(command)) {
      return Promise.reject(new NativePointerError("unavailable", "invalid pointer helper command"));
    }
    const timeoutMs = options.timeoutMs ?? (ready ? commandTimeoutMs : startTimeoutMs);
    const run = tail.then(() => sendCommand(command, timeoutMs));
    tail = run.then(() => undefined, () => undefined);
    return run;
  }

  const assertButton = (button) => {
    if (!(button in CUA_FAST_POINTER_BUTTONS)) throw new NativePointerError("unavailable", "unsupported mouse button");
    return CUA_FAST_POINTER_BUTTONS[button];
  };
  const assertInt = (value, label) => {
    if (!Number.isFinite(value)) throw new NativePointerError("unavailable", `invalid ${label}`);
    return Math.round(value);
  };

  return Object.freeze({
    /** Compiles and starts the helper without sending input. Safe to call repeatedly. */
    async start() {
      await request("P");
      return true;
    },
    /** Fire-and-forget prewarm; failures are logged and will be retried by the next real command. */
    prewarm() {
      void request("P").catch((error) => log(`pointer helper prewarm failed: ${error?.message ?? error}`));
    },
    async screen() {
      const line = await request("S");
      const match = /^ok S (\d+) (\d+)$/.exec(line);
      if (!match) throw new NativePointerError("helper_error", "pointer helper returned no screen size");
      return { width: Number(match[1]), height: Number(match[2]) };
    },
    async move(x, y) {
      await request(`M ${assertInt(x, "x")} ${assertInt(y, "y")}`);
    },
    async buttonDown(button) { await request(`D ${assertButton(button)}`); },
    async buttonUp(button) { await request(`U ${assertButton(button)}`); },
    async wheel(deltaXNotches, deltaYNotches) {
      await request(`W ${assertInt(deltaYNotches, "deltaY")} ${assertInt(deltaXNotches, "deltaX")}`);
    },
    async releaseAll() { await request("R"); },
    dispose() {
      if (disposed) return;
      disposed = true;
      const proc = child;
      child = null;
      ready = false;
      failInflight(new NativePointerError("unavailable", "pointer helper disposed"));
      if (!proc) return;
      try { proc.stdin.write("Q\n"); } catch { /* already gone */ }
      const killer = setTimeout(() => { try { proc.kill(); } catch { /* already gone */ } }, 600);
      killer.unref?.();
    },
  });
}
