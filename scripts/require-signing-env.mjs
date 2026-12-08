#!/usr/bin/env node
/**
 * 签名构建的凭据前置检查（package:win:signed 的第一步）。
 *
 * 为什么需要它：electron-builder 只在环境里存在签名凭据时才会签名，没凭据时它会安静地
 * 打出未签名包。如果脚本名写着 "signed" 却什么都不检查，很容易产出一个"以为签了其实
 * 没签"的安装包 —— 一旦这种包带着 publisherName 发出去，已安装用户的自动更新会被判
 * 不可信（ERR_UPDATER_INVALID_SIGNATURE）。
 *
 * 检查规则（任一组完整即通过）：
 *   1. CSC_LINK      + CSC_KEY_PASSWORD
 *   2. WIN_CSC_LINK  + WIN_CSC_KEY_PASSWORD
 *   3. WIN_CERT_FILE（pfx 路径；口令建议放 WIN_CERT_PASSWORD）
 *   4. WIN_CERT_SUBJECT（USB token / 已导入 Windows 证书存储）
 * 只做了"签名动作"但没带口令的情况（例如只设了 CSC_LINK）按不完整处理，仍然失败，
 * 因为 electron-builder 拿不到口令时会直接报错或退化成不签名。
 *
 * 安全约定：只打印变量名，绝不回显任何凭据值。
 *
 * 退出码：
 *   0  至少存在一组完整凭据 —— 可以继续打包（并打印将使用哪个变量名）
 *   1  没有任何凭据、或凭据不完整 —— 打未签名包会误导使用者，直接失败
 *   2  参数错误（仅支持 --help）
 */

const GROUPS = [
  {
    name: "CSC_LINK + CSC_KEY_PASSWORD",
    required: ["CSC_LINK", "CSC_KEY_PASSWORD"],
    channel: "通道 A（pfx，CSC_LINK 可为路径或 base64）",
  },
  {
    name: "WIN_CSC_LINK + WIN_CSC_KEY_PASSWORD",
    required: ["WIN_CSC_LINK", "WIN_CSC_KEY_PASSWORD"],
    channel: "通道 A（Windows 专用覆盖变量）",
  },
  {
    name: "WIN_CERT_FILE",
    required: ["WIN_CERT_FILE"],
    channel: "通道 B1（pfx 路径，口令走 WIN_CERT_PASSWORD）",
  },
  {
    name: "WIN_CERT_SUBJECT",
    required: ["WIN_CERT_SUBJECT"],
    channel: "通道 B2（USB token / Windows 证书存储）",
  },
];

const OPTIONAL_PASSWORD_HINTS = [{ ifSet: "WIN_CERT_FILE", password: "WIN_CERT_PASSWORD" }];

const HELP = [
  "require-signing-env - 签名构建前的凭据检查",
  "",
  "用法: node scripts/require-signing-env.mjs [--help]",
  "",
  "存在以下任一组完整环境变量即通过（退出码 0）：",
  "  CSC_LINK + CSC_KEY_PASSWORD",
  "  WIN_CSC_LINK + WIN_CSC_KEY_PASSWORD",
  "  WIN_CERT_FILE",
  "  WIN_CERT_SUBJECT",
  "否则退出码 1（不打印任何凭据值）。",
  "",
].join("\n");

function isSet(name) {
  const value = process.env[name];
  return typeof value === "string" && value.trim() !== "";
}

function main() {
  const argv = process.argv.slice(2);
  const unknown = argv.filter((arg) => arg !== "--help" && arg !== "-h");
  if (unknown.length > 0) {
    console.error("require-signing-env: 未知参数 " + unknown.join(" ") + "（只支持 --help）");
    return 2;
  }
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(HELP);
    return 0;
  }

  const matched = [];
  const incomplete = [];

  for (const group of GROUPS) {
    const present = group.required.filter(isSet);
    const missing = group.required.filter((name) => !isSet(name));
    if (missing.length === 0) matched.push({ group, present });
    else if (present.length > 0) incomplete.push({ group, present, missing });
  }

  if (matched.length > 0) {
    console.log("签名凭据检查通过，本次构建会签名。将使用：");
    for (const { group, present } of matched) {
      console.log("  - " + group.channel + "：检测到 " + present.join(" + ") + "（值不回显）");
    }
    for (const { group, present, missing } of incomplete) {
      console.error(
        "  提示：" + present.join(" + ") + " 已设置，但 " + missing.join(" / ") +
          " 为空，这一组不会生效（" + group.channel + "）",
      );
    }
    for (const hint of OPTIONAL_PASSWORD_HINTS) {
      if (isSet(hint.ifSet) && !isSet(hint.password)) {
        console.error("  提示：" + hint.ifSet + " 已设置但没有 " + hint.password + "，加密的 pfx 需要口令才能签名");
      }
    }
    return 0;
  }

  console.error("✗ package:win:signed 是签名构建，但当前环境里没有任何完整的签名凭据。");
  for (const { group, present, missing } of incomplete) {
    console.error(
      "  只检测到 " + present.join(" + ") + "，缺少 " + missing.join(" / ") +
        "（" + group.channel + "），这一组不算完整凭据。",
    );
  }
  console.error("  可用的三种通道：");
  console.error("    通道 A（推荐，pfx）：CSC_LINK + CSC_KEY_PASSWORD，或 WIN_CSC_LINK + WIN_CSC_KEY_PASSWORD");
  console.error("    通道 B1（pfx 路径 + override）：WIN_CERT_FILE + WIN_CERT_PASSWORD，配 pnpm package:win:signed:token");
  console.error("    通道 B2（USB token / 证书存储）：WIN_CERT_SUBJECT（可加 WIN_CERT_SHA1），配 pnpm package:win:signed:token");
  console.error("    通道 C（Azure Trusted Signing）：azureSignOptions + AZURE_TENANT_ID/AZURE_CLIENT_ID/AZURE_CLIENT_SECRET，配 pnpm package:win:signed:token");
  console.error("  想打未签名包，直接用 pnpm package:win。");
  console.error("  证书与启用方式见 docs/signing-windows.md。");
  return 1;
}

process.exitCode = main();