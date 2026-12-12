#!/usr/bin/env node
/**
 * 把手机端临时发布到公网，给内测的人打开。
 *
 *   node scripts/beta-serve.mjs
 *
 * 做三件事：
 *   1. 用已有构建（out/dist-lan）起 vite preview，监听 0.0.0.0:5200
 *   2. 起一条 cloudflared quick tunnel，拿到 https 地址
 *   3. 打印可以发出去的链接
 *
 * 前提：MengBot 客户端要开着（手机端连的是本机 harness :8799）。
 * 注意：quick tunnel 的域名每次启动都会变；要固定地址就得用 Cloudflare 命名隧道。
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const dist = resolve(repo, "../out/dist-lan");
const cloudflared = resolve(repo, "dist-native/cloudflared/win32-x64/cloudflared.exe");
const logPath = resolve(repo, "../out/cf-beta.log");

if (!existsSync(dist)) {
  console.error("先构建一次（base=/）：");
  console.error("  npx vite build --base=/ --outDir ../out/dist-lan");
  process.exit(2);
}
if (!existsSync(cloudflared)) {
  console.error("找不到 cloudflared：" + cloudflared);
  process.exit(2);
}

if (existsSync(logPath)) try { unlinkSync(logPath); } catch {}

const preview = spawn(process.execPath, [
  resolve(repo, "node_modules/vite/bin/vite.js"),
  "preview", "--outDir", dist, "--port", "5200", "--strictPort", "--host", "0.0.0.0",
], { cwd: repo, stdio: "inherit", env: { ...process.env, MB_PORT: process.env.MB_PORT ?? "8799" } });

const tunnel = spawn(cloudflared, ["tunnel", "--url", "http://127.0.0.1:5200", "--no-autoupdate", "--logfile", logPath], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let url = null;
for (let i = 0; i < 40 && !url; i += 1) {
  await sleep(1000);
  if (!existsSync(logPath)) continue;
  const hit = readFileSync(logPath, "utf8").match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (hit) url = hit[0];
}

if (!url) {
  console.error("没拿到隧道地址，看 " + logPath);
  preview.kill();
  tunnel.kill();
  process.exit(1);
}

console.log("");
console.log("  手机端（临时）: " + url + "/");
console.log("  内测邀请页    : " + url + "/beta/");
console.log("");
console.log("  提醒：MengBot 客户端要保持开着，否则手机端会 500。Ctrl+C 结束分享。");

const stop = () => { preview.kill(); tunnel.kill(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
