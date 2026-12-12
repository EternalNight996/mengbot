# P1 客户端「登录即连」设计 + 改动清单

状态：**客户端侧设计、改动清单、可跑 mock 已完成**。真实 `apikey.mengbot.com.cn` device 接口未接，等 APIKey 负责人 P0 上线后按本文第 10 节接线。
依据：`F:\MengBotJob\mengbot-apikey\docs\ui-refactor-spec.md` 第 7、9 节；并已只读核对 P0 现网实现 `mengbot-apikey/server/devices.mjs` 与 `server/index.mjs` 741–786、534–565 的实际字段/状态码。仓库 `F:\MengBotJob\mengbot\mengbot`（未改 apikey 仓，未部署，未改生产配置）。

---

## 1. 结论

1. **不覆盖用户现有的 `openaiCompat`**。新增一个独立引擎实例 `mengbotAccount`（driver 仍是 `openai-compat`，地址固定 `https://apikey.mengbot.com.cn/v1`），登录后出现在模型选择里，标注「MengBot 账号 · 梦币」。
2. **device flow 全部在主进程**。渲染进程只拿 `user_code`、授权页地址、余额和状态，永远拿不到 `mb_acct_` 令牌。
3. **令牌进系统凭据库**（现有 `credentials.bin` + Electron `safeStorage`），配置里只留非敏感元数据（用户 id / 邮箱 / 连接时间 / 默认模型）。令牌不进 `config.json`、不进日志、不进 IPC。
4. **手动密钥保留**。现有 `openaiCompat` 行改名为「其他客户端（Cherry Studio / Chatbox / 脚本）」，`sk-gl-…` 继续可用；登录账号不要求粘贴任何 key。
5. **过期 / 吊销 = 重新授权，不是静默续期**。检测到 401/403 后清掉旧令牌、保留账号信息、自动发起一次新的 device flow 并打开浏览器，页面给「登录已过期 / 设备被吊销，请重新批准」的明确提示。
6. **余额复用现有 `/api/aggregate/usage` 卡片**。把账号令牌喂给现有 `gateway-account` 的同一套 `/entitlements` + `/balance` 查询，展示「已连接 · 梦币 1,200」；查不到就显示「—」，不编 0。

本轮 mock 已跑通：start → 待批 → 批准 → 一次性令牌 → `/v1/models` + `/v1/entitlements` → 二次兑换 409 → 吊销后 401 → 需重新授权；10 条单测全绿。

---

## 2. 范围

**本轮做**
- 客户端侧设计（登录入口、device start/轮询/批准、凭据存储、过期与吊销、与模型选型衔接）。
- 按 P0 契约做本地假 device 端点的可跑 mock，含单测与演示脚本。
- 真实接入的逐步改动清单、验收步骤、风险清单。

**本轮不做**
- 不改 `F:\MengBotJob\mengbot-apikey` 任何文件。
- 不部署客户端、不改生产配置、不打 tag。
- 不实现管理端（模型商店 / 上架 / 调价），那是 P0 的 apikey 仓。
- 不在本轮把 mock 接入 Electron 生产路径；真实接线等 P0 接口可用。

---

## 3. 现状：为什么不能直接复用

| 现有能力 | 位置 | 结论 |
|---|---|---|
| 系统凭据库 | `electron/main.mjs` `loadSecureCredentials` / `saveSecureCredentials`、`credentials.bin`；`workspace-credentials.mjs` 把凭据映射成子进程 env | **复用**，新增一个 `mengbotAccountToken` 槽位 |
| 网关余额卡 | `server/gateway-account.ts` 读 `openaiCompat.key/url`，查 `/entitlements`、`/balance`、`/usage`；`src/components/keys/AggregateQuotaCard.tsx` 只画数字 | **复用接口形状**，数据源改成账号令牌 |
| 设备码登录 UI | `src/components/DeviceSignIn.tsx` | **不复用组件**：它是 Codex/Grok/Kimi 的引擎 OAuth，流程与文案都不同；只复用交互范式（显示 code、复制、打开官方页、等待、取消、过期） |
| `openaiCompat` 行 | `src/components/keys/key-catalog.ts` 第 160 行附近；`KeysPage` 的 AI 区 | **保留为「其他客户端」**，不改成账号入口，避免覆盖用户已有的任意 OpenAI 兼容端点 |
| 本地 server 账号 device flow | `src/lib/session.ts` `/api/auth/device/*` | **无关**：那是本地 server 的登录，不是 apikey 账号；不要混用 |
| 实例表 | `server/instance-fleets.ts`、`server/config.ts` `instanceConfigSchema` | **新增一个实例** `mengbotAccount`，不影响现有 fleet |

关键约束：`openaiCompat` 是用户可指向任意 OpenAI 兼容服务的自由槽位。若把账号令牌写进它，会同时破坏「其他客户端」入口和用户已有的自建端点，因此必须独立实例。

---

## 4. 目标架构

