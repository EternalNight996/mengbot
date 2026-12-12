# 云端 API 调用库策略

问题：桌面端、市场站、管理后台、Cloud runtime 调云端 API，是不是共用一个调用库？

## 1. 现状：没有共享调用库

| 调用方 | 现有实现 | fetch 调用点数 |
|---|---|---|
| Electron 主进程 | electron/control-plane-client.mjs、cloud-account.mjs、cloud-sync-client.mjs、companion-account-service.mjs | 约 67 |
| 渲染层 src | 直接 fetch + store 封装 | 约 51 |
| pay 页面 / 管理后台 | buy/account/subscribe/device/admin 内联 fetch + users-admin/market-admin/api-admin | 约 84 |
| 市场站 | assets/app-link.js、stats.js | 约 6 |
| Cloud runtime | 自己的 control-plane/companion 客户端 | 独立 |

结果是：鉴权头、错误结构、超时、重试、401 处理、字段命名各写一遍；契约类型只在 packages/contracts 里有一部分。

## 2. 应该共享什么，不应该共享什么

### 共享

1. **契约类型**：一个 packages/api-contract，来自 OpenAPI 或 contracts，所有端生成/引用同一份。
2. **浏览器调用库**：一个 @mengbot/api-client，负责：
   - baseURL（统一 api.mengbot.com.cn）
   - Bearer / cookie 注入
   - 错误归一化（{ error, code, retryAfter }）
   - 超时、AbortSignal、JSON 解析
   - 401 统一跳登录
   - 分页/重试等通用逻辑
3. **契约测试**：同一份 JSON fixture 在 pay 和 client 解析一致。

### 不共享

1. **Electron 传输层**：现有 control-plane-client 有安全约束（redirect: error、响应大小上限、opaque error、设备令牌、浏览器打开回调），不能换成浏览器 fetch 客户端。它只共享类型。
2. **服务端到服务端客户端**：Cloud runtime、pay 调 identity 时用 service token/mTLS，和浏览器客户端信任模型不同。
3. **Cookie 策略**：浏览器 SameSite/Secure 与 Electron 不同，不能一个实例走天下。

## 3. 推荐架构

~~~text
packages/api-contract     OpenAPI 3.1 + 生成的 TS 类型（无运行时代码）
packages/api-client       浏览器 fetch 客户端（market/admin/pay 页面）
electron/*-client.mjs     保留独立传输，使用 api-contract 类型
server/*-client.ts        服务间客户端（service token）
~~~

生成方式：

- cloud-api 暴露 /openapi.json；
- CI 用 openapi-typescript 生成 types，openapi-fetch 提供浏览器客户端；
- 生成的代码提交到仓库，CI 校验 spec 漂移；
- 禁止手写第二份请求/响应类型。

## 4. 分阶段落地

### Step 1 — OpenAPI（2–3 天）

- 给 cloud-api 的 6 个模块加 schema 注解/手写 openapi.json；
- 先覆盖桌面端和管理后台真正用到的接口；
- /openapi.json 只在内网/管理端可读，或公开只读。

### Step 2 — 生成契约（1–2 天）

- packages/api-contract 生成 types；
- packages/api-client 实现 fetch 封装；
- 先在管理后台和市场站试用。

### Step 3 — 桌面端接类型（2 天）

- electron 各 client 改用 api-contract 类型；
- 传输层不动，避免破坏安全约束；
- 删除重复的 entitlement/subscription/device 类型。

### Step 4 — 服务间客户端（1–2 天）

- Cloud runtime 调 identity/entitlement 用独立 client；
- service token + 超时 + 重试 + 幂等键。

## 5. 收益与代价

收益：

- 字段/错误/鉴权只定义一次；
- 改 API 时 CI 能发现调用方类型断裂；
- 新增 market/admin 页面不用再复制 fetch。

代价：

- 需要维护 OpenAPI；
- 静态站/内联页面要引入构建或服务端托管 api-client.js；
- Electron 传输层不会统一，需接受“类型共享、传输不共享”。

## 6. 结论

- 现在**不是**共享一个调用库，而是各端各写；
- 应该共享的是**契约 + 浏览器客户端**，不是所有运行时共用一个 fetch；
- Electron 保留自己的安全传输，只共享类型；
- 统一云端 API 是前提：一个 baseURL、一套错误结构，客户端才值得统一。
