# Gemini 国内接入 MengBot 实操包

> 面向：Dream God / mengbot 桌面客户端。目标是把 Gemini 接成 MengBot 的一个可用模型来源。
> 本文同时给出 `cloud.google.com/contact/gemini` 表单的可直接粘贴填写稿。

---

## 0. 先纠正一个方向（30 秒读完，省掉两周等待）

你给的两个链接**都不是 API 通道**，填完接不进 MengBot：

| 链接 | 它到底是什么 | 有没有 API |
|---|---|---|
| `cloud.google.com/contact/gemini` | **Gemini Enterprise 销售询价表**（Contact Sales）。按席位订阅的企业版 AI 平台，提交后是等 Google 销售/中国区伙伴联系你 | 无自助 API key。企业能力通过 Vertex AI 交付，需要另开 GCP 项目 |
| `workspace.google.com/solutions/ai` | **Gemini for Google Workspace 席位**（Gmail / Docs / Meet / Drive 里的 AI 助手） | **完全没有第三方 API**。席位只能人在网页/客户端里用 |

MengBot 需要的是一个 **HTTP endpoint + key**，所以：

- 想要「5 分钟接上」→ 走下面的 **路径 A**
- 想要「无梯子机器/服务器也能跑」→ 走 **路径 B**
- 想要「企业合规、发票、SLA」→ 走 **路径 C**，这时 `contact/gemini` 才有意义（且要同时申请 GCP/Vertex AI 项目，光填 Gemini Enterprise 表不够）

**本机裸连实测（2026-12-07，无代理客户端、无 TUN 网卡、WinHTTP 为 Direct）：**

| 目标 | TCP 443 直连 | 结论 |
|---|---|---|
| `generativelanguage.googleapis.com` | **超时（3000 ms 未建立）** | ❌ 不可用 |
| `generativelanguage.googleapis.com/v1beta/models`（curl `--noproxy *`） | HTTP 000 / 8.0 s | ❌ 不可用 |
| `www.google.com` | 67 ms 建立 | ✅ 可建连 |

关键差异：**同一个出口，`www.google.com` 的 443 能建连，`generativelanguage.googleapis.com` 建不了。** 不是「整条线路断」，而是这个 API 域名被针对性阻断。

所以国内接 Gemini 的正确姿势不是「等网络自己好」，而是二选一：

1. **把 `generativelanguage.googleapis.com` 加进你的代理/分流规则**（有梯子的机器，改一行规则即可，30 秒）
2. **换域名**：用中转或自建反代，让 MengBot 打的是一个能通的地址（下面路径 B）

MengBot 本身没有任何域名白名单，URL 想填什么就填什么——这是它能在国内跑通的关键。

---

## 1. 三条路对比

| | 路径 A：AI Studio key | 路径 B：OpenAI 兼容中转 | 路径 C：Vertex AI |
|---|---|---|---|
| 需要什么 | Google 账号 + 能开 AI Studio 的出口 IP | 一个中转服务（自建反代或第三方） | GCP 项目 + 企业账单 + 服务账号 |
| 上手时间 | 5 分钟 | 30 分钟（自建 1–2 小时） | 1–3 天（含资质/账单审核） |
| 国内可用 | 依赖出口 IP 地区 | 稳定，走中转域名 | 需跨境线路（香港/新加坡/东京 region） |
| key 归属 | 自己 | 自建=自己；第三方=别人 | 自己的服务账号 |
| 计费 | 按 token，绑外区卡 | 中转方定价 | 按量，可签企业协议、开发票 |
| MengBot 填法 | 设置 → API 密钥 → 其他 → 「填写 Google Gemini」 | 同一个入口，**URL 换成中转地址** | Gemini 引擎（`geminiAgent`）+ Vertex 认证 |
| 适合 | 个人快速验证 | 服务器/无梯子环境、团队共用 | 公司采购、数据合规 |

---

## 2. 路径 A：5 分钟接上（推荐先跑通这条）

**前提**：本机能连上 `generativelanguage.googleapis.com:443`。先自测，通了再往下：

