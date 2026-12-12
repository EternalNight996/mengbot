# 云端 API 架构：重复、耦合与拆分

范围：只讨论云端（服务器侧）API，不讨论桌面客户端本地 API。

## 1. 现在的云端 API 有哪些

| 域名 | 实际服务 | 主要接口 | 数据 |
|---|---|---|---|
| api.mengbot.com.cn | pay 服务（server/pay，Node + PostgreSQL） | /api/v1/orders、/accounts/:email/subscription、/entitlement、/market/*；/api/auth/*；/api/cloud/desktop/*；/api/admin/*；/files/* | users、user_sessions、email_codes、device_tokens、orders、market_*、admin_users、kv |
| accounts.mengbot.com.cn | Cloud control plane（cloudflare/control-plane，Worker + better-auth） | /api/auth/*（邮箱 OTP 登录）、/v1/me、/v1/installations*、/v1/highlevel/* | better-auth 用户/会话、installations、endpoints、OTP 限流 |
| cloud.mengbot.com.cn | 云端 runtime（开源服务，源码不在本仓库） | /api/auth/*（转发 control plane）、/api/cloud/desktop/*、配对、Cloud 实例 | 本地 DuckDB/服务端存储 |
| market.mengbot.com.cn | 静态站点 | 页面 + 客户端文件；/api/v1/market/* 走 api 域名 | 构建产物 |

## 2. 调用链（现状）

1. **桌面端登录**：客户端 -> pay /api/cloud/desktop/authorize -> 浏览器 pay /cloud/desktop -> 邮箱验证码（pay）-> approve -> 客户端拿 omc_ 设备令牌。
2. **Cloud 控制台登录**：浏览器 accounts.mengbot.com.cn -> control plane better-auth 邮箱 OTP -> Cloud 会话。
3. **订阅购买**：pay 订阅页 -> pay /api/auth/* 登录（pay 自己的账号）-> 订单 -> 支付 -> 订阅由 orders 推导。
4. **Cloud 权益**：Cloud Admin 调 pay /accounts/:email/entitlement（或读 session）拿套餐 caps。
5. **市场**：market 静态站 + api /api/v1/market/*（pay 内）。

## 3. 重复与强耦合

### A. 身份系统重复（最严重）

- pay 有 users / user_sessions / email_codes / 验证码登录 / 密码登录；
- control plane 有 better-auth 用户、会话、邮箱 OTP、限流；
- 两端都按邮箱建账号，**同一个邮箱可能是两个账号**，没有主键关联；
- 结果是：订阅在 pay，Cloud 在 control plane，用户要登录两次；封禁/改密/设备撤销各管一半。

### B. entitlement / 套餐重复

- pay 从 orders 推导 SubscriptionView / DesktopEntitlement；
- control plane 有自己的套餐/安装/Cloud 权益模型；
- Cloud 需要调 pay 的 /accounts/:email/entitlement 才能知道订阅；
- 同一份“用户有什么权益”存在多个读模型。

### C. 设备/令牌模型重复

- pay：device_codes + device_tokens（omc_，30 天）；
- control plane：installations + installation credential；
- cloud runtime：配对码 + 自己的会话；
- 三种令牌、三套过期/撤销逻辑，桌面端要同时理解。

### D. pay 是“多域单体”

server/pay 同时承担：

1. 账号认证（OTP/密码/会话/改密）
2. 订单与订阅（支付、退款、推导）
3. 云端设备授权（device code）
4. market 只读 API + DB 镜像 + 文件镜像
5. 管理后台（/api/admin，角色、用户、市场、设置）
6. 静态页面（buy/account/subscribe/device/admin）

其中 1、3、4、5 都不属于“支付”域。

### E. CORS / 限流 / JSON 小工具重复

pay、control plane、cloud runtime 各有一套；量不大，不建议抽框架，但契约要统一。

## 4. 目标云端 API 架构

建议按“职责 + 数据所有权”拆，不是按代码目录：

| 服务 | 职责 | 数据所有权 | 对外 |
|---|---|---|---|
| mengbot-identity（control plane） | 账号、邮箱 OTP、会话、设备/安装、角色 | better-auth 用户、session、installations | accounts.mengbot.com.cn |
| mengbot-pay | 订单、支付、退款、订阅推导、entitlement 计算 | orders、subscription 读模型 | api.mengbot.com.cn/v1/pay |
| mengbot-cloud | Cloud 实例生命周期、Cloud 会话、配额执行 | Cloud 实例数据 | cloud.mengbot.com.cn |
| mengbot-market | 市场目录、事件计数、客户端文件 | market data/files | market.mengbot.com.cn + /v1/market |
| mengbot-admin | 管理后台 API/UI | 只读聚合 + 管理操作 | admin.mengbot.com.cn |
| mengbot-contracts | 跨服务契约（JWT claims、Entitlement、Order、Device） | 无 | 私有包/子模块 |

关键原则：

- **身份唯一**：control plane 是账号/OTP/会话/设备的唯一权威；pay 不再建独立账号。
- **计费唯一**：pay 是订单/订阅/entitlement 的唯一权威；control plane/Cloud 只读，不重复推导。
- **设备唯一**：安装/设备令牌由 identity 签发，pay 和 Cloud 只验证。
- **市场独立**：market API 从 pay 移出，按自身节奏发版。
- **管理独立**：admin 从 pay 移出，避免管理权限与支付密钥同进程。

## 5. 迁移步骤

### Step 0 — 冻结与契约（1–2 天）

- 定义 contracts：IdentityClaims（sub/email/scopes）、Entitlement（plan/tier/status/expiresAt/caps）、OrderEvent、DeviceGrant；
- 先做只读适配，不改行为。

### Step 1 — 身份收敛（3–5 天）

- 选定 control plane 为唯一身份源；
- pay 的 /api/auth/email/start|verify 改为代理 control plane（或只保留兼容窗口）；
- 用户按邮箱建立映射（pay.users -> identity sub），迁移脚本 + 冲突清单；
- pay 的 user_sessions 逐步退役，改用 identity JWT；
- 桌面端设备授权改由 identity 签发，pay 只验证。

### Step 2 — 权益收敛（2–3 天）

- pay 保留 orders 与订阅推导；
- control plane 增加 entitlement 读模型，通过 pay webhook（订单支付/退款）或定时拉取更新；
- 对外只暴露一个 entitlement 接口；Cloud 和桌面端读同一份；
- 删除 control plane 里重复的套餐推导。

### Step 3 — pay 瘦身（2–3 天）

- 拆出 market API、admin API、账号认证、设备授权；
- pay 只保留 orders/subscriptions/entitlement + 支付页面；
- 数据库按 schema 拆分或用 view 过渡。

### Step 4 — 服务拆分（3–5 天）

- 按目标仓库拆：identity / pay / cloud / market / admin / contracts；
- 部署与域名不变，先内部路由切换，再切 DNS。

### Step 5 — 客户端 1.0（1 天）

- 桌面端只依赖 identity + pay entitlement 两个稳定接口；
- 发布 MengBot 1.0.0。

总工期约 **8–12 个工作日**，身份收敛是核心，不能跳。

## 6. 结论

- 有重复，而且不是“代码重复”，是**身份、权益、设备三套模型重复**；
- 有强耦合，pay 把账号、设备、market、admin 都装进了支付服务；
- 不存在一个可复用的“云端 API server”骨架；应该**拆职责**，不是合并运行时；
- 拆分第一步不是建仓库，而是把 identity 和 entitlement 的权威定下来，否则拆完两边数据对不上。

## 7. 需要你确认

1. 身份权威选 control plane（推荐）还是 pay？
2. entitlement 的权威是 pay（订单推导，推荐）还是 control plane？
3. market API 和 admin API 是否接受独立域名/独立仓库？
4. 是否允许分阶段迁移期间保留 pay 的兼容登录（推荐保留一个版本周期）。
