> 说明：本文中 `<hk-edge-ip>` / `<model-ip>` 为地址占位符，实际地址见私有运维手册。

# 客户端 ↔ 自有模型服务器：现状拓扑与改善路线

> 口径先对齐。本文的「模型服务器」有四种含义，客户端对它们的接法完全不同：
>
> | # | 含义 | 客户端怎么接 | 现役? |
> |---|---|---|---|
> | A | **我们自建的聚合网关**（对外一把 OpenAI 兼容端点，后面转多家厂商） | `openaiCompat` 指向 `https://apikey.mengbot.com.cn/api/v1` | ✅ 现役 |
> | B | **客户/业主自己的推理服务**（vLLM、one-api、LM Studio、Ollama、局域网机） | 同一个 `openaiCompat`，手填 url/key/model | ✅ 现役（无预设） |
> | C | **云端按套餐发钥匙**（登录即换一把网关钥匙写进配置） | 设置页「AI 模型」首张卡一键写入 | ⚠️ 半成品（见 G1） |
> | D | **决策模型服务**（不是 chat completions，是 `/v1/systemone`） | `DecisionModelSettings` 的 `lingdt` 分支 | ✅ 现役 |

---

## 1. 现状全景拓扑

```mermaid
flowchart TB
  subgraph CLIENT["MengBot 客户端（Electron）"]
    UI["渲染层 src<br/>KeysPage · OpenAiCompatServers<br/>DecisionModelSettings · AggregateQuotaCard"]
    MAIN["主进程 electron/*.mjs<br/>cloud-account.mjs（omc_ 令牌只在主进程）"]
    LS["本地 server<br/>MB_HTTP_PORT（默认 8080）<br/>drivers/openai-chat.ts · openai-compat.ts"]
    CFG["配置落点 config.openaiCompat<br/>{url,key,model} + 多实例"]
    UI --> CFG --> LS
    UI -.IPC.-> MAIN
  end

  subgraph EDGE["香港边缘 <hk-edge-ip>"]
    CADDY["Caddy 443<br/>证书 + 全路径转发"]
    APY["mengbot-apikey :18080（单进程）<br/>会话/角色 · 梦币账本 · 网关管理面 · 品牌改写"]
    CADDY --> APY
  end

  subgraph CN["腾讯云 <model-ip>"]
    TUN["SSH 隧道 :14000"]
    GL["gpt-load 2.x<br/>127.0.0.1:3001<br/>/v1/* 数据面 · /api/* 管理面"]
    LITE["LiteLLM 栈 /opt/aggregate/litellm<br/>（保留回滚，不接流量）"]
    TUN --> GL
  end

  UP1["TokenHub（腾讯）<br/>hy4 / deepseek/*"]
  UP2["DeepSeek 官方"]
  UP3["DashScope 千问<br/>（未接渠道）"]
  OWN["客户自有推理服务<br/>vLLM / one-api / Ollama:11434 / LM Studio:1234"]
  MAA["LingDT-Decision<br/>maas-api.antdigital.com/v1/systemone"]
  CP["云端 control plane<br/>/api/cloud/desktop/aggregate/*"]

  LS -->|"A：sk-gl- → /v1/chat/completions"| CADDY
  LS -->|"B：直连，不经我们"| OWN
  MAIN -->|"C：omc_ 令牌换钥匙"| CP
  CP -.->|"下发 baseUrl + sk-mb-"| MAIN
  APY --> TUN --> GL
  GL --> UP1
  GL -. 已配置未开通 .-> UP2
  GL -. 未接 .-> UP3
  LS -->|"D：provider=openrouter + systemone"| MAA
```

ASCII 兜底（同一张图的文字版）：

```
[渲染层 src]──config.openaiCompat──>[本地 server :8080]──┬─A─> apikey.mengbot.com.cn:443
      │ IPC                                        │      │        └> mengbot-apikey:18080 ─隧道14000─> gpt-load:3001 ─> TokenHub
      ▼                                            ├─B─> 自有端点（vLLM/one-api/Ollama/LM Studio，直连）
[主进程 cloud-account.mjs]──omc_──> 云端 control plane  └─D─> maas-api.antdigital.com/v1/systemone
      └─C─（换钥匙，渲染层尚未接到，见 G1）
```

