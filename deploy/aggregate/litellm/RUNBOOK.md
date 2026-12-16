> 说明：本文中 `<hk-edge-ip>` / `<gateway-ip>` 为地址占位符，实际地址见私有运维手册。

# RUNBOOK：国内优先部署（P1 内测）

> 目标：在一台国内云主机上把 LiteLLM 网关跑起来，MengBot 走网关访问 DeepSeek / Kimi / 千问 / 腾讯 TokenHub / 小米 MiMo。
> 规模：1 vCPU / 512MB / 20GB 足够；双实例更稳（见第 3 节）。**不要放香港**：国内模型走境外节点等于数据出境。

## 1. 选机器

| 项 | 建议 |
|---|---|
| 云厂商 | 阿里云 ECS / 腾讯云 CVM，与模型厂商同区域（华东/华北） |
| 规格 | 1 vCPU / 512MB 起，2 vCPU 是舒适档 |
| 系统 | Ubuntu 22.04+，装 Docker + compose 插件 |
| 端口 | 只监听回环，经内网或 Caddy 反代暴露给 MengBot；**4000 不出公网** |
| 成本 | 约 ¥30–80/月，带宽可忽略（一天百万 token ≈ 5MB） |
| 镜像 | Docker Hub / ghcr 国内常拉不动，用镜像站：`LITELLM_IMAGE=ghcr.nju.edu.cn/berriai/litellm:main-stable`、`POSTGRES_IMAGE=docker.1ms.run/library/postgres:16`（实测可拉） |

## 1.1 资源清单（30 人内测口径）

| 项 | 最小 | 推荐 | 说明 |
|---|---|---|---|
| CPU | 1 vCPU | 2 vCPU | 网关只做转发，CPU 几乎不转；2C 是给迁移/构建留余量 |
| 内存 | 1 GB | 2 GB | LiteLLM 2 worker ≈ 250–400MB；Postgres ≈ 100–200MB；系统 ≈ 200MB |
| 磁盘 | 40 GB | 40 GB | 镜像 ≈ 1.5–3GB；库数据 1 万用户（钥匙+用量）< 100MB/年；日志 ≈ 50MB/月 |
| 带宽 | 1 Mbps | 按需 | 30 人并发流式峰值约 1–2 Mbps；一天百万 token 的月流量 < 5GB |
| 连接 | — | — | LiteLLM 启动日志会算：worker × 10 条 Postgres 连接（2 worker = 20） |
| 费用 | ¥30–50/月 | ¥60–120/月 | 阿里云/腾讯云轻量或 ECS；托管 Postgres 另计约 ¥50–100/月 |

和 pay 服务同机时再加 ~200MB，直接选 **2C2G** 更稳；纯内测可以 1C1G 起步，压测前再升。

## 2. 起服务（单实例）

```bash
# 1) 拿部署件（仓库内）
git clone <repo> && cd <repo>/deploy/aggregate/litellm

# 2) 配置
cp config.example.yaml config.yaml      # 没开通的厂商整段删掉，网关不要求每家都在
cp .env.example .env
sed -i "s/sk-change-me/$(openssl rand -hex 24)/" .env   # LITELLM_MASTER_KEY
vi .env                                  # 填 DEEPSEEK_API_KEY / MOONSHOT_API_KEY / DASHSCOPE_API_KEY / TOKENHUB_API_KEY / MIMO_API_KEY

# 3) 起
docker compose up -d
docker compose ps
curl -s http://127.0.0.1:4000/health/liveliness

# 4) 验网关（列模型 + 真补全一次）
LITELLM_MASTER_KEY=$(grep ^LITELLM_MASTER_KEY .env | cut -d= -f2)
node smoke.mjs http://127.0.0.1:4000 "$LITELLM_MASTER_KEY"

# 5) 验产品链路（在仓库根跑：起隔离 MengBot，机器人经网关回话）
cd ../.. && LITELLM_MASTER_KEY="$LITELLM_MASTER_KEY" \
  node --experimental-strip-types deploy/aggregate/litellm/verify-mengbot.ts
```

预期：第 4 步输出 `completion ok ...`；第 5 步输出 `"state":"completed"` 且 `reply` 非空。

## 3. 双实例（上线必做，网关是单点）

两个 compose 项目，端口错开，前置 Caddy 做 upstream 池与失败摘除：

