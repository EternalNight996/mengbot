# LiteLLM 网关（MengBot 聚合 · 数据面）

一个容器把国内五家模型收敛成 **一个 OpenAI 兼容端点**。MengBot 不改协议栈，只把它当"自定义 OpenAI 兼容服务"接进来。

选型记录见 [docs/adr/0003-aggregate-gateway-litellm.md](../../../docs/adr/0003-aggregate-gateway-litellm.md)。

## 已接模型（首期内测：DeepSeek 默认 + 千问兜底）

DeepSeek 走默认快模型（低成本），千问做中文/长文本/工具调用的兜底；其余三家配置已写进 `config.example.yaml` 末尾的注释块，内测有需要再开。

| 优先 | 厂商 | MengBot 里看到的别名 | 上游模型 id | Base URL | Key 环境变量 |
|---|---|---|---|---|---|
| 1 | DeepSeek | `mengbot-deepseek-flash` / `mengbot-deepseek-pro` | `deepseek-flash` / `deepseek-v4-pro` | https://api.deepseek.com/v1 | `DEEPSEEK_API_KEY` |
| 2 | 千问（阿里）·兜底 | `mengbot-qwen-plus` / `mengbot-qwen-max` | `qwen3.7-plus` / `qwen4-max` | https://dashscope.aliyuncs.com/compatible-mode/v1 | `DASHSCOPE_API_KEY` |
| 备用 | Kimi（月之暗面） | `mengbot-kimi` 等 | `kimi-k3.1-pro` | https://api.moonshot.cn/v1 | `MOONSHOT_API_KEY` |
| 备用 | 腾讯（TokenHub） | `mengbot-hunyuan` 等 | `hy4` / `hy4-flash` | https://tokenhub.tencentmaas.com/v1 | `TOKENHUB_API_KEY` |
| 备用 | 小米 MiMo | `mengbot-mimo-*` | `mimo-v2.6-*` | https://api.xiaomimimo.com/v1 | `MIMO_API_KEY` |

模型名核对日期 **2026-11-19**（各家官方文档）。三个容易踩的坑：

- **DeepSeek** 现在叫 `deepseek-flash` / `deepseek-v4-pro`；更早的 `deepseek-chat` 已退役，`deepseek-v4-flash` 仍兼容但建议换新名。
- **Kimi** 的 `moonshot-v1-8k/32k/128k` 全部已下线，现在的旗舰是 `kimi-k3.1-pro`（K3 为上一代）。域名还是 `api.moonshot.cn`，只是控制台搬到了 platform.kimi.com。
- **腾讯** 混元原平台 **2026-09-30 已全面停服**，`hunyuan-turbos-latest` 等旧模型 TokenHub 也不再支持；现在统一走 TokenHub 的 `hy4` / `hy4-flash`（base `https://tokenhub.tencentmaas.com/v1`）。
- **千问** 旧的 `qwen-plus` / `qwen-max` 已随百炼批量下线，现用 `qwen3.7-plus`（均衡）/ `qwen4-max`（旗舰）/ `qwen3.8-flash`（低成本）。

## 拓扑

```
MengBot（openai-compat 驱动）
        │  Bearer <LITELLM_MASTER_KEY>
        ▼
LiteLLM :4000  ── 别名 / 重试 / 跨厂商降级 ──►  DeepSeek · Kimi · 千问 · 混元 · MiMo
```

分工：**网关只管转发与降级；价格、余额、扣费仍在仓库的 config + 用量账本里**，不引入第二套账。

降级链按"便宜→贵"排（例如 `mengbot-deepseek-flash` 挂了先切 `mengbot-qwen-plus` 再切 `mengbot-mimo-flash`），别把旗舰设成兜底，会把钱烧穿。

## 虚拟钥匙（B 模式）

云端按账号发 LiteLLM 虚拟钥匙、预算与用量落 Postgres：`keys.mjs create|list|info|revoke`，行为与云端契约见 [RUNBOOK.md](RUNBOOK.md) 的「每用户虚拟钥匙与预算」。

## 部署到国内机器

