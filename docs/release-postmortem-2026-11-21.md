> 说明：本文中 `<hk-edge-ip>` 为地址占位符，实际地址见私有运维手册。

# 发布链路事故复盘（2026-11-21）

> 范围：私有仓 `mengbot-internal`、公共发布仓 `EternalNight996/mengbot`、Edge（<hk-edge-ip>）上的 app/www/market 服务，以及本机的 `server/dev-server.ts` + `out/dist-lan` 通道。
> 结论先行：**标签、产物、线上服务三者没有共同的事实源**。同一个版本号可以对应三份不同代码；反之同一份代码也可能顶着三个版本号发布。

## 一、证据：三层身份全部脱钩

### 1.1 标签 → 提交

| 标签 | 指向提交 | 提交性质 | 该提交的 `package.json` |
|---|---|---|---|
| `v0.1.0`（私有仓） | `4d24c1cd` | **孤立根提交**，`git rev-list --count` = 1，与分支无血缘 | 0.1.0 |
| `v0.1.271` … `v0.1.285` | `79d03ea9` | **同一个**快照提交（"初始提交（MengBot 0.1.12）"） | 0.1.12 |
| `v0.1.290-beta.1` | `1b84f210` | 真实提交，HEAD 的祖先 | 0.1.290-beta.1 |
| `v0.1.1`（私有仓） | `9d97a038` | 真实提交 | 0.1.1 |
| `v0.1.1`（公共仓） | `b3018fce` | 快照提交 "MengBot client source" | **0.1.12** |

五个历史"版本"标签里，有四个（`v0.1.271`–`v0.1.285`）根本没有代码身份：它们指向同一份快照。`v0.1.0` 更是只有 1 个提交的孤立根——用它去 checkout 源码，得到的东西和发布的二进制毫无关系。

### 1.2 版本号 → 三条并行线

| 线 | 当前版本 | 用途 |
|---|---|---|
| `main` | **0.1.203** | 开发主线 |
| `release/v0.1.0` | 0.1.0 → **0.1.1** | 公开发布线（从 main 拉出后把编号重置成 0.1.0） |
| `test/0.1.290-beta.x` | **0.1.290-beta.1** | 测试包线 |

桌面端"关于"和更新检查只跟 GitHub 的 latest 比，于是 0.1.0/0.1.1 的用户会看到**"重新加载以获得 v0.1.290-beta.3 / 此页面仍在运行 v0.1.0"**且永远消不掉——这是跨线比较，不是网络问题。

### 1.3 产物 → 提交

| 发布 | 资产构建时间 | 发布 tag | 差 |
|---|---|---|---|
| `v0.1.0` | 本机 2026-11-21 03:39–03:40（+08） | `4d24c1cd`，**2026-11-09 的孤立提交** | 资产比 tag 晚 12 天，且 tag 不含构建源码 |
| `v0.1.1` | 本机 2026-11-21 19:20 起 | `9d97a038`，当天真实提交 | 自洽（唯一一版自洽的）；但公共仓 tag 又落到 0.1.12 的快照上 |

`v0.1.0` 的 Windows 包是"本机某个工作树"的产物：构建时该工作树的 `package.json` 是 0.1.0，但那棵树没有对应任何 tag。

### 1.4 线上 → 产物

今天 12 小时里，`app.mengbot.com.cn` 的入口 chunk 换了 **6 次**：

```
B9I1-OyY（11-20 17:43 构建）→ _xlueG2j（16:43）→ CKPZQDQH（17:32）
→ CPTBFhJP（18:0x）→ C69o9K-e（19:0x）→ BIOD3_Uh（19:5x）
```

每一次都是我在本机 `vite build --outDir ../out/dist-lan` 之后由 `dev-server` 按请求读盘生效——**没有任何版本记录，也不产生 tag**。桌面包（GitHub Release）完全不会跟随这些变化。

## 二、根因（按影响排序）

### 根因 1：发布身份与代码身份脱钩（最致命）
打 tag 的动作和"从哪个提交构建"是两件独立的事：`v0.1.0` 打在孤立提交上，`v0.1.271`–`v0.1.285` 全指向同一快照，公共仓的 `v0.1.1` 指向 0.1.12 的快照。发布物无法回推到代码，坏包无法用 `git bisect`，好包无法复现。

### 根因 2：三条交付通道各自发布
- **GitHub Release**：本机手工 `pnpm package:win` → `gh release create/upload`；
- **网页 / 手机**：本机 `dev-server` + SSH 反向隧道 + 手工重建 `out/dist-lan`；
- **公共仓源码**：手工 squash 出 "MengBot client source" 快照。

三条通道没有共同的构建产物，也没有共同的版本标记。任意一条更新都不会带动另外两条。

### 根因 3：CI 不是发布通道，而且硬编码了 v0.1.0
- `package-mac.yml`、`package-linux.yml` 尾部都写着 `gh release upload v0.1.0 … --clobber`，且 mac 包改名成 `MengBot-0.1.0-mac-*.zip`——一次正常运行就会**覆盖已发布的 v0.1.0 资产**；
- `package-mac.yml` 还挂在 `push: branches: [release/v0.1.0]` 上：任何人往发布分支推代码都会触发这次覆盖（今天推送前我临时禁用了它，才没发生）；
- 真正的一键发布 `release.yml` 需要绿色 CI，而 Actions 因账单问题整体被拦（`recent account payments have failed or your spending limit needs to be increased`），macOS/Linux 从此再没出过新包。