```powershell
# Windows PowerShell，8 秒内出 HTTP:401 / 403 就算通（401/403 = Google 已回包）
curl.exe -s -o NUL -w "HTTP:%{http_code}`n" --max-time 8 https://generativelanguage.googleapis.com/v1beta/models
# 出 HTTP:000 或超时 = 没通，先把该域名加进代理/分流规则，或直接走路径 B
```

1. 打开 <https://aistudio.google.com/apikey>，用 Google 账号 **Create API key**，复制 `AIza...`。
   - 页面若提示「您所在国家/地区不受支持」→ 说明当前出口 IP 在封禁区，换线路后重试；这一步过不去，路径 A 直接作废，转路径 B。
2. MengBot → 设置 → **API 密钥** → 页面下方「其他 OpenAI 兼容服务」区域 → 点 **「填写 Google Gemini」**。
   - 会把 URL 填成 `https://generativelanguage.googleapis.com/v1beta/openai`
   - 同时弹出提示：去 Google AI Studio 取 key。
3. 填入 key → 点「添加」。MengBot 会自动探测模型列表（Gemini 的 `/models` 会被过滤掉 embedding / tts / image / live，只留对话模型）。
4. 回到机器人设置，把模型选成刚添加的这个端点的 Gemini 模型。

成功判据：模型下拉里出现 `gemini-*`，发一句话能收到回复。

---

## 3. 路径 B：无梯子机器 / 服务器

### 3.1 自建反代（key 自己保管，推荐）

新加坡/香港/东京一台 VPS，nginx 反代到官方端点，只放行 `/v1beta/*`：

```nginx
server {
    listen 443 ssl http2;
    server_name gem.example.com;

    ssl_certificate     /etc/letsencrypt/live/gem.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/gem.example.com/privkey.pem;

    location /v1beta/ {
        proxy_pass https://generativelanguage.googleapis.com/v1beta/;
        proxy_set_header Host generativelanguage.googleapis.com;
        proxy_ssl_server_name on;
        proxy_read_timeout 300s;
        proxy_buffering off;          # 流式回复必须关
        client_max_body_size 20m;
    }

    location / { return 404; }
}
```

MengBot 里 URL 填 `https://gem.example.com/v1beta/openai`，key 填真 key。

### 3.2 第三方中转

用任何 OpenAI 兼容的中转（自建网关、云厂商的 Gemini 代理、第三方聚合网关都行）。MengBot 里 URL 填它给的 `/v1` 地址，key 填它发的令牌。

### 3.3 ⚠️ 中转必须手动填模型名（关键工程细节）

MengBot 的 Gemini 模型过滤只对**官方 origin** 生效（`server/drivers/openai-compat.ts` → `isGeminiOrigin`）：

- URL = `https://generativelanguage.googleapis.com/...` → 用 `geminiChatModelId()` 过滤，`gemini-*` 正常显示
- URL = 中转域名 → 落到 OpenAI 通用规则 `isOpenAIChatModel()`，只认 `gpt-` / `o1` 前缀 → **`gemini-*` 会被全部过滤掉，模型列表为空**

所以走中转时，在添加端点的 **「模型」输入框里手填模型 ID**（逗号分隔），例如：

```
gemini-2.5-pro,gemini-2.5-flash
```

具体可用 ID 以中转方文档为准；自建反代则等于官方可用列表。

---

## 4. 路径 C：企业合规（唯一值得填 contact/gemini 的场景）

1. **先有 GCP 项目**：Google Cloud 账号 → 新建项目 → 启用 Vertex AI API → 建服务账号并下载 JSON key。
2. **region 选香港 / 新加坡 / 东京**（`asia-east2` / `asia-southeast1` / `asia-northeast1`）。GCP 在中国大陆没有 region，必须跨境线路或专线。
3. **MengBot 侧**：`geminiAgent` 引擎支持 Vertex AI 认证方式（`AUTH_PREFERENCE` 含 `vertex-ai`），需要在运行环境里提供 `GOOGLE_APPLICATION_CREDENTIALS` 与项目/区域变量。当前 MengBot 默认机队里 Gemini 引擎是关闭的，需要手动开启：

```json
{ "instances": { "gemini": { "driver": "geminiAgent" } } }
```

（写在 MengBot 的 `config.json` 里；`server/drivers/acp/gemini.ts` 注释说明：2026-06-18 起 Gemini CLI 只对企业许可开放，消费级账号走 Antigravity。）
4. **这时再填 `contact/gemini`**，用第 5 节的稿子，并在回信里明确要 Vertex AI 上的 Gemini API 配额，而不是要 Workspace 席位。

