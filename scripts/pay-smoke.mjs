#!/usr/bin/env node
// 发布后的冒烟：对着本机 pay 跑一圈，全绿才算发完。用法：node scripts/pay-smoke.mjs [baseUrl]
//
// 有的实例没配数据库（只做静态与公开读）：这类路径会回 503「需要数据库」，那不是失败，
// 所以需要数据库的检查允许 503，并在输出里标明。
const base = (process.argv[2] || process.env.PAY_BASE || "http://127.0.0.1:8788").replace(/\/+$/, "");

const checks = [
  { method: "GET", path: "/api/public/site", want: [200], valid: (body) => body && typeof body === "object" },
  { method: "GET", path: "/api/public/ads", want: [200], valid: (body) => Array.isArray(body?.surfaces) && body.surfaces.length === 3 },
  { method: "GET", path: "/api/public/ads?surface=site", want: [200], valid: (body) => body?.surface === "site" && typeof body.ad === "object" },
  { method: "GET", path: "/api/public/ads?surface=nope", want: [404] },
  // 管理端没有会话 → 403；账号服务没有数据库 → 503。两者都说明门禁在起作用。
  { method: "GET", path: "/api/admin/ads", want: [403, 503] },
  { method: "GET", path: "/api/auth/inbox", want: [401, 503] },
  // 确认页只在带合法回跳地址时渲染；外站地址必须被拒。
  // 确认页在 /confirm（/auth/* 归 OIDC provider）；外站地址必须被拒。
  { method: "GET", path: "/confirm?to=https://www.mengbot.com.cn/", want: [200] },
  { method: "GET", path: "/confirm?to=https://evil.example.com/", want: [400] },
];

let failed = 0;
for (const check of checks) {
  try {
    const response = await fetch(base + check.path, { method: check.method, redirect: "manual" });
    const text = await response.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* HTML 页面 */ }
    const statusOk = check.want.includes(response.status);
    const bodyOk = !check.valid || body === null || check.valid(body);
    const ok = statusOk && bodyOk;
    if (!ok) failed += 1;
    console.log(`${ok ? "ok  " : "FAIL"} ${check.method} ${check.path} -> ${response.status}（期望 ${check.want.join(" / ")}）`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${check.method} ${check.path} -> ${error instanceof Error ? error.message : error}`);
  }
}
console.log(failed ? `\n${failed} 项未通过` : "\n全部通过");
process.exit(failed ? 1 : 0);