### 根因 4：没有发布门禁
发布前不校验"`git describe --exact-match` == 版本号 == 产物版本 == 更新 feed"，也不要求工作树干净；发布后没有探针确认线上是哪个 commit。因此"发了但没人能证明发了什么"成为常态。

### 根因 5：移动端托管在笔记本隧道上
`app.mengbot.com.cn` → Edge Caddy → SSH 反向隧道 → 本机 `127.0.0.1:8801`。隧道无守护、无开机自启；客户端掉线后 Edge 返回**空响应 502**，iOS Web Clip 表现为纯白屏（今天已发生两次）。这不是前端 bug，是部署架构的单点。

## 三、我的操作失误（不推给架构）

1. **顺序错**：v0.1.1 先打 tag 发布，之后才做厂商目录/模型刷新，导致"新版本里没有新内容"。
2. **绕过流程**：为了让手机立刻看到效果，直接用 `vite build --outDir ../out/dist-lan` 热替换线上资产，制造了"线上有、发布没有"的分叉，且没有记录。
3. **公共仓 tag 建错位置**：`gh release create --target main` 把 `v0.1.1` 指到 0.1.12 的源码快照，重演了根因 1。

## 四、修复方案

### P0（今天）
1. **发布只从 tag**：新增 `scripts/verify-release.mjs`，检查
   - `git describe --exact-match --tags HEAD` 与 `package.json.version` 一致；
   - `git status --porcelain` 为空；
   - 产物文件名含同一版本号。
   任一不满足就退出，不允许上传。
2. **退役硬编码**：把 `package-mac.yml` / `package-linux.yml` 里的 `v0.1.0` 换成 `${{ github.ref_name }}`（需要带 `workflow` scope 的 token 才能推这些改动；在此之前保持这两个工作流禁用）。
3. **版本线归一**：`release/v0.1.0` 作为唯一公开发布线；`0.1.290-beta.x` 只以 GitHub Pre-release 出现；更新检查只在同线内比较，避免"beta.3"横幅。
4. **网页/手机脱离笔记本**：把 `out/dist-lan` 的构建产物直接部署到 Edge 的 `/srv/app`，由 Caddy `file_server`；本机隧道只保留给"连到我这台电脑"的远程访问场景（并加 systemd 守护 + `/health` 探针 + 502 友好页）。

### P1（本周）
5. **发布清单自动生成**：release body 里写入 commit、构建时间、每个产物的 SHA256；`latest.yml` 由 CI 产出而不是本机。
6. **公共仓快照自动化**：私有仓 tag → CI 生成 snapshot 提交 → tag 指向该 snapshot；或者干脆让公共仓只承载资产（tag 仅作 anchor），不再宣称源码身份。
7. **可观测**：`/health` 返回 `{version, commit, builtAt}`；发布后用三个不同出口断言。
8. **冻结规则**：发布后 24h 内不手工改线上 dist；必须改就出新 tag 并重建。

## 五、当前状态（作为复盘的终点）

- `v0.1.1`：Windows + 手机包已发布，资产自洽；mac/linux 缺失（CI 账单）。
- 线上网页/手机：已含厂商目录、模型刷新、聚合卡（6 次热替换的最新一份），但与任何 tag 都不对应。
- 隧道：已加 5 秒重连守护（`_scratch/tunnel-watchdog.ps1`），未做开机自启。
- CI：`Package macOS` 已禁用（防止覆盖 v0.1.0），其余工作流因账单不可用。

## 六、需要外部条件才能继续的三件事

1. GitHub Actions 账单恢复（否则永远出不了 mac/linux）。
2. 一个带 `workflow` scope 的 token（否则硬编码改不进去，发布门禁只能靠本机脚本）。
3. 移动端托管的长期方案拍板（继续用本机隧道，还是把 dist 部署到 Edge）。

---

# 附录：v0.1.0 → v0.1.1 逐层对照

## A. 身份层

| | v0.1.0 | v0.1.1 |
|---|---|---|
| 标签提交 | `4d24c1cd`：**1 个提交的孤立根** | `9d97a038`：`release/v0.1.0` 上的真实提交 |
| 构建树 | 约 `6a8f921c`，但**工作树不干净**（见 A.1） | `9d97a038`，`git status` 仅剩未跟踪的报告文件 |
| 构建时间 | 2026-11-21 03:39–03:40（+08） | 2026-11-21 19:20 起（+08） |
| 发布 | 2026-11-20T19:52Z | 2026-11-21T09:49Z |
| 可复现 | **否** | 是（tag 即构建树） |

### A.1 证据：v0.1.0 是脏树构建
`git ls-tree 6a8f921c public/debug` **为空**，而 v0.1.0 安装包里存在 `resources/ui/debug/mobile.js`。也就是说，0.1.0 的产物包含了当时尚未提交的文件——任何人都无法用 `6a8f921c` 复现这份二进制。

