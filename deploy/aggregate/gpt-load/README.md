# 聚合网关：gpt-load（替代 LiteLLM）

2026-11-21 按业主要求，数据面从 LiteLLM 整体切到 [tbphp/gpt-load](https://github.com/tbphp/gpt-load) 2.x。

## 形态

```
客户端 → 香港边缘 443（证书）
        └─ 全部路径 → SSH 隧道 14000 → 腾讯 127.0.0.1:3001（gpt-load）
                                        ├─ /            控制台（管理密钥登录）
                                        ├─ /api/*       管理 API
                                        └─ /v1/*        数据面（AccessKey 鉴权）
```

- 容器：`gpt-load-gpt-load-1`，数据卷 `gpt-load-data`（SQLite + auth.key + encryption.key，三者必须一起备份）
- 只监听回环 3001；公网只经边缘 Caddy
- LiteLLM 栈保留在 `/opt/aggregate/litellm`（回滚用），不再接流量

## 管理密钥

```bash
sudo docker compose -f /opt/aggregate/gpt-load/docker-compose.yml exec -T gpt-load cat /app/data/auth.key
```

打开 https://apikey.mengbot.com.cn/ 用它登录控制台。

## 一次性配置（已用 API 完成）

1. 渠道：`openai_compatible`，base_url=`https://tokenhub.tencentmaas.com/v1`，Key=TokenHub；
2. 组：`tokenhub`（group_id=1），模型 `hy4`；
3. AccessKey：`mengbot-smoke`（filters.groups=[1]）。

对应的 API（需 `Authorization: Bearer <auth.key>` 和 `Idempotency-Key` 头）：

```bash
# 建组
curl -X POST http://127.0.0.1:3001/api/groups -H "Authorization: Bearer $K" \
  -H "Idempotency-Key: $(uuidgen)" -H 'content-type: application/json' -d '{
    "name":"tokenhub","channel_id":"openai_compatible","connection_type":"api_key",
    "params":{"base_url":"https://tokenhub.tencentmaas.com/v1"},
    "credentials":"<上游Key>",
    "models":[{"id":"hy4","alias":"","alias_enabled":false}],
    "priority":0,"confirm_same_target":true}'

# 发 AccessKey
curl -X POST http://127.0.0.1:3001/api/access-keys -H "Authorization: Bearer $K" \
  -H "Idempotency-Key: $(uuidgen)" -H 'content-type: application/json' -d '{
    "name":"mengbot-smoke","key":"","status":"active",
    "filters":{"groups":[1],"protocols":[],"models":[],"allowed_cidrs":[]}}'
```

## 模型与别名（2026-11-21）

TokenHub 的 **138 个模型**全部挂进 `tokenhub` 组（`PUT /api/groups/1/models`），其中 4 个加了 MengBot 客户端用的别名：

| 客户端模型名 | 上游 id |
|---|---|
| `mengbot-deepseek-flash` | `deepseek/deepseek-flash` |
| `mengbot-deepseek-pro` | `deepseek-v4-pro` |
| `mengbot-hunyuan` | `hy4` |
| `mengbot-hunyuan-flash` | `hy4-flash` |

千问（`mengbot-qwen-*`）在 TokenHub 里没有对应模型，需要单独接 DashScope 的渠道后再加别名。

客户端 AccessKey（可访问全部 138 个模型）：`mengbot-client`，密钥落 `/opt/aggregate/gpt-load/mengbot-client.key`（600）。

客户端接入：

```
Base URL : https://apikey.mengbot.com.cn/v1
API Key  : sk-gl-…
模型     : 别名（mengbot-…）或上游 id（hy4 / deepseek-v4-pro / kimi-k3.1-pro / glm-5.3 …）
注意     : 思考型模型建议传 "thinking":{"type":"disabled"}，否则 max_tokens 会被 reasoning 吃满
```

## 品牌资产（2026-11-21）

按官方应用图标（桃色机器人 + 奶油方脸 + 深紫底）重绘成矢量：

| 文件 | 用途 |
|---|---|
| `server/pay/icon.png` | **当前选用（业主定 A）**：官方 3D 桃色机器人，favicon / `/logo.svg` / 登录页统一用它 |
| `brand/logo-minimal.svg` | 备选：桃色渐变底 + 白色 M（819 字节，小尺寸更锐利） |
| `brand/logo.svg` | 备选：深紫底 + 桃色圆环 + 奶油方脸 |
| `brand/logo-wordmark.svg` | 横版：标记 + 「MengBot」+ 副标 |
| `server/pay/icon.png` | 官方 3D 应用图标（192×192），favicon 的兜底 |

- 品牌代理用 `BRAND_MARK=/opt/mengbot-brand/logo.svg` 提供 `/favicon.svg` 与 `/logo.svg`；
- 登录页标题上方显示该标记；
- 颜色：深紫 `#3d2456 → #221331`、桃色 `#ffc08c → #ff6a3d`、奶油 `#fff4e6`。

## 登录与权限（2026-11-21）

gpt-load 只有一把管理密钥、没有多用户，所以在品牌代理里加了登录层（`auth.mjs`）：

| 角色 | 账号 | 能做什么 |
|---|---|---|
| 超管（MengBot） | `mengbot` | 全部：渠道/组/模型/钥匙/设置/账号管理 |
| apikey 管理员 | `apikey` | 只读配置 + 增删改查 AccessKey；不能改渠道/组/设置，不能管账号 |

- 登录入口：`https://apikey.mengbot.com.cn/login`（会话 cookie 12 小时，HttpOnly+Secure）
- 口令与 `AUTH_SECRET` 存在 `/opt/mengbot-brand/.credentials`（600），首次启动由环境变量种入
- 登录后**代理会把 gpt-load 管理密钥注入上游**，界面和客户端都拿不到它；控制台弹的密钥框会被脚本自动跳过
- 新增管理员（超管登录后）：

```bash
curl -X POST https://apikey.mengbot.com.cn/auth/users -b cookie.txt \
  -H 'content-type: application/json' \
  -d '{"username":"ops1","password":"至少8位口令","role":"admin"}'
```

数据面 `/v1/*`、`/health`、静态资源不受登录限制；`/api/*` 必须先登录。

## 加渠道（含官方 DeepSeek）

`add-channel.sh` 一条命令建组（渠道 + 上游 Key + 模型 + 别名）：

```bash
export GPTLOAD_ADMIN=http://127.0.0.1:3001
export GPTLOAD_AUTH=$(sudo docker compose -f /opt/aggregate/gpt-load/docker-compose.yml exec -T gpt-load cat /app/data/auth.key)

# 官方 DeepSeek（拿到 Key 后直接跑）
./add-channel.sh deepseek openai_compatible https://api.deepseek.com/v1 sk-xxxx \
  "deepseek-chat,deepseek-reasoner" \
  "mengbot-deepseek-flash=deepseek-chat,mengbot-deepseek-pro=deepseek-reasoner"
```

当前 DeepSeek 走的是 TokenHub 渠道（`deepseek/deepseek-flash` → 别名 `mengbot-deepseek-flash`），
实测可出字；TokenHub 里**未开通**的模型会返回 `503 no_available_candidate`（例如 `deepseek-v4-pro`
当前未开通），需要在腾讯云控制台「在线推理服务」里逐个开通。

## 额度（¥ → cost_limit_rules）

gpt-load 没有 `max_budget`，用 AccessKey 的 `cost_limit_rules` 表达同一件事（单位美元，¥ ÷ 7.2）：

```bash
# ¥30：总额 + 30 天周期各一条
curl -X PUT http://127.0.0.1:3001/api/access-keys/3 \
  -H "Authorization: Bearer $AUTH" -H "Idempotency-Key: $(uuidgen)" -H 'content-type: application/json' \
  -d '{"cost_limit_rules":[
        {"kind":"total","limit_usd":"4.1667"},
        {"kind":"periodic","limit_usd":"4.1667","period_seconds":2592000}]}'
```

已对 `mengbot-client` 生效：`remaining_usd=4.1667`、`status=available`；超限后数据面直接拒绝，
充值就是把 `limit_usd` 调大。

## 客户端预设（MengBot 仓库）

`src/components/OpenAiCompatServers.tsx` 的 `DOMESTIC_PRESETS` 第一条已加：

```ts
{ name: "MengBot 聚合（MengBot Aggregate）",
  url: "https://apikey.mengbot.com.cn/v1",
  models: "mengbot-deepseek-flash,mengbot-hunyuan,mengbot-deepseek-pro,mengbot-hunyuan-flash",
  modelsUrl: "https://apikey.mengbot.com.cn/v1/models" }
```

选它 → 粘 `sk-gl-…` → 打开账号会拉 `/v1/models` 拿全量模型列表。

## 品牌（2026-11-21）

gpt-load 的前端是 `go:embed` 进二进制的，换皮不能改静态文件；所以在它前面加了一层极薄的
**品牌代理** `brand-proxy.mjs`（systemd `mengbot-brand`，HK 侧 `172.18.0.1:18080`）：

| 项 | 处理 |
|---|---|
| `<title>`、页面内产品名 | `GPT-Load / GPT Load / GPT·Load` → `MengBot`（HTML/JS/JSON 响应体重写） |
| `/favicon.svg`、`/logo*` | 用 `server/pay/icon.png`（MengBot 应用图标，192×192）：`/favicon.svg` 包成内嵌 PNG 的 SVG，其余图标路径直接给 PNG |
| `/v1/*`、SSE 流式 | 原样透传，不缓冲、不改写 |
| `gpt-load.com` 域名文案 | 换成 `mengbot.com.cn` |

链路：`边缘 Caddy → 172.18.0.1:18080（品牌代理）→ 172.18.0.1:14000（隧道）→ 腾讯 3001`。

实测：`GET /` → `<title>MengBot</title>`；`/favicon.svg` → 482072 字节（我们的图标）；
`/v1/chat/completions` 经这层仍返回 200（模型 hy4）。

## 已验证

```
GET  https://apikey.mengbot.com.cn/                   → 200（控制台）
GET  https://apikey.mengbot.com.cn/health             → 200
POST https://apikey.mengbot.com.cn/v1/chat/completions → 200，model=hy4，真实内容，
                                                     usage 28+27 tokens
```

## 与 LiteLLM 版的差异

| 能力 | LiteLLM | gpt-load |
|---|---|---|
| 每把钥匙的 ¥ 预算 | `max_budget` 硬拦截 | 无等价字段；用 `cost_limit_rules` + RPM/并发限流 |
| 密钥形态 | `sk-mb-…`（HMAC 派生） | `sk-gl-…`（平台生成，可手填） |
| 管理界面 | 无（自写后台 /admin） | 自带控制台（本项目 /） |
| 计费口径 | 我们自定义价目表 | 内置模型价格同步 + 成本估算 |

因此原来「云端发钥匙 + ¥ 预算」那条链（`server/pay/aggregate-*`、`/admin` 后台）需要改造或下掉，见 RUNBOOK 第 13 节。