```bash
cd /srv/aggregate && cp -r litellm litellm-b
cd litellm-b && sed -i 's/4000/4001/' docker-compose.yml
# 两套 .env 用同一把 master key（客户端只配一个）
docker compose -p litellm-a up -d     # 在 litellm/
docker compose -p litellm-b up -d     # 在 litellm-b/
```

Caddy（内网入口，仅 MengBot 机器可达）：

```caddyfile
:4000 {
    reverse_proxy 127.0.0.1:4001 127.0.0.1:4002 {
        lb_policy first
        health_uri /health/liveliness
        health_interval 15s
        fail_duration 30s
    }
}
```

## 4. 监控与告警

`healthcheck.mjs` 每 30 秒判活（`/health/liveliness` + `/v1/models` 非空），失败退出码 1 并可 POST 到告警 webhook：

```bash
# systemd timer：/etc/systemd/system/litellm-health.service + .timer
Environment=LITELLM_BASE=http://127.0.0.1:4000
Environment=LITELLM_MASTER_KEY=...
Environment=ALERT_WEBHOOK=https://你的告警地址
ExecStart=/usr/bin/node /srv/aggregate/litellm/healthcheck.mjs
OnCalendar=*:0/1        # 每分钟最多一次，脚本自己 30s 一跑也可以交给 cron
```

同时盯：`docker compose logs --tail 200`、上游 429 比例、首字延迟（模型页的「实测」）。

## 5. 限流与成本

- 每个模型的 `rpm`/`timeout` 在 `config.yaml` 里按厂商配额调（腾讯 TokenHub 默认并发不低，但按账号配额为准）。
- 入口层按账号/实例再加令牌桶属于 P2（Postgres + 虚拟钥匙）后再做。
- 成本口径：网关不产生推理成本，只产生 ¥30–80/月机器费 + 日志。

## 5.1 每用户虚拟钥匙与预算（B 模式）

云端给每个账号发一把 **虚拟钥匙**（LiteLLM virtual key），预算与用量落 Postgres；master key 只留在云端与服务器，永不下发。

```bash
# 发钥匙（云端服务端调用，或运维手工）
LITELLM_MASTER_KEY=... node keys.mjs create \
  --alias mb-<账号ID> --user <账号ID> --budget 4.2 --days 30 \
  --models mengbot-deepseek-flash,mengbot-qwen-plus
# → {"alias":"mb-...","key":"sk-...","budgetCny":30,"budgetUsd":4.1667,"rate":7.2,"days":30,"models":[...]}
# --budget 填人民币（30 = ¥30/月）；网关按 MB_USD_CNY（默认 7.2）折美元记账

node keys.mjs list --user <账号ID>     # 用量、预算、模型白名单
node keys.mjs info --key sk-...        # 单把钥匙的 spend / max_budget
node keys.mjs revoke --key sk-...      # 删除：立即失效（401 token_not_found_in_db）
```

**实测行为（2026-11-20，本机容器 + Postgres 16）**：

| 行为 | 结果 |
|---|---|
| 发钥匙 | 200，返回完整 key 一次；库里只有哈希与 alias |
| 预算内调用 | 200，正常回包 |
| 超预算调用 | **422 `Budget has been exceeded`**，立即生效（内存计数） |
| 用量落库 | 有 30–60 秒延迟（异步写 Postgres），`/key/info` 的 spend 会滞后 |
| 撤销 | 200；之后该 key 调用返回 **401 `token_not_found_in_db`** |

**云端契约（已在 server/pay 实现并通过单测）**：

```
POST /api/v1/aggregate/key      （登录会话鉴权）
  → { baseUrl, key, model, budgetCny, expiresAt }   // 套餐档位 → 人民币额度 → 网关按美元记账
GET  /api/v1/aggregate/usage    → { spendCny, budgetCny, resetAt }   // 转 /key/info 后折人民币
POST /api/v1/aggregate/rotate   → 旧 key 删除 + 发新 key（仅逾期/泄露时）
```

服务端环境变量：`AGGREGATE_ADMIN_URL`（内网网关地址）、`LITELLM_MASTER_KEY`、`AGGREGATE_KEY_SECRET`（换掉=所有钥匙失效）、`AGGREGATE_PUBLIC_URL`（默认 https://apikey.mengbot.com.cn）、可选 `AGGREGATE_BUDGETS` / `MB_USD_CNY`。

套餐 → 预算的换算放服务端配置（不要写死在客户端）；钥匙 alias 用 `mb-<账号ID>`，一账号一把，便于对账。