---

## 2. 三条通路的现状对照

| 维度 | A 自建聚合网关 | B 自有端点（客户/本地） | C 云端发钥匙 | D 决策模型 |
|---|---|---|---|---|
| 界面入口 | 设置 → API Key → 其他（OpenAI 兼容）首条预设「MengBot 聚合」，`recommended: true` | 同页「添加服务器」，或环境变量 | 设置 → AI 模型 → 首张卡「聚合额度」 | 设置 → 决策模型 → `LingDT-Decision` |
| 地址 | `https://apikey.mengbot.com.cn/api/v1`（modelsUrl `/v1/models`，healthUrl `/health`） | 任意 OpenAI 兼容，`http://127.0.0.1:PORT/v1` 自动补 | 云端下发，客户端补 `/v1` | `https://maas-api.antdigital.com/v1/systemone` |
| 模型名 | 别名 `mengbot-deepseek-flash` / `mengbot-hunyuan` … | 端点自己 `/v1/models` 里的 id | 云端给默认 `mengbot-deepseek-flash` | `lingdt-decision-1.1-27b` |
| 钥匙形态 | `sk-gl-…`（gpt-load AccessKey） | 端点自己的 key（可空） | `sk-mb-…`（HMAC 派生，LiteLLM 语义） | 网关 key |
| 额度闸 | `cost_limit_rules`（USD，¥÷7.2）+ RPM/并发 | 无（端点自负） | `max_budget`（LiteLLM 时代字段） | 无明显闸 |
| 备注/代码 | [OpenAiCompatServers.tsx:70](../src/components/OpenAiCompatServers.tsx) | 同文件，[OpenAiCompatServers.tsx:329](../src/components/OpenAiCompatServers.tsx) | [aggregate-quota.ts](../src/lib/aggregate-quota.ts) + [AggregateQuotaCard.tsx](../src/components/keys/AggregateQuotaCard.tsx) | [DecisionModelSettings.tsx](../src/components/DecisionModelSettings.tsx) |
| 协议已验 | chat / stream / tools / responses / messages / models / health | 取决于端点 | 同 A | 仅 `systemone` |
| 状态 | ✅ 2026-11-21 实测通过 | ✅ | ⚠️ 见 G1 | ✅ |

---

## 3. 配置落点（唯一事实表）

| 落点 | 值 | 谁能改 | 位置 |
|---|---|---|---|
| UI 字段 | `{name,url,key,models,modelsUrl}`，多实例 | 用户 | `OpenAiCompatServers.tsx` |
| 配置对象 | `config.openaiCompat = {url,key,model}` | 用户 / 云端一键 | `src/state/config-status.ts` |
| 环境变量 | `OPENAI_COMPAT_URL` / `_API_KEY` / `_MODEL` | 部署 | [litellm/README.md](../deploy/aggregate/litellm/README.md) |
| HTTP | `PATCH /api/config` | 本地 API | `server/`（MB_HTTP_PORT，默认 8080） |
| 本地 server 端口 | `MB_HTTP_PORT` / `MB_PORT` | 部署 | `.env.example`；注意 8799 是 bot-box harness 桥端口，不是 API 端口 |
| 网关管理面 | `/api/access-keys`、`/api/groups` | 管理员（bearer auth.key） | gpt-load :3001 |

---

## 4. 部署现状（进程 × 主机 × 暴露面）

| 主机 | 进程/容器 | 端口 | 职责 | 暴露面 |
|---|---|---|---|---|
| 香港 <hk-edge-ip> | Caddy | 443 | 证书终止 + 全路径转发 | 公网 |
| 香港 <hk-edge-ip> | `mengbot-apikey`（原 brand-proxy+account+admin 三合一） | 18080 | 登录/角色、梦币账本、网关管理面、品牌改写 | 仅回环/内网 |
| 腾讯 <model-ip> | SSH 隧道 | 14000 | 跨境到 gpt-load | 仅内网 |
| 腾讯 <model-ip> | `gpt-load-gpt-load-1` | 127.0.0.1:3001 | 数据面 `/v1/*` + 管理面 `/api/*` | **只监听回环** |
| 腾讯 <model-ip> | LiteLLM 栈 | — | 回滚备用，不接流量 | 已下线 |
| 客户端本机 | 本地 server | 8080 | 机器人/引擎、驱动、配置 | 回环 |
| 客户端本机 | bot-box 桥 | 8799 / 3128 | 容器内 harness / 出网 | 容器内 |

