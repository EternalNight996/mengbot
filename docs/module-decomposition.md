# 模块重复与耦合分析（拆分前置）

结论：不存在一个可以抽出来的通用 API server。MengBot 里有三个不同的 API 运行时，信任边界、数据库、部署位置都不同，强行合并会制造更强耦合。真正该先处理的是跨服务契约重复和 pay 单体内部职责混杂。

## 1. 实测依赖图

| 模块 | 规模 | 依赖 | 被谁依赖 |
|---|---|---|---|
| server/index.ts（本地桌面 API） | 15198 行 | shared（约 946 处 import） | 仅客户端 |
| server/pay（公网 pay/admin API） | 23 文件 / 4491 行 | 仅 contracts（6 处），源码不 import shared | 独立部署 |
| cloudflare/control-plane | 22 文件 / 11252 行 | 独立（wrangler） | 独立部署 |
| shared/ | 210 文件 / 21100 行 | 少量 contracts | src 约 523 处、server 约 946 处、scripts 24 处 |
| packages/contracts | 1 文件 / 98 行 | 无 | pay 6 处、server 6 处、shared 1 处 |
| apps/market | 14 文件 / 2161 行 | 无（读 teams 仓库 + 本地 data） | 独立部署 |
| electron + src | 约 341k 行 | shared、contracts | 客户端 |

关键事实：

- pay 源码不依赖 shared（之前统计到的 70 处是 nodemailer 的 node_modules，误报）；
- 本地 API 与公网 pay 之间没有共享运行时代码，只共享 contracts 的 6 个 import；
- shared 是客户端内核，不是通用库；不要为了复用把它拆给 market/pay/cloud。

## 2. 三个 API server，不是一个

| API | 职责 | 建议归属 |
|---|---|---|
| 本地桌面 API（server/index.ts） | 机器人、房间、任务、技能、本地配置、/api/unlock | 留在客户端仓库，不对外拆 |
| 公网 pay/admin API（server/pay） | 订单、订阅、账号、邮件验证码、云端设备授权、market 只读 API、管理后台 | 拆成 mengbot-pay；后续可再拆 admin |
| Cloud control plane（cloudflare/control-plane） | 云端账号、组织、安装凭证、套餐 | 拆成 mengbot-cloud |

不建议抽一个公共 api-server 包：本地 API 依赖 15k 行客户端运行时，pay 依赖 PostgreSQL 和管理后台，cloud 跑在 Worker 上，三者没有可复用的服务骨架。

## 3. 重复与强耦合清单

### A. 跨服务契约重复（优先修）

| 重复 | 位置 | 处理 |
|---|---|---|
| 订阅视图 | pay subscriptions.ts 的 SubscriptionView vs electron/cloud-account.d.mts 的 subscription | 合并到 contracts 的 SubscriptionView |
| entitlement | pay DesktopEntitlement vs electron entitlements（plan/tier/status/caps） | 合并到 contracts 的 Entitlement |
| 设备授权 | pay device token/entitlement vs electron CloudAccountState | 定义 DeviceSession / DeviceGrant |
| 团队目录 | server/team-library.ts 的 TeamCatalogEntry vs market catalog 输出 | 合并 Catalog / TeamEntry 契约 |
| 订单类型 | pay orders.ts 从 contracts 再导出 | 去掉重复导出，只保留一处 |

这些不是代码复用问题，而是同一份 JSON 在不同端各写一遍类型，拆分后会立刻漂移。

### B. pay 单体（拆分前必须模块化）

server/pay/server.ts 2048 行，至少混了 7 个职责：

