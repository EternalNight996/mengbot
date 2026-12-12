#!/usr/bin/env node
// move-modules.mjs —— 把文件搬到子目录，并重写全仓相对路径引用（含 import / 动态 import / new URL / join 字面量）。
// 用法:
//   node refactor/move-modules.mjs --repo mengbot --to server/cloud --files cloud-a.ts,cloud-b.ts [--dry]
//   node refactor/move-modules.mjs --repo mengbot --to server/cloud --prefix cloud- [--dry]
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] ?? d : d; };
const has = (n) => args.includes("--" + n);
const repo = path.resolve(arg("repo", "mengbot"));
const toDir = arg("to");            // 相对 repo，如 server/cloud
const prefix = arg("prefix", "");
const dry = has("dry");
if (!toDir) { console.error("需要 --to"); process.exit(2); }

const TEXT_EXT = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", ".json", ".yaml", ".yml"]);
const SKIP_DIR = new Set(["node_modules", ".git", "dist", "out", "release", "coverage", ".next", ".turbo"]);
// --files 支持两种写法：纯文件名（相对 toDir 的父目录）或带目录的相对路径（相对 repo）
const moved = (arg("files", "") ? arg("files", "").split(",") : [])
  .map((s) => s.trim()).filter(Boolean)
  .map((f) => path.join(repo, f.includes("/") ? f : path.join(path.dirname(toDir), f)))
  .concat(prefix ? fs.readdirSync(path.join(repo, path.dirname(toDir))).filter((f) => f.startsWith(prefix) && f.endsWith(".ts") && !f.endsWith(".test.ts")).map((f) => path.join(repo, path.dirname(toDir), f)) : []);

if (!moved.length) { console.error("没有要移动的文件"); process.exit(2); }

// 旧绝对路径 → 新绝对路径
const map = new Map();
for (const oldAbs of moved) {
  if (!fs.existsSync(oldAbs)) { console.error("不存在: " + oldAbs); process.exit(2); }
  map.set(path.resolve(oldAbs), path.resolve(repo, toDir, path.basename(oldAbs)));
}