```
┌──────────────────────────── Renderer（React） ────────────────────────────┐
│ MengBotAccountCard（设置 → AI 模型顶部）                                   │
│   signed-out / waiting / connected / reauth-required / error              │
│   只读：user_code、verification_uri、email、dreamcoin、状态                │
│   动作：connect / cancel / signOut / refresh / reauth                     │
└───────────────────────────────────┬───────────────────────────────────────┘
                                    │ IPC（无令牌）
┌───────────────────────────────────▼───────────────────────────────────────┐
│ Main（electron/mengbot-account.mjs）                                       │
│   startDeviceGrant / runDeviceFlow（net.fetch，系统代理）                  │
│   token → credentials.bin（safeStorage）                                  │
│   元数据 → PUT /api/config?secretStorage=external                          │
│   状态事件 → mengbotAccount:state                                         │
└───────────────────────────────────┬───────────────────────────────────────┘
                                    │ MB_ACCOUNT_TOKEN（子进程 env）
┌───────────────────────────────────▼───────────────────────────────────────┐
│ Local server（server/*）                                                   │
│   instance mengbotAccount（openai-compat，url=网关）                       │
│   gateway-account：/entitlements + /balance → 设置页余额                   │
└───────────────────────────────────┬───────────────────────────────────────┘
                                    │ Authorization: Bearer mb_acct_…
                                    ▼
                     https://apikey.mengbot.com.cn/v1
```

信任边界：
- 令牌只在 **main** 与 **server 子进程 env** 中出现；renderer、config.json、日志、埋点都不出现。
- `user_code` 可以给用户看/复制；`device_code` 只在 main 内存里，不落盘、不进日志。
- 授权页必须是网关同源 HTTPS；mock 允许 loopback HTTP 仅用于本地验证。

---

## 5. 状态机

| 状态 | 进入条件 | 页面 | 允许动作 |
|---|---|---|---|
| `signed-out` | 无令牌、无账号元数据；或用户退出 | 「登录 MengBot 账号」+「登录后免密钥，扣梦币」 | `connect` |
| `waiting` | `start` 成功，等待浏览器批准 | 大号 user_code、复制、打开授权页、剩余时间、取消 | `cancel`、`open` |
| `connected` | 令牌已存、`/v1/models` 与 `/entitlements` 至少一次成功 | 「已连接 · 梦币 1,200」、邮箱、套餐、刷新、退出 | `refresh`、`signOut` |
| `reauth-required` | 令牌被 401/403；或设备被吊销；或本地令牌缺失但元数据还在 | 黄色提示「登录已过期 / 设备被吊销，请重新批准」+ 重新登录 | `reauth`、`signOut` |
| `error` | 网络/网关 5xx/429 等可重试错误 | 一句话原因 + 重试 | `connect` / `refresh` |

事件：
- `connect()`：`signed-out|reauth-required|error` → `waiting`。
- `approved(token)`：`waiting` → `connected`（存令牌 + 配置元数据成功后才算）。
- `cancel()`：`waiting` → 上一个稳定态（通常是 `signed-out` 或 `reauth-required`）。
- `expired|denied|consumed`：`waiting` → `error` 或 `reauth-required`（保留明确原因）。
- `auth-failed(401|403)`：`connected` → `reauth-required`，清令牌，保留邮箱/用户 id。
- `signOut()`：任意 → `signed-out`，清令牌 + 禁用实例。

幂等：重复 `connect` 不新建第二个 flow；已有 `waiting` 时直接返回当前 code。`cancel` 后再 `connect` 才新建。

---

## 6. 流程细节

### 6.1 登录（connect）

1. 用户点「登录 MengBot 账号」。
2. main 调 `POST {apiBase}/api/mb/device/start`，body `{name: "MengBot desktop · <hostname>"}`（P0 支持并存入 `devices.name`；不传则服务端用「MengBot 客户端」），`net.fetch`，超时 10s。
3. 校验响应（P0 实返）：
   - `device_code`：`mb_dev_` + base64url，8–512 位，无空白。
   - `user_code`：`ABCD-1234` 形式，`A-Za-z0-9-`。
   - `verification_uri`：`https://apikey.mengbot.com.cn/device`（裸页）。
   - `verification_uri_complete`：`…/device?code=ABCD-1234`（预填页，优先打开这个）。
   - `expires_in`：P0 默认 600 秒，允许 1–1800；`interval`：P0 默认 5 秒，>0–60。
   - 两个 URI 都必须与 `apiBase` 同 host 的 HTTPS，无用户名/密码/`#`；生产不允许 loopback。
4. 状态置 `waiting`，`shell.openExternal(verification_uri_complete ?? verification_uri)`（失败也给可点链接，不阻断）；页面同时显示 `user_code`，供用户手输。
5. 轮询 `POST /api/mb/device/token` body `{device_code}`：
   - **202**（P0 实返）body `{pending:true,status:"pending",interval,error:"authorization_pending"}` + `Retry-After` → 继续；若 `interval` 变了，按新值等待。
   - 200 → body `{ok:true,token,token_type:"bearer",expires_in:null,user,device}`；校验 `token` 以 `mb_acct_` 开头，进入 6.2。
   - 409 / `code=token_consumed|code_consumed|code_used` → 本次授权已被兑换，终止，提示重新登录。
   - 410 / `code=code_expired` → 过期，终止。
   - 403 / `code=denied` → 用户拒绝，终止。
   - 401 / `code=device_revoked` → 设备被吊销，终止。
   - 429 / `slow_down` → `wait += 5s` 或按 `Retry-After`，继续。
   - 5xx / 网络错误 → 指数退避，最多连续 3 次；超过则报错。