迁移事实：`gpt-load`、`account`、`admin` 三块的维护位已搬到 `F:\MyApp\eternal\mengbot-apikey`，主仓 `deploy/aggregate/` 只留历史参考（[MOVED.md](../deploy/aggregate/MOVED.md)）。

---

## 5. 现状缺口（按影响排序）

| ID | 缺口 | 证据 | 影响 | 严重度 |
|---|---|---|---|---|
| G1 | 「聚合额度」卡片在打包客户端里点不出东西：主进程注册了 IPC，但 preload 没暴露 | `electron/cloud-account.mjs:2763` 注册 `cloud-account:aggregateKey`，`preload.cjs:436` 的 `cloudAccount` 对象里没有 `aggregateKey/aggregateUsage` → `aggregate-quota.ts:49` 抛 503 `not_configured` | 设置页首张卡恒显示"聚合未开通"，用户以为要额外申请 | **P0** |
| G2 | 两套钥匙口径并存 | `aggregate-keys.ts:68,72` 发 `sk-mb-`（LiteLLM 语义），现役网关发 `sk-gl-`；`aggregate-routes.ts:17` 默认模型仍是 `mengbot-deepseek-flash` | 同一个"聚合"入口给出两种钥匙，额度/吊销语义不同 | **P0** |
| G3 | 自有端点没有预设，也不能一键验活 | `OpenAiCompatServers.tsx:329` 只硬编码 `127.0.0.1:PORT/v1`；`healthUrl` 只有聚合预设带；LM Studio/Ollama 只能手填 | 客户接自己服务器要多填 4 个字段且不知道通没通 | P1 |
| G4 | 文档口径漂移 | `litellm/README.md:86` 写运行时 `8799` + `PATCH /api/config`；`.env.example` 是 `MB_HTTP_PORT=8080`；8799 在代码里是 bot-box harness | 按文档排障会找错端口 | P1 |
| G5 | 计费两套口径无对齐校验 | 服务端 CNY 账本（`pay/prices.ts`）vs 网关 USD `cost_limit_rules`（÷7.2 写死） | 汇率与单价漂移时对账错，而 `settleOnce` 以网关累计成本为基准 | P1 |
| G6 | 网关单实例 + 回滚路径未定期验证 | `gpt-load/README.md` 单容器单卷（SQLite+auth.key+encryption.key 必须一起备份） | 单点；LiteLLM 回滚栈长期无流量，真回滚时未知可用性 | P2 |
| G7 | 千问渠道没接 | `gpt-load/README.md:63` 明确 TokenHub 无对应模型 | 中文长文本兜底缺失，降级链退化为单一供应商 | P2 |

---

## 6. 目标拓扑（改善后）

```mermaid
flowchart TB
  subgraph CLIENT["MengBot 客户端"]
    REG["模型源注册表 modelSources[]<br/>内置预设 + 自定义 + 云端下发<br/>每条带 protocol/health/额度读数"]
    PROBE["一键验活 probe()<br/>GET {modelsUrl} → POST 最小补全"]
    SYNC["额度双向：本地读数 ↔ 云端账本"]
    REG --> PROBE --> SYNC
  end

  subgraph GATEWAY["自建网关（双实例）"]
    EDGE2["Caddy 443 → 18080 apikey<br/>钥匙只由 apikey 发 sk-gl-"]
    GLA["gpt-load A"]
    GLB["gpt-load B（备用/同卷复制）"]
    EDGE2 --> GLA
    EDGE2 -.健康检查失败切换.-> GLB
  end

  OWN2["自有端点（局域网/公网）"]
  CP2["云端 control plane<br/>只发源描述，不发明文钥匙"]

  REG -->|A| EDGE2
  REG -->|B| OWN2
  CP2 -->|"C：源描述 + 一次性钥匙"| REG
```

