# 产品统计国内替代与管理端接入方案

目标：替换美国 PostHog；数据留在境内；能在管理端查看/导出行为分析；市场计数继续用自有平台。

## 1. 现状

- 客户端 src/lib/analytics.ts 使用 posthog-js，端点 us.i.posthog.com，默认开启，设置里可关。
- 事件：app_opened / app_first_open / app_active + 功能计数；属性有 allowlist，URL/referrer 会删除。
- 管理端目前只管理用户/订单/市场/权限，没有行为分析页面。

## 2. 可选方案对比（2026-11-10 查询）

| 方案 | 许可证 | Star | 部署 | 行为分析 | 管理端接入 | 结论 |
|---|---|---|---|---|---|---|
| Umami 自托管 | MIT | 40,032 | Node + PostgreSQL/MySQL，Docker 简单 | 事件、目标、留存、漏斗、cohort、实时 | REST API + 可嵌入/代理 | 推荐短期 |
| Matomo 自托管 | GPL-3.0 | 22,020 | PHP + MySQL，较重 | 成熟，漏斗为付费插件 | API/iframe | 备选 |
| PostHog 自托管 | 核心 MIT + 企业版 | 40,724 | ClickHouse/Kafka/Redis，重 | 最全，含回放 | API/iframe | 运维成本高 |
| 神策 / GrowingIO | 商业 | — | SaaS/私有化 | 企业级 | 厂商控制台/API | 预算充足再考虑 |
| 友盟 / 百度统计 | 免费 SaaS | — | 国内云 | 偏 Web/App | 厂商控制台 | Electron 支持弱 |
| 自建 first-party | 自有 | — | cloud-api + PostgreSQL | 自己定义 | 原生管理端 | 推荐长期 |

结论：

- 短期用 Umami 自托管，1–2 天可上线，先摆脱 PostHog。
- 长期把事件写入 cloud-api 的 PostgreSQL，管理端原生查询；Umami 可继续作为可视化层或退役。
- 市场计数已经是自有 api.mengbot.com.cn/api/v1/market/events，境内、第一方，不需要替换；市场页面访问统计可复用同一套 Umami。

## 3. 推荐架构（短期）

~~~text
桌面客户端（主进程批量发送）
        │ HTTPS POST /api/send
        ▼
analytics.mengbot.com.cn（Umami，境内服务器）
        │ PostgreSQL
        ▼