**为什么网关必须写单价**：别名是自定义名（`mengbot-*`），LiteLLM 内置价表查不到，不写 `*_cost_per_token` 时 spend 恒为 0、预算就形同虚设。`config.example.yaml` 里每个模型都按 `server/prices.ts` 填了单价。

## 6. 回滚

```bash
docker compose -p litellm-a down      # 或只停新实例
docker compose -p litellm-b down
# MengBot 侧：把 OPENAI_COMPAT_URL 指回旧网关，或把引擎切回自带 Key
```

配置改动一律先 `cp config.yaml config.yaml.bak`，坏配置回滚就是还原文件 + `docker compose restart`。

## 7. 合规红线

- 国内节点 + 国内已备案模型：数据不出境，面向公众前仍需**生成式 AI 备案**。
- 备案前只做内测（受邀用户）或纯 BYO（用户自带 Key，我们只转接）。
- 日志默认含请求摘要：生产按需关掉 prompt 日志，只留用量与错误。

## 9. 香港节点（apikey.mengbot.com.cn，2026-11-20 起）

按业主决定部署到香港 `<hk-edge-ip>`（华纳云 2C/4G/5M），公网域名 `apikey.mengbot.com.cn`，由该机既有的 edge Caddy 按 Host 分流。

已就位：

```bash
/opt/aggregate/litellm/{docker-compose.yml, config.yaml, .env}   # 密钥已随机生成，chmod 600
# compose 绑定 172.17.0.1:4000（docker0 网关，仅容器与宿主可达）
```

Caddy（/opt/mengbot/deploy/edge/Caddyfile 末尾，已 reload，改动前有 Caddyfile.bak-apikey-* 备份）：

```caddyfile
apikey.mengbot.com.cn {
	encode zstd gzip
	header {
		-Server
		X-Content-Type-Options nosniff
	}
	reverse_proxy 172.17.0.1:4000 {
		flush_interval -1
	}
}
```

**还有两件外部条件没到位（2026-11-20 实测）**：

| 条件 | 现状 | 怎么解 |
|---|---|---|
| DNS | `apikey.mengbot.com.cn` 无 A 记录；`mengbot.com.cn` NS 在 myhostadmin | 在域名控制台加 A 记录 → `<hk-edge-ip>`，TTL 300 |
| 出网带宽 | 该机实测下行 ~20KB/s、上行 ~0.16MB/s，拉 1.9GB 的 LiteLLM 镜像不现实 | 找华纳云恢复/升级带宽（5M 正常应 ≥600KB/s），再用 `docker compose up -d` |

带宽正常后一条命令收尾：

```bash
cd /opt/aggregate/litellm && docker compose up -d   # postgres 用本机已有的 postgres:16-alpine
curl -s http://172.17.0.1:4000/health/liveliness
```

**合规提示**：国内模型经香港节点往返属数据出境，内测可接受；对外公开前应迁回境内节点（见第 1 节的选机器口径）。

## 10. 生产节点（<gateway-ip>，2026-11-21 落地）

腾讯云 Ubuntu 24.04，2C/3.7G/69G，登录用户 `ubuntu`（密码登录；root 禁止密码登录）。

| 项 | 值 |
|---|---|
| 部署目录 | `/opt/aggregate/litellm`（compose + config.yaml + Caddyfile + .env） |
| 服务 | `mengbot-aggregate-{postgres,litellm,caddy}-1`；网关只监听 `127.0.0.1:4000` |
| 域名 | `apikey.mengbot.com.cn` → <gateway-ip>（已解析） |
| 证书 | Let's Encrypt 已通过 **HTTP-01** 签发（80 端口通即可，443 不需要参与签发） |
| 公网验收（2026-11-21） | 安全组放行 443 后：`/health/liveliness` → 200 "I'm alive!"；`/v1/models` 未带钥匙 → 401，带 master key → 4 个模型；发/删虚拟钥匙均正常 |
| 运维硬化 | 三个服务 `restart: unless-stopped`、Docker 开机自启、日志 `json-file` 20MB×3 滚动（compose 里 `x-logging` 锚点） |
| 待补 | DeepSeek / 千问真 Key——未填时对话返回 500（`api_key client option must be set`），属预期 |
| TokenHub（2026-11-21） | **hy4 已开通并实测通过**：经网关 + 虚拟钥匙返回真实内容（thinking 关闭后 4.7s / 55 tokens，spend 记账正常）。`hy3` 也可用；`hy4-flash` 仍返回 401006（该模型需在控制台「在线推理服务」单独开通），配置里已先把 `mengbot-hunyuan-flash` 撤下 |
| Hy4 深度思考 | 默认开启（`reasoning_tokens` 占满 max_tokens 时 content 为空）。客户端传 `"thinking":{"type":"disabled"}` 可关；网关用 `allowed_openai_params: ["thinking"]` 放行 |
| 改配置的坑 | `config.yaml` 是单文件 bind mount：`cp` 覆盖会换 inode，容器仍读旧文件。改完必须 `cat /tmp/config.yaml > config.yaml`（原地写）或 `docker compose up -d --force-recreate litellm`，否则 `/v1/models` 还是旧的 |

