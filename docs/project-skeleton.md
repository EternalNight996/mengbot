# MengBot 项目骨架

目标形态：**一个云端 API + 一个 PostgreSQL + 多个薄客户端**。源码按仓库隔离，契约单源，静态资源走 CDN。

## 1. 当前 monorepo 骨架

| 目录 | 角色 | 去向 |
|---|---|---|
| electron/ | Electron 主进程、云账号、传输层 | 客户端仓库 |
| src/ | 渲染层 React | 客户端仓库 |
| server/ | 本地桌面 API（机器人/房间/任务/技能） | 客户端仓库 |
| shared/ | 客户端与服务端共用内核（210 文件） | 客户端仓库 |
| companion/、connector/ | 伴侣进程、连接器 | 客户端仓库 |
| packages/contracts/ | 跨端契约（98 行） | contracts 仓库 / 子模块 |
| server/pay/ | 公网 pay/admin/device/market API | cloud-api 仓库 |
| cloudflare/control-plane/ | 云端账号/安装/控制面 | 并入 cloud-api 或独立 cloud 仓库 |
| apps/market/ | 市场构建与静态站 | market-site 仓库 |
| apps/docs/ | 文档站（Next.js） | docs 仓库（可选） |
| deploy/ | HK/Baidu/Fly/Caddy/compose | infra 仓库 |
| build/、assets/、public/、scripts/ | 客户端构建资源与脚本 | 客户端仓库 |
| .github/workflows/ | CI/发布 | 各仓库各自维护 |

## 2. 目标仓库骨架

### 2.1 mengbot（桌面客户端，private）

~~~text
mengbot/
├─ electron/
│  ├─ main.mjs                 # 组装
│  ├─ cloud-account.mjs        # 云端账号状态
│  ├─ control-plane-client.mjs # 控制面传输
│  ├─ cloud-sync-client.mjs
│  └─ companion-account-service.mjs
├─ src/                        # 渲染层
│  ├─ components/
│  ├─ state/
│  ├─ lib/
│  └─ locales/
├─ server/                     # 本地桌面 API
│  ├─ index.ts                 # HTTP/SSE 组装（后续可拆）
│  ├─ routes/
│  ├─ host/
│  ├─ drivers/
│  ├─ store.ts
│  └─ config.ts
├─ shared/                     # 客户端内核（不可被 pay/cloud 引用）
├─ companion/
├─ connector/
├─ packages/contracts/         # git submodule
├─ build/
├─ assets/
├─ public/
├─ scripts/
├─ package.json
└─ electron-builder.yml
~~~

版本：1.0.0 起；产物 MengBot-1.0.0-setup.exe / MengBot-1.0.0-x86_64.AppImage。

### 2.2 mengbot-cloud-api（公网 API，private）

~~~text
mengbot-cloud-api/
├─ src/
│  ├─ app.ts                   # 组装、路由注册
│  ├─ config.ts                # 环境变量集中读取
│  ├─ http/
│  │  ├─ json.ts               # 响应/错误
│  │  ├─ read-body.ts
│  │  ├─ cors.ts
│  │  └─ rate-limit.ts
│  ├─ db/
│  │  ├─ pool.ts
│  │  ├─ migrations/
│  │  └─ repositories/
│  ├─ modules/
│  │  ├─ identity/             # 账号、OTP、会话、设备/安装
│  │  ├─ billing/              # 订单、支付、退款
│  │  ├─ entitlement/          # 订阅推导、caps
│  │  ├─ market/               # 目录、事件、文件 manifest
│  │  ├─ admin/                # RBAC、用户、订单、市场、设置
│  │  └─ cloud/                # 安装、Cloud 实例、配额
│  ├─ contracts/               # git submodule
│  └─ openapi/
├─ tests/
├─ Dockerfile
├─ compose.yaml
└─ package.json
~~~

每个 module 固定结构：

~~~text
modules/<name>/
├─ routes.ts        # HTTP 入参/出参，薄
├─ service.ts       # 业务规则
├─ repository.ts    # SQL
├─ types.ts         # 模块内部类型
└─ service.test.ts
~~~

数据所有权：

| 模块 | 表 |
|---|---|
| identity | users、sessions、email_codes、devices、installations |
| billing | orders、refunds |
| entitlement | 只读视图（orders 推导），不建重复套餐表 |
| market | market_items、market_events、market_files |
| admin | admin_users、admin_audit、settings |
| cloud | cloud_instances、quota |