- HTTP 基础（json/readBody/CORS/限流）
- 账号认证（邮箱验证码、密码、会话、密码重置）
- 订单与订阅（创建、查询、确认、退款）
- market 只读 API + DB 镜像 + 文件镜像
- 云端桌面设备授权（authorize/token/approve/session/revoke）
- 管理后台（/api/admin/*、角色、设置、用户、市场管理）
- 静态页面（buy/account/subscribe/device/admin）

建议拆成 http.ts / auth.ts / orders.ts / market-api.ts / device.ts / admin/ / pages.ts，server.ts 只做组装（<200 行）。

### C. 管理后台嵌在 pay 里

admin.html 1056 行 + admin 路由 + 角色 + 设置 + market 管理都在 pay。第一阶段跟 pay 走；以后要独立 mengbot-admin，先把 admin 路由和静态资源抽成 admin 子模块。

### D. pay 与 market 的构建耦合

pay 的 Dockerfile 需要 apps/market/data 和 dist/cn/files，这是目录拆分后唯一会直接断掉的地方。必须先改成 market 发布 market-data-<version>.tgz，pay 部署时下载挂载。

### E. shared 内核

shared 210 文件、21k 行，src 和 server 都重度依赖，只能跟着客户端走。market/pay/cloud 不应 import shared；目前也确实是 0。

### F. HTTP 小工具重复

本地 server 和 pay 各自有 json/readBody/限流/CORS，合计几百行。抽公共包收益低、耦合高；建议保持各自实现，直到第三个服务也需要同一套逻辑再考虑。

## 4. 调整后的拆分顺序

原方案按目录拆，跳过了契约收敛和 pay 模块化，会导致拆完就漂移。改为：

### Phase 0 — 契约收敛（1–2 天）

- contracts 增加 SubscriptionView、Entitlement、DeviceGrant、TeamCatalog；
- pay 与 electron 删除重复定义，改用 contracts；
- 契约测试：同一份 JSON 在 pay/client 解析结果一致；
- 产出 contracts v1.0.0。

### Phase 1 — pay 内部模块化（2–3 天）

- 拆 http/auth/orders/subscriptions/market/device/admin/pages；
- server.ts 变组装层；
- pay 测试保持全过，新增路由级测试；
- 产物不变，部署不变。

### Phase 2 — market 拆分（1 天）

- subtree split apps/market；
- teams 改 submodule；
- CI 产出 market-data tgz；
- HK 部署脚本迁到 infra。

### Phase 3 — pay 拆分（1 天）

- subtree split server/pay；
- contracts submodule；
- Docker 去掉 apps/market，部署时挂载 market-data；
- 干净 clone + Docker build + 测试。

### Phase 4 — cloud 拆分（0.5 天）

- control-plane + enterprise → mengbot-cloud；
- wrangler 部署独立。

### Phase 5 — 客户端瘦身 + 1.0.0（1 天）

- 删除已拆目录；
- contracts submodule；
- Windows/Linux 构建，发布 mengbot-releases v1.0.0。

### Phase 6 — admin 拆分（可选，1 天）

- 如果客服/运营要独立部署，再把 admin/ 抽出。

### Phase 7 — infra/CI/release（1 天）

- deploy/ → mengbot-infra；
- 各仓库 CI + releases 仓库只收产物。

总工期约 8–10 个工作日，比原计划多 3–4 天，主要是契约收敛和 pay 模块化；这两步不做，拆完必然互相追着改。

## 5. 每一步的验收闸门

1. 每个仓库对 packages/contracts 的越级相对引用为 0（只允许 submodule 路径）；
2. market/pay/cloud 对 shared 的引用为 0；
3. pay 镜像内不存在 apps/market 文件；
4. 每个仓库干净 clone 后能构建/测试；
5. 契约变更必须先发 contracts tag，再更新各仓库指针；
6. releases 仓库只允许 release assets，CI 检查路径。

## 6. 回答你的问题

- 重复模块：有，且集中在契约层（订阅、entitlement、设备、团队目录），不是业务代码；
- 复用耦合强的模块：shared（客户端内核）、pay/server.ts（单体）、admin（嵌在 pay）；
- api server：三个不同运行时，不抽公共 server；本地 API 跟客户端，pay 和 cloud 各自独立；
- 下一步建议：先做 Phase 0 契约收敛，再 Phase 1 pay 模块化；这两步完成后再建新仓库，风险最低。