6. 轮询间隔按服务端 `interval`；每次等待不超过剩余有效期；用 `AbortController` 支持取消/退出。
7. 授权成功：
   - 先写 `credentials.bin`（`mengbotAccountToken`）。
   - 再 `PUT /api/config?secretStorage=external`：
     ```
     {
       mengbotAccount: { connected: true, userId, email, baseUrl, connectedAt, defaultModel },
       instances: { mengbotAccount: { driver: "openai-compat", displayName: "MengBot 账号", access: "api",
         icon: { kind: "preset", preset: "mengbot" }, enabled: true,
         config: { url: "https://apikey.mengbot.com.cn/v1", apiKeyEnv: "MB_ACCOUNT_TOKEN", exclusiveKeyEnv: true } } }
     }
     ```
     注意：**不把 token 放进这个 patch**；token 只通过 OS store → 启动 env 进入 server。若必须让运行中的 server 立刻拿到 token，则用现有的「patch 带 token + `secretStorage=external` + 服务端 tombstone」模式，且 patch 完成后 token 立即从 config 清空。
   - 配置成功后拉一次 `/v1/models` + `/v1/entitlements`，状态 `connected`，写入余额。
   - 任一步失败：回滚已写令牌（清除），状态 `error`，提示「已授权但保存失败，请重试」。
8. 用户取消/关闭窗口/退出应用：abort 轮询，状态回退；未兑换的 device_code 留在内存，进程结束即丢。

### 6.2 令牌存储

- 文件：现有 `app.getPath("userData")/credentials.bin`，`safeStorage.encryptStringAsync`，原子写（临时文件 + rename，0600）。
- 键名：`mengbotAccountToken`。
- P0 的 token 响应是 `expires_in:null`：目前**没有 TTL、没有 refresh**，失效主要靠用户/管理员吊销设备。客户端按「长期凭据」处理，任何 401 都走重新授权；P0 若以后加 TTL，沿用同一状态机即可。
- 读取：启动时 `loadSecureCredentials()` 已读入 `secureCredentials`；`workspaceCredentialEnv` 增加映射到 `MB_ACCOUNT_TOKEN`，子进程启动即拿到。
- 不使用 `config.json` 存令牌；`mengbotAccount` 配置块只放非敏感字段。
- Linux：现有 workspace 凭据只检查 `isAsyncEncryptionAvailable()`；账号令牌必须再检查 `safeStorage.getSelectedStorageBackend() !== "basic_text"`（与 `cloudEncryption` 同口径），否则拒绝保存并提示安装 keyring，不能退化成明文。
- 日志：任何错误、埋点、诊断一律 `maskToken` / `redactToken`；`device_code` 也不打印。

### 6.3 余额

- 复用 `GET /api/aggregate/usage`（`server/routes/gateway-account.ts`）。
- 服务端 `gateway-account.ts` 数据源优先级：
  1. `cfg.mengbotAccount.connected === true` 且有 `MB_ACCOUNT_TOKEN` → 用账号令牌；
  2. 否则沿用 `cfg.openaiCompat.key/url`。
- 返回里加 `source: "account" | "manual"`，设置页据此显示「MengBot 账号」或「聚合密钥」。
- 余额查询失败：`dreamcoin=null`，页面显示「—」；不要显示 0。
- 缓存 60s；窗口 focus / 手动刷新时重查；401/403 触发 `reauth-required`。
- 模型调用返回 402（余额 0）：页面提示「梦币不足」+ 现有 `pay.mengbot.com.cn/subscribe` 充值链接；不自动重试。

### 6.4 过期与吊销

| 信号 | 判定 | 客户端动作 | 文案 |
|---|---|---|---|
| `/v1/models` 或 `/v1/entitlements` 401，body `code=device_revoked` | 设备被吊销 | 清令牌，`reauth-required`，自动发起一次新 flow | 「设备已被吊销，请重新登录」 |
| 401，body 无 code 或 `invalid_token` | 令牌过期/失效 | 同上 | 「登录已过期，请重新批准」 |
| 403 | 权限/设备被拒 | 同上 | 「这次登录已失效，请重新登录」 |
| 模型调用 401（server 侧） | 同过期 | server 广播 `gateway-auth` 事件；main 转 `reauth-required` | 同上 |
| 网络失败 | 不是吊销 | 保持 `connected`，余额显示上次值/「—」 | 「余额暂时查不到」 |

「自动重授权」的准确含义：**自动检测 + 自动发起新的 device flow + 自动打开浏览器**，但必须由用户在浏览器点批准，不能静默续期。限制：
- 每个应用会话最多自动发起 2 次；间隔 ≥ 5 分钟；用户手动取消后不再自动。
- 自动发起时页面必须同时显示黄色 banner 和新的 user_code，不能只弹一个浏览器。
- 设备被吊销与过期共用同一状态，但文案区分（拿到 body code 时）。