### 2.3 mengbot-market-site（private）

~~~text
mengbot-market-site/
├─ scripts/           # extract/build/sync/verify
├─ data/              # catalog、curated、market.json
├─ assets/
├─ packages/          # 生成产物（不入库）
└─ package.json
~~~

依赖：mengbot-teams 子模块；构建后发布 market-data-<version>.tgz。

### 2.4 mengbot-admin-ui（可选，private）

~~~text
mengbot-admin-ui/
├─ src/
├─ public/
└─ package.json
~~~

只调 cloud-api /admin/*，不连库。

### 2.5 mengbot-contracts（private）

~~~text
mengbot-contracts/
├─ src/
│  ├─ identity.ts    # IdentityClaims、Scope
│  ├─ billing.ts     # OrderSummary、PayKind、OrderEvent
│  ├─ plans.ts       # SubscriptionPlan、UNLOCK_SKUS
│  ├─ entitlement.ts # Entitlement、caps
│  ├─ device.ts      # DeviceGrant、DeviceSession
│  └─ market.ts      # Catalog、TeamEntry、ResourceManifest
└─ package.json
~~~

版本：语义化，当前 1.0.0；各仓库用 submodule 锁 commit。

### 2.6 mengbot-infra（private）

~~~text
mengbot-infra/
├─ edge/        # Caddyfile、证书挂载说明
├─ baidu/       # pay/cloud 部署脚本
├─ hk/          # market/edge 部署脚本
├─ fly/         # 可选
├─ compose/
└─ runbooks/
~~~

### 2.7 Releases

客户端安装包发布在公开的 `mengbot` 仓库 Releases（tag v1.0.0 起），不再单独建 releases 仓库。

## 3. 依赖方向

| 从 | 到 | 允许 |
|---|---|---|
| client | cloud-api | HTTPS |
| client | contracts | submodule |
| admin-ui | cloud-api | HTTPS |
| market-site | cloud-api（market API） | HTTPS |
| market-site | CDN | 静态资源 |
| cloud runtime | cloud-api | HTTPS（service token） |
| cloud-api | PostgreSQL | 唯一 |
| cloud-api | contracts | submodule |
| infra | 各服务 | 部署，不 import 代码 |

禁止：反向依赖、跨模块直接 import、客户端直连数据库、多个服务各自持库。

## 4. 关键契约

1. IdentityClaims：sub、email、scopes、aud、exp、jti
2. Entitlement：plan、tier、status、expiresAt、version、caps
3. SubscriptionView：sku、name、activeUntil、daysLeft、bots、apps
4. OrderEvent：orderId、sku、status、paidAt、refundedFen
5. DeviceGrant：deviceId、userCode、expiresAt、token
6. Catalog / TeamEntry：format、version、teams
7. ResourceManifest：kind、url、format、files、expiresAt

## 5. 请求流

### 桌面端

device code -> 浏览器 approve -> access + refresh -> GET /v1/market/resources -> CDN 下载 -> 调 /v1/orders、/v1/cloud/*。

### 管理端

浏览器会话 Cookie -> /v1/admin/*（CSRF）-> RBAC 校验 -> 审计。

### Cloud runtime

client_credentials -> service token -> /v1/identity/introspect、/v1/entitlement。

### 市场站

匿名 -> manifest + CDN；登录 -> 点赞/安装计数。

## 6. 目录与命名规范

- 路由文件只做参数校验和响应，不写业务；
- 业务在 service，SQL 在 repository；
- 模块之间只通过 service 接口调用，不跨模块读表；
- 迁移文件按 0001、0002 递增，只前进不回滚；
- 错误码统一 { error, code, retryAfter? }；
- 环境变量只在 config.ts 读取，禁止散落。

## 7. 落地顺序

1. contracts：先定义上面 7 个契约；
2. cloud-api：先合并 identity + billing + entitlement，再迁 market/admin/cloud；
3. market-site：改为消费 cloud-api 的 market 清单；
4. admin-ui：拆出静态前端；
5. client：瘦身 + 1.0.0；
6. infra/releases：部署与发布。

## 8. 不在骨架内

- 密钥、证书、pay.env：只在服务器/Secrets；
- dist/、release/、node_modules/、生成数据：不入库；
- 历史备份、临时脚本：不进主仓库。