镜像与网络（这台机器外网基本被限，走国内镜像）：

```bash
# Docker Hub 走腾讯云内网镜像
sudo tee /etc/docker/daemon.json <<'EOF'
{"registry-mirrors":["https://mirror.ccs.tencentyun.com"]}
EOF
sudo systemctl restart docker
# GHCR 走南京大学镜像（实测可用；dockerproxy.net 不存在该镜像）
LITELLM_IMAGE=ghcr.nju.edu.cn/berriai/litellm:main-stable   # 写进 .env
```

日常命令：

```bash
cd /opt/aggregate/litellm
sudo docker compose --profile tls up -d      # 含 Caddy
sudo docker compose ps
curl -s http://127.0.0.1:4000/health/liveliness
sudo docker compose logs --tail 50 litellm
```

上线前还差的**云控制台**动作（代码侧已就绪）：

1. **安全组放行 443**（80 已通；443 当前被挡，HTTPS 连不上）；
2. 若要云端直连管理端口：安全组只放行 pay 服务器出口 IP 到 `4000`，再把 `AGGREGATE_ADMIN_URL=http://<gateway-ip>:4000` 配到 pay；同机部署则用 `127.0.0.1`。

## 11. 云端发钥匙：香港 pay → 腾讯网关（2026-11-21 联调结论）

香港边缘机（<hk-edge-ip>）上的 pay 进程要调网关管理接口，但**香港直连 <gateway-ip>:443 被重置**（TCP 能连、TLS 读 0 字节；同一台机器连 80 正常、连腾讯云镜像的 443 正常）。所以走 SSH 隧道，别把 4000 暴露到公网：

```bash
# 香港机上：/usr/local/bin/agg-tunnel.sh（带重连循环），systemd 单元 agg-tunnel.service
ssh -i /root/.ssh/agg_tunnel -N -L 127.0.0.1:14000:127.0.0.1:4000 ubuntu@<gateway-ip>
# pay 侧环境：AGGREGATE_ADMIN_URL=http://127.0.0.1:14000
systemctl is-active agg-tunnel.service && curl -s http://127.0.0.1:14000/health/liveliness
```

联调用的 pay 暂存实例（不碰生产 8788）：

```bash
/opt/mengbot/pay-ts            # 从工作树打的 server/pay + server/runtime + shared + packages/contracts
PAY_PORT=8789 node --env-file=.env --experimental-strip-types server/pay/server.ts
```

**已验证（2026-11-21）**：设备令牌 → `/api/cloud/desktop/aggregate/key` 200（¥30/30 天）→ 用该虚拟钥匙调 `/v1/chat/completions` 200（真实混元内容）→ `/aggregate/usage` 返回 `spendCny=0.000663`、`budgetCny=30`。

**上生产的前置**：生产 pay 是同目录下的 bundler 产物 `/opt/mengbot/pay/server.js`（8788，由旧树打包）。工作树里还有并行未提交改动，**不能直接换**；先把聚合相关提交到独立分支、重建 bundle，再按 `deploy/release-pay.sh` 的方式带日期 tag 切换。

## 12. 未备案域名 443 被拦 → 香港边缘 + 腾讯源站（2026-11-21）

腾讯云那台主机上，`apikey.mengbot.com.cn` 的 **443 被云侧拦截**（TCP 能连、TLS 立即 reset；80 能通但返回 302 拦截页；本机回环 443 正常）。这是大陆主机对**未备案域名**的常见处置，不是 Caddy/证书问题。

改法（已配好，等 DNS 切换）：

