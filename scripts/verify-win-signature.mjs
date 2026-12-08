#!/usr/bin/env node
/**
 * 校验 release/ 下 Windows 可执行文件的 Authenticode 签名状态。
 *
 * 为什么需要它：electron-updater 只按 app-update.yml 里的 publisherName 校验更新包签名。
 * app-update.yml 写了 publisherName 却没有真签名，已安装用户的每次更新都会报
 * ERR_UPDATER_INVALID_SIGNATURE（见 electron/update-errors.node-test.mjs）；
 * 反过来，构建已签名却没写 publisherName，同样无法校验。所以 CI 必须能判定
 * "这个包到底签没签"，而不是只看配置里有没有 publisherName。
 *
 * 用法：
 *   node scripts/verify-win-signature.mjs [--json] [--expect=signed|unsigned]
 *                                        [--dir=release] [--recursive] [--help]
 *
 * 默认扫描范围（与 electron-updater 的校验对象一致）：
 *   <dir>/*.exe                     —— NSIS 安装包 / portable 包
 *   <dir>/win-unpacked/*.exe        —— 打包后的主程序
 * 不默认递归进 resources/：那里是 cloudflared / cua-driver 等第三方或本仓库自建的
 * 辅助二进制，不是更新校验对象，其中有的本来就没有签名，递归会把正常构建判成失败。
 * 需要全量体检时显式加 --recursive。
 *
 * 签名状态取值来自 PowerShell Get-AuthenticodeSignature：
 *   Valid        签名有效（证书链与时间戳都通过）
 *   NotSigned    没有签名
 *   HashMismatch 签名后文件被改过
 *   UnknownError 读取/校验失败（例如文件被占用、不是 PE 文件）
 *   NotTrusted / Incompatible 等其他值一律按"非 Valid"处理
 *
 * 退出码语义（CI 门禁依赖，改动前先看 .github/workflows/package-win.yml 与 release.yml）：
 *   0  默认模式：所有被检查的 exe 都是 Valid（签名有效）
 *       --expect=unsigned 模式：所有被检查的 exe 都是 NotSigned（确实是未签名构建）
 *   1  至少一个 exe 不满足期望：
 *       默认模式 —— 有 NotSigned / HashMismatch / UnknownError 等非 Valid 状态
 *       --expect=unsigned 模式 —— 出现了已签名或状态未知的 exe
 *   2  无法得出结论的环境问题：没找到任何 .exe、PowerShell 不可用、参数错误。
 *       CI 里必须把 2 和 1 分开处理，否则"没扫到文件"会被误当成"未签名"放过。
 *       （非 Windows 平台不调用 PowerShell，打印提示后 exit 0，并标注 skipped:true。）
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative, basename } from "node:path";

const EXIT_OK = 0;
const EXIT_FAIL = 1;
const EXIT_ENV = 2;

const HELP = [
  "verify-win-signature - 校验 Windows exe 的 Authenticode 签名",
  "",
  "用法: node scripts/verify-win-signature.mjs [选项]",
  "",
  "  --json                输出结构化结果（JSON）而不是人类可读表格",
  "  --expect=signed       期望所有目标都已签名且有效（默认）",
  "  --expect=unsigned     期望所有目标都未签名（用于 gating 未签名构建）",
  "  --dir=<路径>          扫描目录，默认 release",
  "  --recursive           递归扫描子目录（含 resources/ 下的第三方二进制）",
  "  --help                显示本帮助",
  "",
  "退出码: 0 符合期望 / 1 不符合期望 / 2 无法判定（没找到 exe、PowerShell 不可用、参数错误）",
  "",
].join("\n");

function parseArgs(argv) {
  const opts = { json: false, expect: "signed", dir: "release", recursive: false, help: false };
  for (const arg of argv) {
    if (arg === "--json") opts.json = true;
    else if (arg === "--recursive" || arg === "--all") opts.recursive = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg.startsWith("--expect=")) {
      const value = arg.slice("--expect=".length);
      if (value !== "signed" && value !== "unsigned") return { error: "invalid --expect value: " + value + " (expected signed|unsigned)" };
      opts.expect = value;
    } else if (arg.startsWith("--dir=")) {
      const value = arg.slice("--dir=".length);
      if (!value) return { error: "--dir needs a value" };
      opts.dir = value;
    } else {
      return { error: "unknown argument: " + arg };
    }
  }
  return { opts };
}

/** release/*.exe + release/win-unpacked/*.exe；--recursive 时整棵子树。 */
function collectExes(root, recursive) {
  const found = [];
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth === 0) walk(full, 1); // 只下探一层：win-unpacked/
        else if (recursive) walk(full, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".exe")) {
        found.push(full);
      }
    }
  };
  walk(root, 0);
  found.sort();
  return found;
}