### 6.5 退出登录

1. 清 `credentials.bin` 的 `mengbotAccountToken`。
2. `PUT /api/config`：`mengbotAccount.connected=false`，`instances.mengbotAccount.enabled=false`（保留实例，避免历史 bot 的 modelSelection 指向不存在的实例）。
3. 页面回 `signed-out`，模型选择里该实例显示「未连接」。
4. 服务端设备列表里的记录**不一定被删**：规格只给了 `DELETE /api/mb/devices/:id`（需要登录用户会话），device token 未必有权限。客户端退出只清本地；要彻底吊销，需用户在 `apikey.mengbot.com.cn/account#devices` 删除，或 P0 增加 `POST /api/mb/device/revoke`。这一点必须在上线文案里说清（见风险 R2）。

### 6.6 多设备 / 多账号

- 一个安装只保留一个账号；再次登录覆盖旧令牌。
- 每次 connect 生成一个新设备记录；`start` 请求若 P0 支持 `device_name`，传 `MengBot desktop · <hostname>`；不支持则用服务端默认，不阻塞。
- 同一账号多台电脑各自一条设备；互不影响。

---

## 7. 接口契约映射

| 端点 | 请求 | 成功（P0 实返） | 客户端处理 |
|---|---|---|---|
| `POST /api/mb/device/start` | `{name?}` | `{device_code,user_code,verification_uri,verification_uri_complete,expires_in,interval}` | 严格校验；失败 `invalid_response`，不打开任何链接 |
| `POST /api/mb/device/token` | `{device_code}` | 200 `{ok,token,token_type:"bearer",expires_in:null,user:{id,email,role},device:{id,name}}`；202 `{pending:true,status:"pending",interval,error:"authorization_pending"}`；409 `code=token_consumed`；410 `code=code_expired`；403 `code=denied`；404 `code=code_missing`；5xx | 见 6.1；终态立即停止轮询 |
| `GET /v1/models` | `Authorization: Bearer mb_acct_…` | OpenAI `{data:[{id}]}` | 只取 id；空列表 → 用默认 `mengbot-deepseek-flash` 并提示 |
| `GET /v1/entitlements` | 同上 | `{plan:null,active_until:null,caps,unavailable,balance:{dreamcoin,cny},billing_basis}`；P0 暂未开订阅，`plan` 为 null；余额 0 时 caps 全 false | 余额卡；`plan=null` 显示「按量」；`dreamcoin` 缺失显示「—」 |
| `GET /v1/balance` | 同上 | `{dreamcoin,cny_per_coin,equivalent_cny,micro}` | `/entitlements` 缺 balance 时的兜底 |
| `GET /v1/usage?by=capability&period=month` | 同上 | `{items:[{capability,requests,cost_cny:null}],total_cost_cny}` | 可选，按能力请求数；金额只看总额 |
| `GET /api/aggregate/usage` | 本地 server | 现有 `AggregateUsageView` | 加 `source`，页面显示账号/手动 |

错误码映射（客户端内部）：

| 内部 code | P0 触发 | 用户文案（中文，实际走 i18n） |
|---|---|---|
| `network` | fetch 失败/超时 | 连不上账号服务，请检查网络后重试 |
| `invalid_response` | 字段缺失/格式错/授权页不是网关同源 | 账号服务返回异常，请稍后重试 |
| `denied` | 403 `code=denied`（或 `access_denied`） | 浏览器里拒绝了这次登录 |
| `expired` | 410 `code=code_expired`（或 `expired_token`） | 设备授权已过期，请重新登录 |
| `consumed` | 409 `code=token_consumed/code_consumed/code_used` | 这次授权已用过，请重新登录 |
| `revoked` | 401 `code=device_revoked`；`/v1` 401 `invalid_key` | 设备已被吊销，请重新登录 |
| `invalid_request` | 404 `code=code_missing`；409 `code=code_unbound` | 这次授权无效，请重新登录 |
| `rate_limited` | 429 `code=slow_down` | 请求太频繁，稍后自动重试 |
| `server_error` | 5xx | 账号服务暂时不可用 |
| `cancelled` | 用户取消/abort | 已取消登录 |

契约边界：`device_code` 是 bearer-ish secret，虽然不能直接当 token 用，也不打印；`user_code` 可展示。

---

## 8. 与现有模型选型的衔接

### 8.1 新实例

连接成功后写入：

```json
{
  "instances": {
    "mengbotAccount": {
      "driver": "openai-compat",
      "displayName": "MengBot 账号",
      "access": "api",
      "icon": { "kind": "preset", "preset": "mengbot" },
      "enabled": true,
      "config": {
        "url": "https://apikey.mengbot.com.cn/v1",
        "apiKeyEnv": "MB_ACCOUNT_TOKEN",
        "exclusiveKeyEnv": true
      }
    }
  }
}
```

