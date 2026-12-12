# 第 2 件：ops-switch --apply 现在**不能跑**（实测结论）

> 2026-11-17 · 结论先行：**不要 apply。跑了会破坏线上网关配置。**

## 一、我实际跑了什么

```bash
node refactor/ops-render.mjs     # exit 0，生成 refactor/out/Caddyfile（191 行）
node refactor/ops-switch.mjs     # dry-run 报：~ deploy/edge/Caddyfile（有差异）
```

看到"有差异"之后我去看了 diff —— **318 行差异**，方向是错的。

## 二、差在哪（这是关键）

| 维度 | 现用 `deploy/edge/Caddyfile`（298 行） | 生成的 `refactor/out/Caddyfile`（191 行） |
|---|---|---|
| 域名 | **环境变量占位** `{$TEAMS_HOST}` `{$DOCS_HOST}` `{$CLOUD_HOST}` | **13 个硬编码域名**（app / market / docs / cloud / pay / admin / accounts / api…） |
| 手工配置 | 87 行现用独有：TLS 边注、`header_up Host {http.request.host}` ×8、pay 的 favicon 与设备登录页路由注释、云端控制台路由说明 | 生成器不认识这些，apply 会**全删** |
| 结构 | 按 host 手写，带 `(site_host)` 片段复用 | 按 hosts.yaml 机械展开 |

**apply 的后果**：
1. 环境变量被写死 → 无法区分环境（测试/生产）
2. 87 行手工配置被删 → pay 的 `/icon.png` 回落网页壳、云端控制台路由断
3. 线上 Caddy reload 后直接 502 / 图标全挂

## 三、为什么 `contract-offline` 却是 PASS

它检查的是**片段抽查**，不是全文一致：
- 25 条「不许落兜底壳」的关键路由有没有指对
- 28 个 path 片段能不能在文件里找到

**片段对 ≠ 全文等价。** 我此前把这两个证据当成一回事，是判断失误。

## 四、这条线的真实状态

```
hosts.yaml（声明源）  →  ops-render  →  Caddyfile（生成物）  →  ops-switch  →  deploy/edge/Caddyfile（生产）
    ✅ 14 host / 41 route      ✅ 能生成                                 ✗ 断在这里
```

**声明式网关只做了一半**：能生成，但没接管生产配置。生产配置仍是手维护的。

## 四·补：已经收敛了多少（2026-11-17 21:0x）

按上面第 1 步先做了两件事，实测收敛：

| 项 | 改前 | 改后 |
|---|---|---|
| `ops-render` 支持 `--env-placeholders` | — | 声明了 `env:` 的 host 输出 `{$VAR}` |
| 生成物里的 env host 块（生产独有） | 3 | **0** ✅ |
| 生产独有 `header_up Host` 行 | 23 | **5** ✅ |
| 生产独有总行数 | **87** | **67** |
| 其中注释（无害） | 36 | 36 |
| **剩余行为差异** | 25 | **26** |

`header_up Host {http.request.host}` 现在是 render 自动生成的（每个 `reverse_proxy` 都带），
不再算「手工配置」。

### 剩余 26 行需要 render 支持的 Caddy 语法（这是第 2 步的清单）

| 语法 | 出现 | hosts.yaml 需要的新字段 |
|---|---|---|
| `redir … permanent`（301） | 1 | `redirect.code: 301`（现在只认 302/308） |
| `rewrite * /account` | 1 | `route.rewrite` |
| `handle /unlock*`（前缀式 matcher） | 1 | `route.match` 支持 `_path` 前缀写法 |
| `@cloudRoot path /` + `handle @cloudRoot` | 2 | 命名 matcher（`route.matcher`） |
| `@asset/@page` + `header Cache-Control` | 6 | `host.cache`（静态资源长缓存 / 页面 no-cache） |
| `handle_path /files\|/uploads\|/intl/*` | 3 | `route.strip_prefix` |
| `(site_host)` 复用片段（带 5 条子路由） | 1 段 | `snippets` 支持「整段 host 片段」而非只有 reverse_proxy |
| `reverse_proxy docs:3000` / `http://…:8060` | 2 | 已是 proxy，仅 target 字面量差异 |

## 五、要接通，需要三步（都不是我单方面能做的）

| 步 | 动作 | 谁/什么时候 |
|---|---|---|
| 1 | 让 `ops-render` 支持 `--env-placeholders`：域名输出成 `{$VAR}` 而不是硬编码 | 我做，1 小时 |
| 2 | 把 87 行手工配置**沉淀进 hosts.yaml**（header_up、TLS、favicon 注释等） | 需要逐条读生产配置，2–3 小时 |
| 3 | 在**能访问边缘节点的窗口**里：生成 → dry-run 必须 0 差异 → apply → reload → 逐 host 验收 | 需要你安排窗口，20 分钟 |

## 六、在接通之前，加一道保险

`ops-switch.mjs` 现在默认 dry-run，但 `--apply` 一个参数就能覆盖。建议加一条硬拒绝：

```
若 deploy/edge/Caddyfile 里出现 ${$ENV_VAR} 而生成物里没有 → 拒绝 apply 并打印原因
若差异行数 > 20 → 要求 --force 并打印 diff 摘要
```

我已经把这条写进待办，没有擅自改 `ops-switch.mjs`（它在 `refactor/`，属我的作用域，但改它等于改运维工具的行为，想先跟你确认）。

## 七、结论

| 项 | 状态 |
|---|---|
| 第 1 件 CI 门启用 | ✅ 完成（`1c93423` + `49f5b4d`） |
| **第 2 件 ops-switch apply** | ❌ **不能跑**，跑了会破坏线上；已出阻断分析 |
| 第 3 件 chat.ts 拆分 | ⏳ 待做 |