国内优先的完整上线步骤（选机器、双实例、监控告警、回滚、合规红线）见 [RUNBOOK.md](RUNBOOK.md)。
判活用 `healthcheck.mjs`：`LITELLM_MASTER_KEY=... node healthcheck.mjs`（可选 `ALERT_WEBHOOK` 推告警）。

## 起服务

```bash
cd deploy/aggregate/litellm
cp config.example.yaml config.yaml      # 没开通的厂商整段删掉即可，网关不要求每家都在
cp .env.example .env                    # 填上游 Key + 生成 master key（openssl rand -hex 24）
docker compose up -d
node smoke.mjs http://127.0.0.1:4000 "$LITELLM_MASTER_KEY"
```

`smoke.mjs` 会列模型并真补全一次，输出 `completion ok ...` 即通。

> Windows 上直接跑 Python 版（非 Docker）要加 `PYTHONUTF8=1`，否则 PyYAML 按 GBK 读中文注释会报 `UnicodeDecodeError`（实测踩到；Docker/Linux 无此问题）。

## 验收：MengBot 真能通过网关对话

`smoke.mjs` 只证明网关通；这个脚本证明**产品链路**通：起一个隔离的验证服务器，把 `openaiCompat` 指向网关，建机器人、发一句、取回复与用量。

```bash
cd <repo 根>
LITELLM_MASTER_KEY=<master key> node --experimental-strip-types deploy/aggregate/litellm/verify-mengbot.ts
# {"gateway":"http://127.0.0.1:4000","model":"mengbot-deepseek-flash","state":"completed","reply":"…","usage":{...}}
```

已在本机用假上游实测通过（回复经网关转发，用量 input/output 记进任务账）。

## 接进 MengBot

模型别名统一 `mengbot-*`，MengBot 通过网关的 `/v1/models` 自动列出，不用改代码：

```bash
OPENAI_COMPAT_URL=http://127.0.0.1:4000/v1
OPENAI_COMPAT_API_KEY=<LITELLM_MASTER_KEY>
OPENAI_COMPAT_MODEL=mengbot-deepseek-flash
```

或运行期改配置（桌面端「设置 → API Key → 其他（OpenAI 兼容）」同一个落点）：

```bash
curl -X PATCH http://127.0.0.1:8799/api/config -H 'content-type: application/json' -d '{
  "openaiCompat": { "url": "http://127.0.0.1:4000/v1", "key": "<LITELLM_MASTER_KEY>", "model": "mengbot-deepseek-flash" }
}'
```

> 网关在别的机器上时，把 `127.0.0.1` 换成内网地址；**不要把 4000 暴露到公网**，绑定地址默认只监听回环。

## 运维要点

| 项 | 说明 |
|---|---|
| 版本 | 镜像默认 `main-stable`；要稳定就 pin 具体 tag 或 digest |
| 单点 | 网关是链路单点 → 起两份 + 前置健康检查（`/health/liveliness`） |
| 限流 | 每个模型的 `rpm`/`timeout` 在 `config.yaml` 里按上游配额调（混元默认 5 并发，所以 rpm 写 60） |
| 降级 | `fallbacks` 按"便宜→贵"顺序排，别把旗舰设成兜底 |
| 日志 | 默认会记录请求摘要；生产按合规要求关掉 prompt 日志 |
| 启动时联网 | 默认会去 GitHub 拉模型价格表，国内/无外网会 SSL 失败（实测触发）→ 已设 `LITELLM_LOCAL_MODEL_COST_MAP=True` 用内置表 |
| 预算 | per-user 预算/虚拟钥匙需要 Postgres（`store_model_in_db: true`），P2 再接 |
| 计费 | 这五家的默认单价已写进 [server/prices.ts](../../../server/prices.ts)（CNY 牌价 ÷ 7.1，asOf 2026-11-20）；网关别名 `mengbot-*` 若要计价，用 `billing.prices` 覆盖或等 P2 打通 |

## 许可证

LiteLLM 核心 MIT，仓库内 `enterprise/` 是商业目录 —— **只用核心镜像，不引用企业目录代码**，因此无需开源我们自己的账本。
（GitHub API 报 `NOASSERTION` 是因为混合许可，不代表不可商用。）