```
客户端 → <hk-edge-ip>:443（香港 edge Caddy，Let's Encrypt 证书）
        ├─ /admin*  → 127.0.0.1:14001 ═ SSH 隧道 ═ 腾讯 172.17.0.1:4100（发钥匙后台）
        └─ 其余     → 127.0.0.1:14000 ═ SSH 隧道 ═ 腾讯 127.0.0.1:4000（LiteLLM 网关）
```

- 香港机：`/usr/local/bin/agg-tunnel.sh`（systemd `agg-tunnel.service`）维护两条隧道；
- 香港 Caddy：`/opt/mengbot/deploy/edge/Caddyfile` 的 `apikey.mengbot.com.cn` 段（改动前有 `Caddyfile.bak-apikey-hk*` 备份）；
- 腾讯主机上的 Caddy 仍保留同站点配置，切回大陆时不用改。

**已验（DNS 切换前，用临时 80 站点跑通，验完已删）**：

```
HK edge :80（Host: apikey.mengbot.com.cn）
  /health/liveliness → 200 "I'm alive!"      （隧道→腾讯 4000）
  /admin/            → 200                   （隧道→腾讯 4100）
  /admin/api/keys    → {"keys":[{alias, spendCny:0.000663, budgetCny:30, models:[…5]}]}
```

注意两点：Caddy 服务跑在容器里，隧道必须绑 **172.18.0.1**（edge 网的网关）而不是 127.0.0.1；
另外 `caddy reload` 在这台机上偶尔不生效（live 配置还是旧 upstream），改完用
`docker compose restart edge` 才稳（约 2 秒闪断）。

**要做的一步**：把 `apikey.mengbot.com.cn` 的 A 记录指回 **<hk-edge-ip>**（香港）。DNS 生效后香港 Caddy 自动签证书，`https://apikey.mengbot.com.cn` 与 `/admin/` 同时可用；腾讯那台只做算力，不再直接对外。

要长期走腾讯直连，就得给该域名办 **ICP 备案**（周期以管局为准），否则 443 会一直被拦。

## 13. 切换到 gpt-load（2026-11-21，业主决定全面替换）

数据面已从 LiteLLM 换成 [tbphp/gpt-load](https://github.com/tbphp/gpt-load) 2.x，容器在腾讯机 `/opt/aggregate/gpt-load`，详见 `deploy/aggregate/gpt-load/README.md`。

- 端口：只监听 `127.0.0.1:3001`；控制台在 `/`，管理 API 在 `/api/*`，数据面在 `/v1/*`
- 边缘：香港 Caddy 的 `apikey.mengbot.com.cn` 已改成**全部路径**反代到隧道（`172.18.0.1:14000 → 腾讯 127.0.0.1:3001`），原来的 `/admin` 分流已去掉
- 管理密钥：`docker compose -f /opt/aggregate/gpt-load/docker-compose.yml exec -T gpt-load cat /app/data/auth.key`
- 已建：渠道 `openai_compatible`（TokenHub，hy4）、组 `tokenhub`(id=1)、AccessKey `mengbot-smoke`
- 实测：`/health` 200；`/v1/chat/completions` 用 AccessKey 200，hy4 真实回答
- LiteLLM 栈（`/opt/aggregate/litellm`）保留但不接流量，作为回滚；确认稳定后再 `docker compose down`

**待改造**：原「云端发钥匙 + ¥ 预算」链（`server/pay/aggregate-keys.ts`、`aggregate-routes.ts`、`/admin` 后台、`keys.mjs`）都是按 LiteLLM 的 `/key/generate` 写的，gpt-load 无等价接口；要落 B 模式需改成 gpt-load 的 `/api/access-keys`（含 `cost_limit_rules` 映射人民币额度）。

## 8. 故障速查

| 现象 | 先看 | 处理 |
|---|---|---|
| healthcheck 不绿 | `docker compose logs`；`docker compose ps` | 缺 env / 端口占用 / 镜像拉不到 |
| 401 且文案是厂商的 | 该厂商 Key 是否填对/过期 | 换 Key；`.env` 改完 `up -d` 生效 |
| 某家 429 | 该模型 `rpm` 与厂商配额 | 下调 rpm 或让它走 fallback |
| 全部超时 | 机器带宽/出网 | 看安全组与 DNS；国内节点别走代理 |
| 模型列表为空 | `config.yaml` 缩进/YAML 解析 | `docker compose config` 先校验 |