- 不加进 `DEFAULT_FLEET` 的常驻列表也行：首次连接时创建；`src/lib/built-in-instances.ts` 加映射，保证重启后识别。
- `exclusiveKeyEnv: true` 是新增的小开关：`server/config.ts` 的 `fallbackEnv()` 对显式 `apiKeyEnv` 只返回该 env，不再回退 `OPENAI_COMPAT_API_KEY`。否则账号实例在令牌缺失时可能借用用户手动填的网关 key，破坏「账号/手动」两条线的隔离。
- 图标：`shared/provider-icon.ts` 增加 `mengbot` preset；`ProviderIcons.tsx` 增加 `MengBotMark`（可复用现有品牌 mark）。

### 8.2 默认模型选择

连接成功后：
- 若 `defaultModelSelection` 为空 → 设为 `{ instanceId: "mengbotAccount", model: <第一个 chat 模型，缺省 mengbot-deepseek-flash> }`。
- 若当前默认指向 `openaiCompat` 且其 URL 是 `apikey.mengbot.com.cn` → 可提示「是否切换到账号直连」，不强制。
- 其它情况（用户已选 Claude/Codex/其它厂商）→ **不改**；卡片给「去模型选择切换」按钮。
- 已有 bot 的 `modelSelection` 一律不改。

### 8.3 手动密钥仍可用

- `openaiCompat` 行在「AI 模型」区保留，归到新分组「其他客户端」：
  - 文案：`Cherry Studio / Chatbox / 脚本`；占位符 `sk-gl-…`；说明「手动密钥按量扣梦币，和账号直连二选一」。
- `key-catalog.ts` 增加 `group: "otherClients"`；`KEY_GROUPS` 增加一项；`KeysPage` 的 AI 区在该分组前显示小标题。
- 不改 `openaiCompat` 的保存/测试逻辑；现有 `sk-gl-` 用户零迁移。

### 8.4 模型选择页

- `ModelPickerFull.tsx` 的 API keys 分组显示「MengBot 账号」；`apiKeysLabel` 不受影响。
- 未连接时该实例 `enabled=false`，模型选择里显示「未连接」，点击跳到设置卡，不弹「填 key」。
- 已连接时显示「梦币」小徽标；选择后普通对话即可用，不需要再配 key。
- 自动分配（`shared/auto-assign.ts`）：把 `mengbotAccount` 排除在自动分配候选之外，避免新员工在未连接/余额为 0 时被分到它；连接且余额 > 0 时可由用户手动选。

---

## 9. 改动清单（真实接线时）

> 行号是当前工作树的大致位置，实际以改动时为准。所有改动都在 `F:\MengBotJob\mengbot\mengbot`，不碰 apikey 仓。

### 9.1 主进程

| 文件 | 改动 | 说明 |
|---|---|---|
| `electron/mengbot-account.mjs`（新） | 新增 `createMengbotAccount({ fetchImpl, store, config, openExternal, now })`：`connect/cancel/signOut/state/refresh`，内部用 `runDeviceFlow` | 核心；状态机 + IPC 事件 |
| `shared/account-device.mjs`（新，从 mock 的 `lib/contract.mjs` + `lib/flow.mjs` 提升） | 契约校验、错误分类、轮询循环；main 与测试共用 | 建议直接把 mock 里的纯函数搬过去，补 TS 类型 |
| `electron/main.mjs` | ① 创建 coordinator；② 注册 `mengbotAccount:state/connect/cancel/sign-out/refresh` IPC；③ 启动时把 `secureCredentials.mengbotAccountToken` 传入子进程 env；④ 退出/窗口关闭时 abort | 参考现有 `saveWorkspaceCredential`（约 3021 行）与 `startServerOn`（约 1179 行） |
| `electron/workspace-credentials.mjs` | `workspaceCredentialEnv` 增加 `mengbotAccountToken → MB_ACCOUNT_TOKEN`；`WORKSPACE_CREDENTIALS` **不要**加迁移项（token 从不写 config） | 启动时注入 |
| `electron/preload.cjs` | 暴露 `mengbotAccount` bridge（`state/connect/cancel/signOut/refresh/onState`） | 约 402 行 `setCredential` 附近 |
| `electron/credential-patch.mjs` | 若采用「patch 带 token」的即时生效方案，增加 `mengbotAccountToken` → `{ mengbotAccount: { token } }`；否则不加 | 二选一，见 6.1 第 7 步 |

### 9.2 服务端

| 文件 | 改动 | 说明 |
|---|---|---|
| `server/config.ts` | ① `appConfigSchema` 增加 `mengbotAccount`（`connected,userId,email,baseUrl,defaultModel,connectedAt,token?`）；② `loadConfig` 把 `process.env.MB_ACCOUNT_TOKEN` 合入；③ `syncCredentialEnv` 增加 token 映射；④ `saveConfig` 的合并列表加 `mengbotAccount`；⑤ `fallbackEnv` 支持 `exclusiveKeyEnv` | 约 411/580、866、920、1042、795 行 |
| `server/routes/config.ts` | `externalSecretStorage` 分支增加 `persisted.mengbotAccount.token = ""`；`configStatus`/`configForAccess` 只返回 `connected,email,userId,baseUrl`，绝不回 token | 约 522 行 |
| `server/instance-fleets.ts` | 可选：把 `mengbotAccount` 加进 `PRODUCT_FLEET_ADDITIONS`（`enabled:false` 或仅在连接时创建）；若选择首次连接时创建则不改 | 见 8.1 |
| `server/gateway-account.ts` | `usage()` 先看 `cfg.mengbotAccount.connected` + `MB_ACCOUNT_TOKEN`，否则回退 `openaiCompat`；返回 `source` | 约 152 行 |
| `server/routes/gateway-account.ts` | 无需改路径；如需单独账号摘要可加 `GET /api/account/summary`，但优先复用 | — |
| `src/lib/built-in-instances.ts` | 加 `mengbotAccount: "openai-compat"` | 重启后识别 |
| `shared/provider-icon.ts` + `src/components/ProviderIcons.tsx` | 增加 `mengbot` preset / `MengBotMark` | 图标 |
| `src/state/config-status.ts` | 加 `mengbotAccount?: { connected:boolean; email?:string; userId?:string; baseUrl?:string; plan?:string; dreamcoin?:number; cny?:number; error?:string }` | 页面读状态 |

