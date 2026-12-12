# 统一云端 API / 单数据库架构（修正版）

你的判断是对的：云端应该只有**一个 API 服务统一访问数据库**。我上一版把 identity / pay / cloud 拆成各自持库的服务，属于过度设计，会制造分布式单体。这里改成“一个 API + 一个 PostgreSQL + 内部模块”的方案。

## 1. 现状：数据库被拆成了两份

| 数据库 | 归属 | 存了什么 |
|---|---|---|
| PostgreSQL（mengbot-pg） | pay 服务 | users、user_sessions、email_codes、device_tokens、orders、market_*、admin_users、kv |
| Cloudflare D1（mengbot-control-plane） | control plane | better-auth 用户/会话、installations、endpoints、OTP 限流 |
| 每台 Cloud 实例本地存储 | cloud runtime | 实例自己的会话/配对/运行数据（不属于账号库） |

结果：同一个邮箱在两个库各有一个账号；订阅在 PG、Cloud 安装在 D1；设备令牌三套。

## 2. 目标：一个云端 API，一个数据库

~~~text
桌面端 / 市场站 / 管理后台 / Cloud runtime
                │  HTTPS（统一 api.mengbot.com.cn）
                ▼
        mengbot-cloud-api（单一可部署服务）
        ├─ identity     账号、OTP、会话、设备/安装
        ├─ billing      订单、支付、退款、订阅推导
        ├─ entitlement  套餐/额度读模型
        ├─ market       目录、事件、客户端文件
        ├─ admin        角色、用户、市场、设置
        └─ cloud        安装、Cloud 实例、配额
                │  只有一个连接池
                ▼
          PostgreSQL（唯一权威库）
~~~

边界规则：

1. 只有 cloud-api 持有数据库凭证；其他服务一律通过 HTTPS 调用它。
2. Cloud runtime 不再拥有账号库，登录/安装/权益都调 API。
3. 市场站、管理后台是静态前端，只调 API。
4. 桌面端只拿一种会话/设备令牌。
5. D1 退役；Cloudflare 只保留 CDN/WAF，不存账号。

## 3. 为什么不是微服务

- 订单支付成功后要同时写订阅、更新 entitlement、发设备通知，**跨表事务**放在一个库最稳；
- 用户量远没到需要拆库；拆服务只会带来分布式事务、双写、最终一致；
- 当前真正的痛点是“两个身份库 + 三套设备令牌”，不是单库性能；
- 未来真要大流量，可以先把 market 只读、admin 只读拆成独立进程，但**仍然只读同一个库的只读副本**，不另起权威库。

## 4. 仓库怎么拆（按产物，不按数据库）

| 仓库 | 内容 | 数据库 |
|---|---|---|
| mengbot | 桌面客户端 | 不直连 |
| mengbot-cloud-api | 上面 6 个模块，一个可部署服务 | **唯一持有者** |
| mengbot-market-site | 市场静态站构建 | 不直连 |
| mengbot-admin-ui | 管理后台静态前端（可选） | 不直连 |
| mengbot-contracts | API 契约（claims、entitlement、order、device、catalog） | 无 |
| mengbot-infra | 部署、Caddy、compose、runbook | 无 |
| mengbot-releases | 客户端安装包 | 无 |

注意：admin 和 market 可以拆仓库/拆部署，但**接口仍在 cloud-api**；不要让它们各自连库。

## 5. 改造步骤

### Step 0 — 盘点与冻结（1 天）

- 列出 PG 与 D1 的所有表、行数、写入方；
- 冻结新表；确认账号冲突清单（同邮箱两账号）；
- 备份 PG 与 D1。

### Step 1 — 契约（1–2 天）

contracts 定义：

- IdentityClaims（sub/email/scopes）
- Session/DeviceGrant
- Entitlement（plan/tier/status/expiresAt/caps）
- OrderEvent（paid/refunded）
- Catalog（团队/技能/应用）

### Step 2 — PG schema 合并（2–3 天）

在同一个 PostgreSQL 建 schema：

- identity：users、sessions、email_codes、devices、installations
- billing：orders、subscriptions/entitlement
- market：items、events、files
- admin：admin_users、audit、settings
- cloud：cloud_instances、quota

原则：一个迁移目录、一个连接池、一个备份策略。

### Step 3 — 身份迁移（3–5 天）

- control plane 的 better-auth 改为 PostgreSQL 适配（或把 OTP/会话逻辑并入现有 pay auth，二选一）；
- D1 用户/会话/OTP/installations 导入 PG，按邮箱合并冲突；
- 双写窗口：新登录写 PG，旧 D1 只读；读切换后停写；
- accounts.mengbot.com.cn 变成 API 的 BFF/跳转，不再直接持库。

### Step 4 — 设备与权益收敛（2–3 天）

- 设备/安装统一为 identity.devices + 一种令牌；
- entitlement 只由 billing 计算，cloud 只读；
- 删除 D1 和 pay 中重复的套餐推导。

### Step 5 — API 瘦身（2–3 天）

- 把 server/pay 的 2048 行按 6 个模块拆开；
- market/admin/identity/device 变成内部模块，路由前缀保留；
- 对外域名与路径不变，客户端无感。

### Step 6 — Cloud runtime 改造（2–3 天）

- 去掉账号库访问，改为调 API 校验会话/取权益；
- 安装/配对走 identity；
- 只保留实例本地运行数据。

### Step 7 — 仓库拆分 + 客户端 1.0（2–3 天）

- cloud-api 单仓库（模块目录，不再拆服务）；
- market-site / admin-ui / client / infra / releases 各自独立；
- 客户端接统一 API，发 1.0.0。

总工期约 **12–16 个工作日**。比“拆微服务”少一半风险，核心是 D1→PG 和身份合并。

## 6. 风险与对策

| 风险 | 对策 |
|---|---|
| PostgreSQL 单点 | 主备/定时备份/PITR；Cloud API 多副本 |
| D1 迁移丢数据 | 全量导出 + 校验和 + 双写窗口 + 回滚开关 |
| 同邮箱两账号 | 迁移前生成冲突清单，人工确认合并规则 |
| 失去 Cloudflare 边缘鉴权 | API 前面加 WAF/限流；会话校验集中 |
| 单服务发布影响面大 | 模块开关 + 灰度 + 健康检查 |
| 管理后台与支付同进程 | 先拆 UI/路由，权限已 RBAC；后续可拆只读进程 |

## 7. 结论

- 云端 API 应该是**一个服务、一个数据库、六个内部模块**；
- 现在的问题是 pay 与 control plane 各自持库、身份/权益/设备重复；
- 拆分顺序是“先合库、再合身份、再瘦身、最后拆仓库”，不是先拆服务；
- market/admin 可以独立部署，但不能独立持库。

## 8. 需要你确认

1. 身份实现统一到 **better-auth + PostgreSQL**，还是现有 pay 自研 auth？
2. accounts.mengbot.com.cn 保留为 API 的 BFF/跳转，还是直接下线？
3. admin-ui / market-site 是否拆成独立静态仓库？
4. 迁移窗口能否接受一次短时停机（建议 ≤10 分钟）做 D1→PG 切换？
