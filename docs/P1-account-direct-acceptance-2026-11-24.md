# P1 客户端「登录即连」真接线 · 验收单（0.1.26）

日期：2026-11-24
范围：P1.1–P1.3 落地 + P1.4 构建与产物安检。**不含**模型商店 UI 重构、管理端上架/调价。
设计依据：`experiments/account-direct/design.md`（§4–§9、§14）。

## 0. 完成定义

客户端 0.1.26 登录 MengBot 账号后，无需配置密钥即可通过独立实例 `mengbotAccount` 调
`https://apikey.mengbot.com.cn/api/v1`，设置页显示「已连接 · 梦币 N」；令牌只进 OS 凭据库；
退出登录清除本地令牌并尽力吊销；过期/吊销有明确重新登录入口；typecheck、相关测试、
本地 demo 端到端全绿；portable + zip 已产出且产物内无令牌明文。

## 1. 冻结契约（只读，改动须先改本节）

Base：生产 `https://apikey.mengbot.com.cn`；本地演示 `http://127.0.0.1:<port>`（仅 loopback）。
所有请求 `accept: application/json`，POST 带 `content-type: application/json`。

| 调用 | 方法与路径 | 关键入参 | 成功 | 失败 |
|---|---|---|---|---|
| 发起 | `POST /api/mb/device/start` | `{name}` | 200 `{device_code,user_code,verification_uri,verification_uri_complete,expires_in,interval}` | 4xx/5xx `{error,code}` |
| 轮询 | `POST /api/mb/device/token` | `{device_code}` | 202 `{pending:true,interval}` 或 200 `{token,token_type:"bearer",expires_in:null,user:{id,email,role},device:{id}}` | 409 `token_consumed`、410 `code_expired`、403 `denied`、429 `slow_down` |
| 吊销 | `POST /api/mb/device/revoke` | `Authorization: Bearer mb_acct_…` | 200 `{ok:true,deviceId}` | 401 `invalid_token` / `device_revoked` |
| 模型 | `GET /v1/models` | Bearer | 200 OpenAI 列表 | 401 |
| 权益 | `GET /v1/entitlements` | Bearer | 200 `{plan,balance:{dreamcoin,cny},caps}` | 401 `{error,code}` |
| 余额 | `GET /v1/balance` | Bearer | 200 含 `dreamcoin` / `cny` | 401 |
| 对话 | `POST /v1/chat/completions` | Bearer，OpenAI body | 200 OpenAI completion，并真实扣梦币 | 401/402 |

约束：
- `device_code` 只在主进程内存，不落盘、不进日志、不进渲染进程。
- `user_code` / `verification_uri_complete` 可展示；授权页用系统浏览器打开 complete 链接。
- 生产 API base 写死为 HTTPS 同源；本地演示只允许 loopback，且必须显式配置才启用。
- 401/403 一律 `reauth-required`；不做静默续期、不自动重放扣费请求。

## 2. 安全不变量（逐条判）

1. 令牌只存 `credentials.bin` 的 `mengbotAccountToken`（`safeStorage.encryptStringAsync`）。
2. Linux `safeStorage.getSelectedStorageBackend() === "basic_text"` 时拒绝保存并提示装 keyring，不退化成明文。
3. `config.json` 只允许非敏感元数据：`connected,userId,email,baseUrl,connectedAt,defaultModel`；无 `token`。
4. 渲染进程、IPC 返回值、错误文案、埋点、日志均不得出现完整令牌；只允许 `mb_acct_…abcd` 形态的掩码。
5. `openaiCompat` 实例与 `sk-gl` 手动配置保持原样；账号实例独立为 `mengbotAccount`，不覆盖、不复用其 key 槽。
6. 退出登录：先清本地令牌，再 `POST /api/mb/device/revoke`；吊销失败只提示「本机已退出，服务端设备可能仍在线」，不阻塞退出。
7. 产物内不得出现 `mb_acct_[A-Za-z0-9_-]{20,}` 形态的真实令牌；`config.json`、日志同查。

## 3. 状态机