### 9.3 渲染进程

| 文件 | 改动 | 说明 |
|---|---|---|
| `src/components/keys/MengBotAccountCard.tsx`（新） | 账号卡：signed-out / waiting / connected / reauth / error；**不接触令牌** | 放在 AI 区顶部，`VendorBundleSettings` 之前 |
| `src/components/keys/KeysPage.tsx` | `AiProviderAccounts` 的 `body` 最前面加 `<MengBotAccountCard />`；把 `openaiCompat` 行归到「其他客户端」分组 | 约 237–243 行 |
| `src/components/keys/key-catalog.ts` | `KeyGroupId` 加 `otherClients`；`KEY_GROUPS` 加「其他客户端」；`openaiCompat` 条目加 `group` 与说明 | 约 56/160 行 |
| `src/components/ModelPickerFull.tsx` / `ModelPicker.tsx` | API keys 分组里 `mengbotAccount` 显示「MengBot 账号」+「梦币」；未连接时点击跳设置 | 不弹 key 输入 |
| `src/components/keys/AggregateQuotaCard.tsx` | 支持 `source`，标题按来源显示「MengBot 账号」/「聚合密钥」；余额 `null` 显示「—」 | 复用现有卡 |
| `src/locales/zh.json` + `en.json`（再由 `pnpm i18n:check` 生成其余语言） | 新增账号卡/分组/错误文案 | 约 20 个 key；不要硬编码中文 |
| `src/types/ogb.d.ts` | `Window["ogb"].mengbotAccount` 类型 | 与 preload 对齐 |

### 9.4 测试与文档

| 文件 | 改动 |
|---|---|
| `src/components/keys/MengBotAccountCard.test.tsx`（新） | 五个状态渲染；点击 connect 只调 bridge；不出现 token；等待态有 code/链接/取消 |
| `server/gateway-account.test.ts` | 账号令牌优先、手动 key 回退、401 → reauth、余额缺失 → null |
| `server/config.test.ts` | `mengbotAccount` 元数据持久化；token tombstone；`MB_ACCOUNT_TOKEN` env 合入；`exclusiveKeyEnv` |
| `electron/mengbot-account.node-test.mjs`（新） | 用 mock server 测 coordinator：成功、取消、409、401、配置失败回滚 |
| `src/components/keys/KeysPage.dom.test.ts` | 账号卡在 AI 区顶部；「其他客户端」分组存在 |
| `docs/P1-account-direct-design.md`（新） | 本文件（可放 `docs/`；本 mock 目录保留副本） |

---

## 10. Mock 验证

### 10.1 已实现

目录：`experiments/account-direct/`

```
lib/contract.mjs      严格解析 start/token 响应、错误分类、mask/redact
lib/flow.mjs          startDeviceGrant / pollDeviceGrant / runDeviceFlow / fetchAccountSnapshot
lib/mock-server.mjs   本地假 device 端点 + /v1/models + /v1/entitlements + 批准/拒绝/吊销控制
demo.mjs              端到端演示
test/flow.test.mjs    11 条单测
```

### 10.2 跑法与实测

```powershell
cd F:\MengBotJob\mengbot\mengbot
node --test --test-isolation=none experiments/account-direct/test/flow.test.mjs
node experiments/account-direct/demo.mjs
```

单测结果：**11/11 通过**（happy、P0 设备名/interval、pending、denied、expired、5xx 退避、429 slow_down、吊销、取消、畸形响应/钓鱼链接、令牌脱敏）。

演示结果：**PASS**，输出见 `README.md`。

### 10.3 覆盖矩阵

| 场景 | 覆盖 | 断言 |
|---|---|---|
| start → pending → approve → token | ✅ | token 前缀、user.email、模型 4 个、dreamcoin 1200 |
| P0 设备名 / pending interval | ✅ | `start {name}` 落到 mock 设备；202 的 `interval` 被读回 |
| 一次性令牌 | ✅ | 第二次 409 / `token_consumed` |
| 用户拒绝 | ✅ | `denied` |
| 过期 | ✅ | `expired` |
| 连续 5xx | ✅ | 2 次失败后恢复，请求日志有 2 个 500 |
| 429 slow_down | ✅ | 下一次等待 ≥ 2000ms |
| 设备吊销 | ✅ | snapshot → `{status:"reauth-required",reason:"device_revoked"}` |
| 取消 | ✅ | `cancelled`，不再轮询 |
| 畸形 start / 钓鱼 verification_uri | ✅ | `invalid_response`，不打开链接 |
| 令牌脱敏 | ✅ | `mb_acct_…wxyz`，错误文本不含完整 token |