// 纯 ASCII 的 PowerShell 助手，避免 5.1 读 UTF-8 脚本时的编码问题。
// 每条记录统一字段，缺证书时留空，方便 JS 侧稳定取值。
const PS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }",
  "$rows = @()",
  "foreach ($p in $args) {",
  "  $row = [ordered]@{",
  "    path = [string]$p",
  "    status = 'UnknownError'",
  "    statusMessage = ''",
  "    subject = ''",
  "    issuer = ''",
  "    thumbprint = ''",
  "    hasTimestamp = $false",
  "    timestampSubject = ''",
  "  }",
  "  try {",
  "    $sig = Get-AuthenticodeSignature -LiteralPath $p",
  "    $row.status = [string]$sig.Status",
  "    $row.statusMessage = [string]$sig.StatusMessage",
  "    if ($null -ne $sig.SignerCertificate) {",
  "      $row.subject = [string]$sig.SignerCertificate.Subject",
  "      $row.issuer = [string]$sig.SignerCertificate.Issuer",
  "      $row.thumbprint = [string]$sig.SignerCertificate.Thumbprint",
  "    }",
  "    if ($null -ne $sig.TimeStamperCertificate) {",
  "      $row.hasTimestamp = $true",
  "      $row.timestampSubject = [string]$sig.TimeStamperCertificate.Subject",
  "    }",
  "  } catch {",
  "    $row.status = 'UnknownError'",
  "    $row.statusMessage = [string]$_.Exception.Message",
  "  }",
  "  $rows += [pscustomobject]$row",
  "}",
  "ConvertTo-Json -InputObject @($rows) -Compress -Depth 5",
  "",
].join("\r\n");

function pickPowerShell() {
  for (const candidate of ["powershell", "pwsh"]) {
    const probe = spawnSync(candidate, ["-NoProfile", "-NonInteractive", "-Command", "$PSVersionTable.PSVersion.Major"], {
      encoding: "utf8",
      windowsHide: true,
    });
    if (probe.status === 0) return candidate;
  }
  return null;
}

function inspect(files, shell) {
  const dir = mkdtempSync(join(tmpdir(), "mb-sign-verify-"));
  const scriptPath = join(dir, "signature-probe.ps1");
  try {
    writeFileSync(scriptPath, PS_SCRIPT, "utf8");
    const run = spawnSync(
      shell,
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath, ...files],
      { encoding: "utf8", windowsHide: true, maxBuffer: 32 * 1024 * 1024 },
    );
    if (run.status !== 0) {
      return { error: "PowerShell exited with " + run.status + ": " + (run.stderr || "").trim() };
    }
    const text = (run.stdout || "").trim();
    if (!text) return { error: "PowerShell produced no output" };
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (cause) {
      return { error: "cannot parse PowerShell JSON output: " + String(cause && cause.message ? cause.message : cause) };
    }
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    return { rows };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function commonName(subject) {
  if (!subject) return "";
  const match = /(?:^|,\s*)CN=("([^"]*)"|[^,]*)/.exec(subject);
  if (!match) return "";
  return (match[2] !== undefined ? match[2] : match[1]).trim();
}

