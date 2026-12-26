import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import type { Audio, Voice } from "./elevenlabs.ts";

const SAY = "/usr/bin/say";
const POWERSHELL = "powershell.exe";
const execFileAsync = promisify(execFile);

export function systemVoicesAvailable(platform: string = process.platform): boolean {
  return platform === "darwin" || platform === "win32";
}

export type Runner = (file: string, args: string[], timeout: number, env?: NodeJS.ProcessEnv) => Promise<{ stdout: string }>;

const defaultRun: Runner = (file, args, timeout, env) => execFileAsync(file, args, {
  timeout,
  maxBuffer: 4 * 1024 * 1024,
  ...(env ? { env } : {}),
  // Windows system voices list and synthesize through powershell.exe; never show its console during a call.
  windowsHide: true,
});

const WINDOWS_LIST_SCRIPT = [
  "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)",
  "Add-Type -AssemblyName System.Speech",
  "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
  "try { $s.GetInstalledVoices() | ForEach-Object { $v = $_.VoiceInfo; Write-Output ($v.Name + [char]9 + $v.Culture.Name) } } finally { $s.Dispose() }",
].join("\n");

/** Parse the tab-separated names/cultures emitted by the Windows SAPI helper. */
export function parseWindowsVoices(stdout: string): Voice[] {
  const voices: Voice[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const [name, culture] = line.trim().split("\t");
    if (!name) continue;
    voices.push({ id: name, label: name, ...(culture ? { description: culture } : {}) });
  }
  return voices;
}

/** The header above `say -v ?`'s table is localized, so anything without the `name  lang  # sample` shape is ignored. */
export function parseVoiceList(stdout: string): Voice[] {
  const voices: Voice[] = [];
  for (const line of stdout.split("\n")) {
    const match = /^(.+?)\s{2,}(\S+)\s+#\s*(.+)$/.exec(line.trimEnd());
    if (!match) continue;
    const [, name, locale, sample] = match;
    const id = name.trim();
    if (!id) continue;
    voices.push({ id, label: id, description: `${locale} — ${sample.trim()}` });
  }
  return voices;
}

export async function listSystemVoices(run: Runner = defaultRun): Promise<Voice[]> {
  if (process.platform === "win32") {
    try {
      const { stdout } = await run(POWERSHELL, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", WINDOWS_LIST_SCRIPT], 10_000);
      return parseWindowsVoices(stdout);
    } catch { return []; }
  }
  try {
    const { stdout } = await run(SAY, ["-v", "?"], 5_000);
    return parseVoiceList(stdout);
  } catch {
    return [];
  }
}

/** 22 kHz mono WAV, written by `say` itself; an empty voice id is the system's own default. */
export async function synthesizeSystem(text: string, voiceId: string | undefined, run: Runner = defaultRun): Promise<Audio> {
  const trimmed = text.trim();
  if (!trimmed) return { bytes: new Uint8Array(), mime: "audio/wav" };
  if (process.platform === "win32") return synthesizeWindows(trimmed, voiceId, run);
  const dir = await mkdtemp(join(tmpdir(), "mengbot-say-"));
  const out = join(dir, "utterance.wav");
  try {
    const args = ["-o", out, "--data-format=LEI16@22050"];
    if (voiceId?.trim()) args.push("-v", voiceId.trim());
    // `say` reads a leading "--input-file=" or "--output-file=" in the text as its own option; after `--` it is speech.
    args.push("--", trimmed);
    await run(SAY, args, 30_000);
    return { bytes: new Uint8Array(await readFile(out)), mime: "audio/wav" };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Windows built-in SAPI voice through Windows PowerShell: offline, no API key, text passed through a UTF-8 file. */
async function synthesizeWindows(text: string, voiceId: string | undefined, run: Runner): Promise<Audio> {
  const dir = await mkdtemp(join(tmpdir(), "mengbot-sapi-"));
  const out = join(dir, "utterance.wav");
  const input = join(dir, "text.txt");
  try {
    await writeFile(input, text, "utf8");
    const script = [
      "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)",
      "Add-Type -AssemblyName System.Speech",
      "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
      "try {",
      "  $voice = [Environment]::GetEnvironmentVariable('MB_TTS_VOICE')",
      "  if ($voice) { try { $s.SelectVoice($voice) } catch { } }",
      "  $s.SetOutputToWaveFile([Environment]::GetEnvironmentVariable('MB_TTS_OUT'))",
      "  $text = [IO.File]::ReadAllText([Environment]::GetEnvironmentVariable('MB_TTS_IN'), [Text.Encoding]::UTF8)",
      "  $s.Speak($text)",
      "} finally { $s.Dispose() }",
    ].join("\n");
    await run(POWERSHELL, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script], 30_000, {
      ...process.env, MB_TTS_IN: input, MB_TTS_OUT: out, MB_TTS_VOICE: voiceId?.trim() ?? "",
    });
    return { bytes: new Uint8Array(await readFile(out)), mime: "audio/wav" };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