### 10.4 没覆盖的（必须真机验证）

- Electron `safeStorage` 真实加解密、Linux keyring 后端、`basic_text` 拒绝。
- `net.fetch` 的系统代理/证书行为。
- 真实网关的 202、409、410、401 body、`Retry-After`、速率限制。
- 服务端 `MB_ACCOUNT_TOKEN` 注入与 `mengbotAccount` 实例的模型调用。
- 窗口 focus 自动刷新、应用退出取消、重启后恢复。
- 余额 402 的对话拦截。

---

## 11. 验收步骤（P0 上线后）

### 11.1 开发环境

1. `pnpm typecheck`、`pnpm lint`、`pnpm i18n:check` 全绿。
2. 定向测试：
   ```powershell
   pnpm exec vitest run src/components/keys/MengBotAccountCard.test.tsx src/components/keys/KeysPage.dom.test.ts server/gateway-account.test.ts
   node --test electron/mengbot-account.node-test.mjs
   ```
3. mock 全绿（见 10.2）。

### 11.2 打包/真机

1. 全新安装（无任何 key）→ 设置 → AI 模型 → 看到「MengBot 账号 / 未连接」。
2. 点登录 → 浏览器打开 `apikey.mengbot.com.cn/device` → 登录并批准 → 客户端显示「已连接 · 梦币 X」。
3. 模型选择出现「MengBot 账号」，选一个模型发消息 → 正常回复；用量/余额变化。
4. 重启客户端 → 仍是已连接，无需重新批准；`config.json` 无 `mb_acct_`；`credentials.bin` 非明文。
5. 在 `apikey.mengbot.com.cn/account#devices` 吊销该设备 → 客户端 60s 内（或 focus 时）显示「设备已被吊销，请重新登录」→ 点重新登录 → 批准 → 恢复。
6. 手动密钥：Cherry Studio 填 `sk-gl-…` + `https://apikey.mengbot.com.cn/v1` 仍可用；客户端「其他客户端」行仍可保存/测试。
7. 余额 0：对话返回 402 → 页面提示「梦币不足」+ 充值链接，不自动重试。
8. 退出登录：本地令牌清除，实例禁用，模型选择显示未连接；服务端设备记录若未删，文案说明去账号页删除。

### 11.3 安全检查

- `grep -R "mb_acct_"` 在 `config.json`、日志、诊断包、埋点 payload 中无命中（测试 fixture 除外）。
- IPC 返回值 / React props / 错误对象中无 token。
- `verification_uri` 只接受网关同源 HTTPS；生产拒绝 loopback。
- Linux `basic_text` 时拒绝保存并提示。

---

## 12. 风险清单

| 编号 | 风险 | 概率/影响 | 缓解 | 责任 |
|---|---|---|---|---|
| R1 | P0 device 接口未上线，真实状态码/错误体与规格不一致 | 高/高 | mock 按规格；上线前用 `curl` 对 `/device/start`、`/token` 做契约测试；错误码映射集中在一个函数 | APIKey 负责人 + 客户端 |
| R2 | 客户端退出登录无法吊销服务端设备（规格只给用户会话的 `DELETE /api/mb/devices/:id`） | 中/高 | P0 增加 `POST /api/mb/device/revoke`（device token 自吊销）；或退出文案明确「只清本机，去账号页删除设备」 | APIKey 负责人 |
| R3 | P0 目前 `mb_acct_` **无 TTL、无 refresh**，令牌一旦泄露长期有效；用户只能去账号页吊销 | 中/高 | P0 评估加 TTL + refresh 或至少「最后一次使用时间」；客户端提供退出登录；文档明确吊销入口；P1 自动重授权状态机已就绪 | APIKey 负责人 |
| R4 | Linux `safeStorage` 退化为 `basic_text`，令牌等同明文 | 中/高 | 复用 `cloudEncryption` 的 backend 检查；`basic_text` 拒绝保存，提示安装 keyring | 客户端 |
| R5 | 令牌通过 env 传给子进程，同用户进程可读 | 中/中 | 只传给 server 子进程，不落 shell 历史；P2 可改 IPC/文件描述符；日志脱敏 | 客户端 + 后端 |
| R6 | 账号余额接口形状与现有 `/entitlements` 不一致，页面显示错数 | 中/中 | `gateway-account.ts` 做适配层；缺失字段一律 null；加契约测试 | 后端 |
| R7 | 新实例被自动分配选中，但未连接/余额 0 | 中/中 | `shared/auto-assign.ts` 排除 `mengbotAccount`；未连接 `enabled=false` | 后端 |
| R8 | `exclusiveKeyEnv` 改动影响现有自定义 openai-compat 实例 | 低/中 | 仅当 flag 为 true 时生效；默认行为不变；加回归测试 | 后端 |
| R9 | 首次连接覆盖用户默认模型 | 中/中 | 只在默认模型为空或指向网关时切换；其它情况只提示 | 客户端 |
| R10 | i18n 20 个语言文件漏 key，`i18n:check` 失败 | 中/低 | 先加 zh/en，跑生成脚本；CI 拦住 | 客户端 |
| R11 | 用户没有 apikey 账号，打开 `/device` 后卡住 | 中/低 | 授权页说明「没有账号先注册」；客户端提供「去注册」链接 | 客户端 + APIKey |
| R12 | 设备记录堆积（每次重连一条） | 中/低 | 已确认 `start` 接受 `name`，客户端传 `MengBot desktop · <hostname>`；账号页可删；同 hostname 复用/替换需 P0 支持 | APIKey 负责人 |
| R13 | 时钟偏移导致提前/延后过期 | 低/低 | 用 `expires_in` + 单调时钟计算剩余；不依赖服务端绝对时间 | 客户端 |
| R14 | 代理/证书：Node fetch 不走系统代理 | 中/中 | 主进程用 Electron `net.fetch`（系统代理/证书库）；mock 用 Node fetch | 客户端 |
| R15 | 应用退出时 pending flow 残留 | 低/低 | AbortController + `will-quit` 取消；服务端按 expires_in 清理 | 客户端 |