// 遍历仓库，改写相对路径字面量
let changedFiles = 0, changedRefs = 0;
const details = [];
const walk = (dir) => {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (SKIP_DIR.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!TEXT_EXT.has(path.extname(e.name))) continue;
    let src;
    try { src = fs.readFileSync(p, "utf8"); } catch { continue; }
    const selfNew = map.get(path.resolve(p)) ?? path.resolve(p);
    // 匹配相对路径字面量（含单双引号/反引号；可能省略扩展名）
    const next = src.replace(/(["'`])(\.{1,2}\/[^"'`\n]*?)(["'`])/g, (whole, q1, spec, q2) => {
      // 相对路径可能省略扩展名（moduleResolution: bundler 允许 "../../server/turn-images"），
      // 只跳过明显不是模块的资产扩展名。
      if (/\.(json|css|html|md|ya?ml|png|jpe?g|svg|gif|webp|ico|woff2?|ttf)$/i.test(spec)) return whole;
      // 路径可能带查询串/哈希（new URL('../x.ts?actual')），拆出来只把路径部分当模块解析
      const cut = spec.search(/[?#]/);
      const specPath = cut >= 0 ? spec.slice(0, cut) : spec;
      const specSuffix = cut >= 0 ? spec.slice(cut) : "";
      const targetAbs = path.resolve(path.dirname(selfNew), specPath);
      const newAbs = map.get(targetAbs)
        ?? map.get(targetAbs + ".ts")
        ?? map.get(targetAbs + ".tsx")
        ?? map.get(targetAbs + ".mjs")
        ?? map.get(targetAbs + ".mts");
      if (!newAbs) return whole;
      let rel = path.relative(path.dirname(selfNew), newAbs).split(path.sep).join("/");
      // 原来不带扩展名就保持不带（否则 tsc 的 bundler 解析仍能过，但风格不一致）
      if (!/\.(ts|tsx|mts|mjs|cjs|js)$/.test(specPath)) rel = rel.replace(/\.(ts|tsx|mts|mjs|cjs|js)$/, "");
      rel = rel + specSuffix;
      if (!rel.startsWith(".")) rel = "./" + rel;
      changedRefs++;
      details.push(path.relative(repo, selfNew) + ": " + spec + " → " + rel);
      return q1 + rel + q2;
    });
    if (next !== src) {
      changedFiles++;
      if (!dry) fs.writeFileSync(p, next, "utf8");
    }
  }
};
walk(repo);

if (!dry) {
  for (const [oldAbs, newAbs] of map) {
    fs.mkdirSync(path.dirname(newAbs), { recursive: true });
    fs.renameSync(oldAbs, newAbs);
  }

  // ---- 步骤 2：被移动文件自身的内部相对引用，按「旧位置 → 新位置」重算 ----
  // 文本上加一层只在「深度 +1」时成立；跨两层（electron/ → shared/runtime/）会算错，
  // 所以这里一律按绝对路径解析旧目标，再按新位置求相对路径。
  let innerFixed = 0;
  for (const [oldAbs, newAbs] of map) {
    if (!oldAbs || !newAbs) continue;
    let src = fs.readFileSync(newAbs, "utf8");
    const next = src.replace(/(["'`])(\.{1,2}\/[^"'`\n]*?)(["'`])/g, (whole, q1, spec, q2) => {
      if (/\.(json|css|html|md|ya?ml|png|jpe?g|svg|gif|webp|ico|woff2?|ttf)$/i.test(spec)) return whole;
      // 旧目标：以「文件搬走前所在的目录」为基准
      const cut2 = spec.search(/[?#]/);
      const specPath2 = cut2 >= 0 ? spec.slice(0, cut2) : spec;
      const specSuffix2 = cut2 >= 0 ? spec.slice(cut2) : "";
      const oldTarget = path.resolve(path.dirname(oldAbs), specPath2);
      // 目标若也被搬到新位置，跟过去；否则原地不动
      const newTarget = map.get(oldTarget) ?? map.get(oldTarget + ".ts") ?? map.get(oldTarget + ".tsx") ?? map.get(oldTarget + ".mjs") ?? map.get(oldTarget + ".mts") ?? oldTarget;
      let rel = path.relative(path.dirname(newAbs), newTarget).split(path.sep).join("/");
      if (!/\.(ts|tsx|mts|mjs|cjs|js)$/.test(specPath2)) rel = rel.replace(/\.(ts|tsx|mts|mjs|cjs|js)$/, "");
      rel = rel + specSuffix2;
      if (!rel.startsWith(".")) rel = "./" + rel;
      if (rel === spec) return whole;
      innerFixed++;
      return q1 + rel + q2;
    });
    if (next !== src) fs.writeFileSync(newAbs, next, "utf8");
  }

  // ---- 步骤 3：断链兜底（跨批次搬迁后，旧引用可能指向已移走的模块） ----
  const index = new Map();
  const indexDir = (d) => {
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const q = path.join(d, e.name);
      if (e.isDirectory()) { indexDir(q); continue; }
      if (!/\.(ts|tsx)$/.test(e.name)) continue;
      if (!index.has(e.name)) index.set(e.name, q);
    }
  };
  indexDir(path.join(repo, "server"));
  let linksFixed = 0;
  const fixLinks = (dir) => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (SKIP_DIR.has(e.name)) continue;
      const q = path.join(dir, e.name);
      if (e.isDirectory()) { fixLinks(q); continue; }
      if (!TEXT_EXT.has(path.extname(e.name))) continue;
      let src; try { src = fs.readFileSync(q, "utf8"); } catch { continue; }
      const next = src.replace(/(["'`])(\.{1,2}\/[^"'`\n]*?)(["'`])/g, (whole, q1, spec, q2) => {
        if (!/\.(ts|tsx|mts|mjs|js)$/.test(spec)) return whole;
        const abs = path.resolve(path.dirname(q), spec);
        if (fs.existsSync(abs)) return whole;
        const real = index.get(path.basename(spec));
        if (!real) return whole;
        let rel = path.relative(path.dirname(q), real).split(path.sep).join("/");
        if (!rel.startsWith(".")) rel = "./" + rel;
        linksFixed++;
        return q1 + rel + q2;
      });
      if (next !== src) fs.writeFileSync(q, next, "utf8");
    }
  };
  fixLinks(repo);
  console.log("  内部引用 +1 层: " + innerFixed + " 处 | 断链兜底修复: " + linksFixed + " 处");

  // ---- 步骤 4：提示仍需手工检查的清单式引用（打包入口等） ----
  for (const [, newAbs] of map) {
    const base = path.basename(newAbs);
    const bundle = path.join(repo, "scripts", "bundle-server.mjs");
    if (fs.existsSync(bundle) && fs.readFileSync(bundle, "utf8").includes('"' + base + '"')) {
      console.log("  ⚠ 提醒: scripts/bundle-server.mjs 的 ENTRY_POINTS 引用了 " + base + "，请手工改成 " + path.relative(path.join(repo, "server"), newAbs).split(path.sep).join("/"));
    }
  }
}
console.log((dry ? "[dry] " : "") + "移动 " + map.size + " 个文件 → " + toDir + " | 改写引用 " + changedRefs + " 处，涉及 " + changedFiles + " 个文件");
for (const d of details.slice(0, 12)) console.log("  " + d);
if (details.length > 12) console.log("  …还有 " + (details.length - 12) + " 处");