### A.2 证据：v0.1.1 确实带上了 0.1.0 之后的三处手机端修复
- `resources/ui/assets/MarketHubPanel-*.js`：0.1.0 **无** `sm:items-start`，0.1.1 **有**（商城窄屏堆叠修复 `0178d594`）。
- `#root` 规则：0.1.0 为 `...env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)`，0.1.1 为 `...env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px)`（底部留白修复）。
- 更多菜单的旧应用入口在 `c11a15ef` 里被条件化（其字符串仍随语言包存在，属正常）。

## B. 产物层（Windows 免安装包逐文件对比）

两份 `x64.zip` 解包后：v0.1.0 共 2609 个文件，v0.1.1 共 2610 个；相同 2483，变化 12，仅旧 114，仅新 115（前端 chunk 整体换代）。

| 文件 | 大小变化 | 说明 |
|---|---|---|
| `MengBot.exe` | 0（哈希不同） | 版本资源 0.1.0 → 0.1.1 |
| `resources/app.asar` | +1,671 B | electron：聚合额度 IPC（cloud-account/main/preload）、updater feed 仓库名 |
| `resources/app-update.yml` | +19 B | 更新源 `market.mengbot.com.cn/files/releases/latest/` → `github.com/…/releases/latest/download/` |
| `resources/server/package.json` | 0（哈希不同） | 版本字符串 |
| `resources/server/pay/account.html` | +6,003 B | 账户页：密码策略与频率限制 |
| `resources/server/pay/server.js` | +4,238 B | pay 主服务 |
| `resources/server/server/pay/aggregate-keys.js` | +1,173 B | 聚合钥匙 |
| `resources/server/server/pay/aggregate-routes.js` | +98 B | 聚合路由 |
| `resources/server/server/pay/server.js` | +5,232 B | pay 打包产物 |
| `resources/server/server/pay/password-policy.js` | 新增 | 密码策略模块 |
| `resources/ui/download.html` | +724 B | 0.1.1 下载页（mac/linux 仍指 0.1.0） |
| `resources/ui/index.html`、`rail.html` | 0（哈希不同） | 新构建入口 |
| `resources/ui/assets/*` | 114 换 114 | 前端整体重建（手机端修复、Store 改名、debug 页） |

## C. 功能层（源码 `6a8f921c..9d97a038`，13 个提交，41 文件，+1536/−362）

| 提交 | 内容 | 层级 |
|---|---|---|
| `a9ead29f` `fe7a97b2` `d75939ea` | macOS/Linux 打包工作流、Node heap、挂到公共 release | CI |
| `38bec058` | 下载页对齐 v0.1.0 资产名与公共 feed | 文档/站点 |
| `19705b93` | 工具栏 apps 入口改名 Store | 客户端 UI |
| `0178d594` | 底部安全区留白 + 商城窄屏排版 | 移动端 |
| `c11a15ef` | 无链接时不显示「获取手机应用」 | 移动端 |
| `d065010f` | 聚合额度走 main（IPC）+ 密码策略 | 桌面端 + 云 pay |
| `83fe6425` | `deploy/aggregate/` 网关栈 | 部署（不进安装包） |
| `79700fed` | vendored updater 重建（js-yaml 4.3.2） | 桌面端 |
| `c88a4356` | `/debug/mobile.html` 验收页 + 配对脚本 | Web |
| `5eecfa12` | `.gitignore` 收尾 | 仓库 |
| `9d97a038` | 版本 0.1.1 + 下载页 | 发布 |

### C.1 v0.1.1 仍然缺的
厂商目录那批改动（`38cbcd3c` 免费标记/筛选/MOSS·PPIO·百川、`381ba8d7` 类型·图标·价格入口、`98f1873a` 聚合卡片·端点表、`77b12ece` 已验证能力、`11142cf9` 模型种子刷新）全部在 tag **之后**提交。实测 v0.1.1 的 `ui/assets` 里搜不到 `模思智能`、`api.ppinfra.com` —— 0.1.1 的厂商列表仍是旧的。

## D. 更新通道已经分叉（比"发错版本"更严重）

| 客户端 | 读到的 feed | feed 说的最新版 | 后果 |
|---|---|---|---|
| v0.1.0 | `https://market.mengbot.com.cn/files/releases/latest/latest.yml` | **0.1.285**（指向 `MengBot-0.1.285-setup.exe`，184 MB，2026-11-19） | 会把用户拉到**旧的内部线**，与公开发布线（0.1.x 重置）语义完全不同 |
| v0.1.1 | `https://github.com/EternalNight996/mengbot/releases/latest/download/latest.yml` | 0.1.1 | 正常 |

这也解释了桌面上那条永远消不掉的「重新加载以获得 v0.1.290-beta.3」——比较的两边根本不在同一条版本线上。

## E. 顺带发现的打包范围问题

安装包里带着 `resources/server/server/pay/*`（云端计费服务的编译产物）。桌面端需要的是本地 harness，pay 是公网服务，属于把云端代码打进了客户端包——两个版本都有，需要单独收敛（不进这次发布）。