---

## 13. 待 P0 确认（已按现网实现核对，剩下这些）

已确认（2026-11-24 只读核对 `server/devices.mjs` / `server/index.mjs`）：
- pending 是 **202**，body 带 `pending:true, status:"pending", interval, error:"authorization_pending"`，并带 `Retry-After`。
- 错误体是 `{error: 人话文案, code: 机器码}`；已确认 `code_missing`、`code_expired`、`denied`、`token_consumed`、`code_unbound`。
- `start` 接受 `{name}`，并写入 `devices.name`；默认「MengBot 客户端」。
- token 响应 `expires_in:null`，目前**没有 TTL / refresh**。
- `/v1/entitlements` 返回 `plan:null`、`balance:{dreamcoin,cny}`、`caps`；余额 0 时 caps 全 false。
- `/v1/balance` 返回顶层 `dreamcoin`，可作兜底。
- `/v1/models` 存在，OpenAI 列表形状。

仍待确认：
1. **自吊销**：是否提供 `POST /api/mb/device/revoke`（用 device token 吊销自己）？现在只有 `DELETE /api/mb/devices/:id`（需要用户会话），客户端退出登录只能清本机。
2. **默认对话模型 id**：`/v1/models` 第一项是否稳定为可对话模型？客户端兜底用 `mengbot-deepseek-flash`，需要 P0 确认这个 id 一定在列表里。
3. **429**：`/api/mb/device/token` 限流时是否返回 429 + `Retry-After`？当前只看到 202 的 `Retry-After`。
4. **设备上限**：同一用户最多多少条设备？超出是拒绝新设备还是淘汰旧设备？影响「每次重连一条记录」的文案。
5. **token 前缀/长度**：`mb_acct_` + 43 位 base64url 目前成立；若以后改格式，客户端校验要同步。
6. **吊销后的 `/v1` 响应**：`keyauth.resolve()` 返回 null 时是 401 `invalid_key` 还是别的 code？客户端按 401/403 一律当重新授权，但文案想区分「过期」和「被吊销」。

---

## 14. 实施顺序

- **P1.0（本轮已完成）**：契约 + 流程 + mock + 单测 + 设计/改动清单。
- **P1.1（P0 接口可用后）**：主进程 coordinator + 凭据库 + env 注入；服务端 `mengbotAccount` 配置/实例/余额适配；先用真实 `curl` 跑通 start/token。
- **P1.2**：设置页账号卡 + 模型选择 + 「其他客户端」分组 + i18n。
- **P1.3**：过期/吊销自动重授权 + 窗口 focus 刷新 + 退出登录；真机验收 11.2。
- **P1.4**：打包冒烟 + 安全扫描（11.3）+ 发布走 publish-kit 审批闸门。

---

## 15. 代码索引（当前工作树）

- 现有凭据：`electron/main.mjs` 389–422（load/save）、3021–3059（credential:set）、1179–1206（子进程 env）。
- 凭据映射：`electron/workspace-credentials.mjs` 1–18、44–51。
- 配置：`server/config.ts` 411–413、560–606、835–905、920–959、1024–1053。
- 外部密钥 tombstone：`server/routes/config.ts` 517–548。
- 余额：`server/gateway-account.ts` 131–180；`server/routes/gateway-account.ts` 1–16；`src/components/keys/AggregateQuotaCard.tsx` 27–116。
- 设置页 AI 区：`src/components/keys/KeysPage.tsx` 220–255；`src/components/keys/key-catalog.ts` 119–170。
- 实例：`server/instance-fleets.ts` 27–51；`src/lib/built-in-instances.ts` 1–8。
- 设备码 UI 参考：`src/components/DeviceSignIn.tsx` 89–254。
- 桥类型：`src/types/ogb.d.ts` 434–437；`electron/preload.cjs` 402–404。
- Mock：`experiments/account-direct/`。
