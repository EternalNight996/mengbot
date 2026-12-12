# 独立发钥匙后台（B 模式）

不经过 MengBot 账号：自己建客户、发钥匙、充值、撤销。跑在网关同一台机器上，Caddy 把
`https://apikey.mengbot.com.cn/admin/` 反代到这里（宿主 `172.17.0.1:4100`，不是公网端口）。

## 它怎么工作

- 钥匙值 = `HMAC(KEY_SECRET, alias)`，服务端**不存明文**；充值、撤销、查用量都靠重算；
- 客户元数据（名称/邮箱/撤销状态）落 `ledger.json`；用量仍以 LiteLLM 的 Postgres 为准；
- 额度按**人民币**填写，服务端用 `MB_USD_CNY`（默认 7.2）折成网关的美元 `max_budget`。

## 接口

```
GET  /                     管理页
GET  /api/keys             列表（已用/额度，人民币）
POST /api/keys             { alias,name,email,budgetCny,days } → 钥匙只返回一次
POST /api/keys/:alias/topup { cny }      追加额度
POST /api/keys/:alias/revoke             立即失效
GET  /health
```

鉴权：请求头 `x-admin-token: <ADMIN_TOKEN>`。

## 验收过的行为（2026-11-21）

```
create 200 → 额度 ¥10，key=sk-mb-…
chat   200 → 真实混元内容
list        → spendCny / budgetCny 正常
topup  200 → ¥15
revoke 200 → 该 key 再调用 401 token_not_found_in_db
```

## 部署

```bash
sudo mkdir -p /opt/aggregate/admin && sudo cp server.mjs page.html .env /opt/aggregate/admin/
sudo tee /etc/systemd/system/agg-admin.service < agg-admin.service
sudo systemctl enable --now agg-admin
```

Caddy（同机 compose 里的 caddy）：

```caddyfile
handle_path /admin* {
	reverse_proxy 172.17.0.1:4100
}
```

## 注意

- `KEY_SECRET` 换掉 = 所有已发钥匙失效（值重算变了）；
- 管理令牌只放服务端 `.env`，页面里存在浏览器 localStorage；
- 充值只改网关的 `max_budget`，不产生账单；对客户开票/对账需要另记账（ledger 里已留时间戳）。