---

## 5. `cloud.google.com/contact/gemini` 填写稿（直接复制粘贴）

表单实际字段（中/英对照，按页面顺序）：

| # | 字段 | 填什么 |
|---|---|---|
| 1 | 我有兴趣在我的企业中使用 Gemini Enterprise | 选 **「Gemini Enterprise 应用程式」**（若要和 Workspace 一起用，选第二个） |
| 2 | 姓氏 / Surname | 你的姓 |
| 3 | 名字 / Given name | 你的名 |
| 4 | 公司电子邮箱 / Business email | **用公司域名邮箱**，别用 gmail / qq / 163（会被判为低质量线索） |
| 5 | 呼叫代码 / Country code | `+86`（香港主体选 `+852`） |
| 6 | 工作电话 / Phone | 手机号或不带区号的座机 |
| 7 | 职位 / Job title | 写决策/技术身份，如「技术负责人 / Head of Engineering」 |
| 8 | 公司名称 / Company name | 公司全称（有英文名就写英文名） |
| 9 | 国家/地区 / Country | 大陆主体选 **中国**；已在用香港/新加坡主体的选对应地区（响应明显更快） |
| 10 | 同意条款 | 勾选 |

**注意**：国家选「中国」时，Google 通常转给中国区合作伙伴跟进，不是直营销售，响应周期 2–6 周，且首封回信多半是问企业规模/预算——所以别把它当「开通 API 的通道」用。

回信/备注里可以直接贴这段（中英各一份）：

**中文：**
> 我们是一款桌面端 AI 智能体客户端（Windows/Electron，本地运行、用户自带密钥），需要以编程方式调用 Gemini 模型能力，用于代码辅助与办公自动化场景。希望了解：
> 1）Vertex AI 上 Gemini 模型的企业接入方式、可用 region（香港/新加坡/东京）与网络接入方案；
> 2）API 配额、按量计费与企业协议（能否开票、能否签年框）；
> 3）是否需要额外采购 Gemini Enterprise 席位，还是仅开通 Vertex AI 即可满足 API 调用需求。
> 我方是技术团队自研产品，数据不出本地，不涉及用户数据上传云端训练。

**English:**
> We build a desktop AI agent client (Windows/Electron, runs locally, user-supplied keys) and need programmatic access to Gemini models for coding assistance and office automation. We would like to understand:
> 1) Enterprise access to Gemini on Vertex AI — supported regions (Hong Kong / Singapore / Tokyo) and network connectivity options;
> 2) API quotas, pay-as-you-go pricing, and an enterprise agreement (invoicing, annual commitment);
> 3) Whether Gemini Enterprise seats are required, or Vertex AI API access alone is sufficient for our use case.
> We are a self-funded engineering team; inference data stays on the user's machine.

---

## 6. 常见坑

| 现象 | 原因 | 处理 |
|---|---|---|
| AI Studio 打不开 / 「地区不受支持」 | AI Studio 与 Gemini API 的支持地区名单里**没有中国大陆、香港、澳门** | 换出口线路；或直接走路径 B |
| 调用返回 `FAILED_PRECONDITION: User location is not supported` | key 本身没问题，是**请求出口 IP** 的地区被拒 | 同上 |
| 添加端点后模型列表为空 | 走中转时 `gemini-*` 被 OpenAI 规则过滤（见 3.3） | 手填模型 ID |
| 流式回复卡住不出字 | 自建反代开了 buffering | nginx 加 `proxy_buffering off` |
| Gemini 语音（TTS）不可用 | MengBot 已内置提示：国内 Gemini 语音服务不可用 | 语音改用 Fish Audio（`key-catalog.ts` 的 `fishAudio`） |
| 想把 Workspace 席位「接进」MengBot | Workspace 的 Gemini 没有第三方 API | 做不到，只能人在 Workspace 网页里用 |

---

## 7. 一句话总结

**别等销售。** 先跑路径 A 拿 key 验证 5 分钟能不能通；不通就自建香港/新加坡反代走路径 B；只有需要发票、合规、SLA 时才去填那张表，并且要的是 **Vertex AI**，不是 Workspace 席位。