function main() {
  const parsedArgs = parseArgs(process.argv.slice(2));
  if (parsedArgs.error) {
    console.error("verify-win-signature: " + parsedArgs.error);
    console.error(HELP);
    return EXIT_ENV;
  }
  const opts = parsedArgs.opts;
  if (opts.help) {
    console.log(HELP);
    return EXIT_OK;
  }

  const root = resolve(opts.dir);
  const payload = { root, expect: opts.expect, platform: process.platform, files: [] };

  if (!existsSync(root)) {
    if (opts.json) console.log(JSON.stringify({ ...payload, error: "directory not found: " + root }, null, 2));
    else console.error("verify-win-signature: 目录不存在: " + root + "（先跑 pnpm package:win 或 pnpm package:win:signed）");
    return EXIT_ENV;
  }

  const files = collectExes(root, opts.recursive);
  if (files.length === 0) {
    if (opts.json) console.log(JSON.stringify({ ...payload, error: "no .exe found under " + root }, null, 2));
    else console.error("verify-win-signature: " + root + " 下没有找到任何 .exe，无法判定签名状态");
    return EXIT_ENV;
  }

  const display = files.map((f) => relative(root, f) || basename(f));

  // 非 Windows 无法读取 Authenticode，按约定的"跳过"处理：不阻断其它平台的构建。
  if (process.platform !== "win32") {
    const reason = "Authenticode 签名校验需要 Windows（Get-AuthenticodeSignature）；当前平台 " + process.platform + "，跳过";
    if (opts.json) {
      console.log(JSON.stringify({ ...payload, skipped: true, reason, candidates: display }, null, 2));
    } else {
      console.log(reason);
      console.log("待检查文件: " + display.join(", "));
    }
    return EXIT_OK;
  }

  const shell = pickPowerShell();
  if (!shell) {
    if (opts.json) console.log(JSON.stringify({ ...payload, error: "PowerShell (powershell/pwsh) not available" }, null, 2));
    else console.error("verify-win-signature: 找不到 powershell 或 pwsh，无法读取签名状态");
    return EXIT_ENV;
  }

  const result = inspect(files, shell);
  if (result.error) {
    if (opts.json) console.log(JSON.stringify({ ...payload, error: result.error }, null, 2));
    else console.error("verify-win-signature: " + result.error);
    return EXIT_ENV;
  }

  const rows = result.rows.map((row) => ({
    file: relative(root, String(row.path)) || basename(String(row.path)),
    status: String(row.status || "UnknownError"),
    statusMessage: String(row.statusMessage || ""),
    subject: String(row.subject || ""),
    issuer: String(row.issuer || ""),
    thumbprint: String(row.thumbprint || ""),
    hasTimestamp: Boolean(row.hasTimestamp),
    timestampSubject: String(row.timestampSubject || ""),
  }));

  const wantSigned = opts.expect === "signed";
  const mismatched = rows.filter((row) => (wantSigned ? row.status !== "Valid" : row.status !== "NotSigned"));
  const ok = mismatched.length === 0;

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          ...payload,
          expect: opts.expect,
          ok,
          scannedAt: new Date().toISOString(),
          files: rows,
          mismatched: mismatched.map((row) => row.file),
          publisherSubjects: [...new Set(rows.filter((r) => r.subject).map((r) => r.subject))],
        },
        null,
        2,
      ),
    );
  } else {
    const width = Math.max(20, ...rows.map((row) => row.file.length)) + 2;
    console.log("== Windows 签名检查（expect=" + opts.expect + "，" + shell + "）==");
    for (const row of rows) {
      console.log(
        row.file.padEnd(width) +
          row.status.padEnd(14) +
          "timestamp=" + (row.hasTimestamp ? "yes" : "no ") +
          "  " + (row.subject || (row.status === "NotSigned" ? "-" : row.statusMessage || "-")),
      );
    }
    const subjects = [...new Set(rows.filter((row) => row.subject).map((row) => row.subject))];
    if (subjects.length > 0) {
      console.log("发布者 Subject:");
      for (const subject of subjects) console.log("  " + subject + (commonName(subject) ? "  (CN=" + commonName(subject) + ")" : ""));
    }
    if (ok) {
      console.log(wantSigned ? "通过：全部 exe 签名有效（" + rows.length + " 个）" : "通过：全部 exe 均为未签名（" + rows.length + " 个）");
    } else {
      console.error(
        wantSigned
          ? "失败：" + mismatched.length + "/" + rows.length + " 个 exe 的签名不是有效的（" +
            mismatched.map((row) => row.file + "=" + row.status).join(", ") + "）"
          : "失败：" + mismatched.length + "/" + rows.length + " 个 exe 不是未签名状态（" +
            mismatched.map((row) => row.file + "=" + row.status).join(", ") + "）；已签名构建必须把证书主体写进 app-update.yml 的 publisherName",
      );
    }
  }

  return ok ? EXIT_OK : EXIT_FAIL;
}

process.exitCode = main();