改善后的三条不变量：

1. **钥匙只有一个来源**：要么用户自己填，要么 `apikey` 发 `sk-gl-`；`sk-mb-` 不再出现。
2. **每条模型源都必须可探活**：注册表里没有 `healthUrl` 的项不准标 `recommended`。
3. **额度只有一个基准**：网关累计成本是账本输入，CNY 牌价与汇率集中在一处配置，`reconcile` 只读不改。

---

## 7. 分期改善

| 期 | 任务 | 产出 | 验收 |
|---|---|---|---|
| **P0-1** | preload 暴露 `aggregateKey/aggregateUsage`（或直接删卡） | `preload.cjs` 补两项 + 一条 dom 测试 | 打包客户端点「连接」→ 配置里出现 url+key+model；`AggregateQuotaCard.test.ts` 绿 |
| **P0-2** | 把 C 通路改到 gpt-load 语义：`/api/me/key` 发 `sk-gl-`，额度读 `cost_limit_rules` | `server/pay/aggregate-*` 退役或改薄，钥匙形态统一 | 客户端拿到的 key 前缀 `sk-gl-`；旧 `sk-mb-` 不再生成 |
| **P0-3** | 主仓删掉与现役网关冲突的 `AGGREGATE_DEFAULT_MODEL` 假设 | 默认模型由云端返回，不写死 | grep `mengbot-deepseek-flash` 仅剩预设文案 |
| **P1-1** | 加「自有服务器」预设组：Ollama / LM Studio / vLLM / one-api / 局域网 | `DOMESTIC_PRESETS` 或独立 `LOCAL_PRESETS`，带 `healthUrl` | 选中→填 key→点验活出绿灯 |
| **P1-2** | `modelsUrl` 必填校验 + 探活按钮复用（所有源） | 统一 `probeSource()` | 每条源都有验活结果与延迟 |
| **P1-3** | 文档纠偏：API 端口 `/api/config` 写 8080，8799 标注为 bot-box | `litellm/README.md` 改正 | 按文档跑通 `curl PATCH` |
| **P1-4** | 汇率/单价集中：`billing.rate` 单一来源，网关写入与账本读取同源 | `server/prices.ts` + apikey 共享一个配置 | 改一次汇率，两边读数一致 |
| **P2-1** | 网关双实例 + 健康检查切换；备份含 SQLite/auth.key/encryption.key 三件套 | runbook 一节 + 演练记录 | 停 A 实例，客户端无感 |
| **P2-2** | 回滚演练：LiteLLM 栈季度起一次验证 | 演练记录 | 切换 5 分钟内恢复出字 |
| **P2-3** | 接 DashScope 渠道补千问别名 | 降级链恢复三级 | `mengbot-qwen-plus` 可出字 |
| **P3** | 模型源市场化：团队/企业下发自己的模型源描述（无明文钥匙） | contracts 增 `modelSource` 类型 | 团队库里能发/能装一条源 |

---

## 8. 现在就能跑的三条命令（自检现状）

```bash
# A：网关活着且能出字
curl -sS https://apikey.mengbot.com.cn/health
curl -sS https://apikey.mengbot.com.cn/api/v1/models -H "Authorization: Bearer $GL_KEY"

# B：本地自有端点（Ollama 例）
curl -sS http://127.0.0.1:11434/v1/models

# C：客户端当前配置
curl -sS http://127.0.0.1:8080/api/config | grep -A4 openaiCompat
```

---

## 9. 未验证项（别当成结论用）

- 香港/腾讯两台主机与 `gpt-load` 的对应关系来自 `deploy/aggregate/gpt-load/README.md` 与部署记忆，未在本轮 SSH 复核。
- `MB_HTTP_PORT` 默认值取自 `.env.example`；打包后的实际端口未在安装包内实测。
- G5 的"汇率写死 7.2"依据 `gpt-load/README.md` 与 `aggregate-keys.ts` 的费率常量，未逐处 grep 全部调用点。