`signed-out → waiting → connected`；`connected → reauth-required`（401/403/设备吊销）；
任意态 `→ signed-out`（退出）；网络/5xx `→ error`（可重试），不误判为吊销。
`waiting` 可取消且回到进入前状态；重复 `connect` 不新建第二个 flow。

## 4. 验收矩阵

| ID | 验收项 | 判定 | 证据 |
|---|---|---|---|
| A1 | 真端点接线 | 主进程 start/token 打生产 base；无 mock 分支进入生产路径 | 代码 + 单测 + E2E 日志 |
| A2 | 令牌入库 | 仅 `mengbotAccountToken`；`config.json`/渲染进程/日志无明文 | 单测 + 产物扫描 |
| A3 | 免密钥调用 | `mengbotAccount` 实例 enabled，`MB_ACCOUNT_TOKEN` 注入子进程，`/v1/models` 成功 | 单测 + E2E |
| A4 | 余额 | 设置页「已连接 · 梦币 N」；查不到显示「—」不是 0 | 组件测试 + 截图/断言 |
| A5 | 账号卡 | signed-out/waiting/connected/reauth/error 五态；connect/cancel/signOut/refresh/reauth | 组件测试 |
| A6 | 退出登录 | 清本地 + 调 revoke；失败可感知、不阻塞 | 单测 + E2E |
| A7 | 过期/吊销 | 401/403 → `reauth-required` + 明确重新登录入口，无静默续期 | 单测 |
| A8 | 手动密钥回归 | 现有 openaiCompat 配置与调用不受影响 | 回归测试 |
| A9 | 工程质量 | `pnpm typecheck` exit 0；新增/相关测试全绿；i18n check 过 | 命令输出 |
| A10 | 端到端 | demo：start→批准→token→models→chat 扣币→余额下降→revoke→401 | 日志文件 |
| A11 | 出包 | 0.1.26 portable + zip 产出，路径/大小/SHA256 | 产物 |
| A12 | 产物安检 | asar/主进程 bundle 含流程代码；无真实令牌 | 扫描输出 |
| A13 | 环境纪律 | 未重启/未安装老板客户端；未上传更新源；未动他人文件 | 说明 + git status |

## 5. 本地端到端口径

- 仓库：`F:\MengBotJob\mengbot-apikey`，`node server/index.mjs --demo`：内存库、假网关、不联网、不读生产 `.env`。
- 固定循环端口（如 `APY_PORT=18126`），`APY_BIND=127.0.0.1`；结束即杀进程，库随进程消失。
- 演示账号：`mengbot` / `demo-owner`（`/auth/local` 建会话后批准设备）。
- 链路：`start → 登录批准 → token（二次 409）→ /v1/models → /v1/chat/completions → /v1/balance 下降 → revoke → 旧 token 401`。
- 日志落 `F:\MengBotJob\_e2e\account-direct-<timestamp>.log`，含每步状态码与掩码令牌，不含完整令牌/`device_code`。

## 6. 打包与产物检查

- 版本：`package.json` 0.1.26。
- 构建：`pnpm package:prepare` → `pnpm build:cua:win` → `electron-builder --win portable zip --x64 --publish never`。
- 产物：`dist/MengBot-0.1.26-x64.exe`（portable）、`dist/MengBot-0.1.26-x64.zip`。
- 安检：
  - `npx asar list dist/win-unpacked/resources/app.asar` 确认主进程文件在包内；
  - 对 `app.asar` / `dist-server` / 解包目录搜 `mb_acct_[A-Za-z0-9_-]{20,}`，必须 0 命中；
  - 搜 `mengbotAccountToken`、`MB_ACCOUNT_TOKEN`、`device/revoke`，确认流程代码在包内。

## 7. 本轮不验证 / 降级

- 不用老板账号做生产批准（遵守不找老板登录）；生产真机批准留待发布后自查。
- 若 `POST /api/mb/device/revoke` 未上线：退出登录降级为「本地清除 + 失败提示」，A6 标记为部分通过，接口上线后补测。
- 代码签名 / SmartScreen / 干净机安装不在本轮。
- 模型商店页、头像下拉、管理端上架调价不在本轮（下一阶段）。