管理端 /api/admin/analytics/*（cloud-api 代理）
        │ 服务端持有 Umami API Key
        ▼
管理后台“行为分析”页面（RBAC analytics:read）
~~~

要点：

- Umami 部署在境内（百度服务器或新国内 VPS），不跨境；关闭 Umami 自身遥测。
- 客户端只发匿名 install id、事件名、allowlist 属性、版本、平台；不发 URL、邮箱、会话内容、主机名。
- 首次启动默认关闭，用户主动开启；设置里可随时关闭。
- IP 不落库：Umami 配置匿名化/不存 IP；或通过代理写入固定占位。
- 管理端不直接暴露 Umami 登录；cloud-api 代理查询，RBAC 控制。

## 4. 管理端怎么获取数据

### 4.1 管理页面

新增“行为分析”菜单（super_admin / ops 可见）：

- 概览：DAU/WAU/MAU、打开次数、版本分布、平台分布；
- 功能采用：机器人创建、连接器连接、订阅转化、云电脑使用；
- 留存/漏斗：首次打开 → 创建机器人 → 首次对话 → 7 日留存；
- 明细：按事件/版本/平台筛选，导出 CSV。

### 4.2 接口

~~~text
GET /api/admin/analytics/overview?range=30d
GET /api/admin/analytics/events?event=app_opened&range=7d
GET /api/admin/analytics/funnel?steps=app_first_open,bot_created,message_sent
GET /api/admin/analytics/export?range=30d
~~~

cloud-api 内部调用 Umami API（API Key 只放服务端 env），做缓存（60s）和字段裁剪；权限走 Casbin analytics:read，访问写审计。

### 4.3 原始数据

- Umami 自带 CSV 导出；
- 需要 SQL 分析时，直接连 Umami 的 PostgreSQL 只读账号；
- 长期 first-party：analytics_events 表在 cloud-api 库，管理端直接 SQL/视图。

## 5. 事件与隐私

保留现有 allowlist 规则：

- 只允许计数、布尔、固定枚举；
- 禁止 URL、路径、referrer、邮箱、主机名、消息、文件名、密钥；
- install id 用随机值，不与账号绑定；可选按用户哈希（登录后）用于留存，但需告知；
- 保留期 180 天，管理端可删除单 install 数据；
- 首次启动同意页：开启匿名统计 / 不开启；默认不开启。

## 6. 迁移步骤

1. 境内服务器部署 Umami（Docker + PostgreSQL），域名 analytics.mengbot.com.cn，只开 HTTPS。
2. 建站点 MengBot Desktop，拿 website id；关闭外部遥测、IP 存储。
3. 客户端 analytics.ts 去掉 posthog-js，改为主进程批量 POST /api/send；保留 opt-out key 和 allowlist。
4. 首次启动加同意页；默认关闭；设置开关不变。
5. cloud-api 加 /api/admin/analytics/* 代理 + Casbin 权限 + 缓存。
6. 管理端加“行为分析”页面（先概览+事件表，再漏斗/留存）。
7. 删除 posthog-js 依赖和 token；更新 PRIVACY.md。
8. 回归：关闭统计后零请求；开启后事件可在 Umami 实时看到；管理端数字与 Umami 一致。

工期：Umami 部署 0.5 天；客户端替换 1 天；管理端代理+概览 1–2 天；漏斗/留存 1–2 天。合计 3–5 天。

## 7. 长期 first-party（可选）

在 cloud-api 增加：

~~~sql
create table analytics_events (
  id bigserial primary key,
  occurred_at timestamptz not null,
  install_id text not null,
  event text not null,
  props jsonb not null default '{}',
  app_version text,
  platform text,
  source text not null default 'desktop'
);
create index on analytics_events (occurred_at);
create index on analytics_events (event, occurred_at);
~~~

- 客户端直接 POST /v1/analytics/events，cloud-api 校验 allowlist、限流、去重；
- 管理端原生查询，不依赖第三方；
- 市场计数也写入同表（source=market），统一分析；
- 可视化可接 Metabase（AGPL，50k stars）只读连库，或管理端自己画。

## 8. 市场计数

- 现有 api.mengbot.com.cn/api/v1/market/events 是自有境内服务，无需替代。
- 若要看市场页面访问：给 market 站点加 Umami 站点，或复用 first-party 事件表。
- 不建议再引入第三方向量。

## 9. Umami 原理与资源

Umami 是自托管的轻量 Web/产品分析：

- 页面引入约 2–3 KB 的 tracker（或服务端直接 POST /api/send）；
- tracker 只上报页面/事件、来源、设备、浏览器、系统等匿名字段，不写 Cookie，不做指纹；
- 服务端写入 PostgreSQL/MySQL，仪表盘按时间/维度聚合；
- 支持事件、目标、留存、漏斗、cohort、实时、CSV 导出、REST API；
- 可关闭自身遥测、IP/地理存储，数据完全在自己的库。

资源估算（小站/客户端事件量）：

| 组件 | 内存 | CPU | 磁盘 |
|---|---|---|---|
| Umami 应用（Node） | 150–300 MB | 0.1–0.3 vCPU 空闲 | 镜像约 0.5 GB |
| PostgreSQL | 200–500 MB | 低 | 约 1–2 KB/事件，100 万事件约 1–2 GB |
| 合计建议 | 1 GB 内存起 | 1 vCPU | 10 GB 起 |

部署在百度现有 2C4G 机器上通常够用；如果 pay 已经吃满，单独开 1C2G/2C2G 国内 VPS 更稳。10 万 PV/月以内，1C1G + 独立 PG 也能跑。

## 10. 市场页面现状

- market 的 stats.js 已经只调 api.mengbot.com.cn（境内自有），没有 Google/PostHog 等国外统计；
- 它现在只统计模板 view/like/install，不统计页面 PV/UV/来源；
- 如果要页面访问行为：给 market 加一个 Umami 站点（同一实例），或把 pageview 写进 first-party 事件表；不需要再引第三方。

## 11. 建议

先做 Umami 自托管 + 管理端代理（3–5 天），同时把统计默认改为 opt-in；first-party 作为 1.x 后续演进。

## 10. 需要确认

1. 境内服务器用百度现有机器，还是新开一台国内 VPS？
2. 管理端行为分析先做“概览+事件”，还是直接上漏斗/留存？
3. 统计默认关闭（推荐）还是保留默认开启但首次弹窗告知？
