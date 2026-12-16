> 说明：本文中 `<hk-edge-ip>` 为地址占位符，实际地址见私有运维手册。

# 远程访问架构：让每个用户连自己的电脑

> 目标：内测用户登录自己的账号 → 手机连到**他自己的电脑**，不占用发起者的机器和带宽。

## 一、先看三条硬约束（实测）

| 项 | 实测值 | 含义 |
|---|---|---|
| 服务器上行 | **63 KB/s ≈ 0.5 Mbps** | 任何"数据经服务器中转"的方案都会立刻堵死 |
| 服务器下行 | 973 KB/s ≈ 7.8 Mbps | 只在发静态文件时有用 |
| DNS 托管 | 百度云 `ns1/ns2.bdydns.cn`，所有子域指向 `<hk-edge-ip>` | 没有 Cloudflare 的接管权 |
| 磁盘 | 40 G，已用 90%（清理后 4.1 G 可用） | 放静态文件够，放数据不够 |

**第一条是关键**：60 多个用户同时聊天，每人 200 Kbps 上行就需要 12 Mbps，这台机器给出的是 0.5 Mbps。
所以「服务器中转数据」在这台机器上不是优化问题，是物理不可能。

## 二、三个方案

### A. 信令 + Cloudflare 命名隧道（推荐）

```
服务器（0.5 Mbps 足够）        用户电脑                用户手机
  · 账号登录                   cloudflared 命名隧道      · 登录后取到自己的隧道地址
  · 设备注册（存映射）    ◀──── 注册一次               · 直连 u-xxxx.mengbot.com.cn
  · GET /api/devices/me  ────▶ 返回隧道地址 ─────────▶ 经 CF 边缘，不走服务器
```

| 项 | 值 |
|---|---|
| 服务器带宽消耗 | 每用户登录时几百字节，可忽略 |
| 数据面 | 手机 ↔ Cloudflare ↔ 用户电脑，**服务器不参与** |
| 成本 | Cloudflare Tunnel 免费，不限流量 |
| 工作量 | 2–3 天 |
| 前置条件 | **域名 DNS 要托管到 Cloudflare**（现在是百度云） |

### B. 自建反向代理中继 + 扩带宽

```
用户电脑 ──WSS 长连──▶ 服务器 relay ◀──HTTPS/WS── 用户手机
                        （所有数据经此）
```

| 项 | 值 |
|---|---|
| 服务器带宽 | 20 用户 ≈ 4 Mbps；50 用户 ≈ 10 Mbps |
| 百度云 10 Mbps 费用 | **约 250–300 元/月**（按固定带宽计费） |
| 工作量 | 2–3 周（WebSocket 多路复用 + 按 accountId 路由 + 限流） |
| 优点 | 域名统一、可审计、不依赖第三方 |
| 缺点 | 带宽是持续成本，用户越多越贵；单点故障 |

### C. 用户自己开隧道（frp / quick tunnel）

| 项 | 值 |
||---|---|
| 成本 | 0 |
| 工作量 | 1 周 |
| 缺点 | 地址会变（quick tunnel）；或用户要自己配 frpc（门槛高） |

## 三、推荐：A，理由

1. **服务器只做信令**，0.5 Mbps 绰绰有余，不用扩带宽、不用花钱
2. **数据面免费且无限**：Cloudflare 承担全部流量，包括 WebSocket
3. **符合产品定位**：数据始终只在自己的电脑上，服务器连"看"的机会都没有
4. **可平滑降级**：以后想自建 relay，只需把"隧道地址"换成"中继地址"，前端不用改

## 四、A 的落地步骤

### 阶段 0：DNS 迁移（半天，不可省）

Cloudflare Tunnel 的 CNAME 目标是 `
<UUID>.cfargotunnel.com`，这个目标只在 CF 托管 DNS 时才能正确解析——
外部 DNS 加这条 CNAME 会因证书校验失败而不可用。所以必须把 `mengbot.com.cn` 的 NS 改到 CF。

- 在 Cloudflare 添加站点，拿到两个 NS
- 到域名注册商（或百度云域名控制台）改 NS
- **备案不受影响**：ICP 备案看的是服务器归属，不看 DNS 托管商
- 风险：全国 DNS 生效 1–24 小时；期间旧解析继续工作（TTL 到期前）
- 回滚：把 NS 改回 `ns1/ns2.bdydns.cn`

### 阶段 1：桌面端一键开隧道（1–2 天）

`设置 → 远程访问` 加一个开关，勾上后：

1. 调 `cloudflared tunnel create mengbot-<accountId>`（首次）
2. `cloudflared tunnel route dns mengbot-<accountId> u-<accountId>.mengbot.com.cn`
3. `cloudflared tunnel run --url http://127.0.0.1:8810`
4. 向服务器注册：`POST /api/devices { host: "u-1234.mengbot.com.cn" }`
5. 界面显示二维码（复用现有 `mengbot://pair?...` 深链）

仓库里已有 `dist-native/cloudflared/win32-x64/cloudflared.exe`，不用新下载二进制。

### 阶段 2：服务器两张表 + 两个接口（半天）

```sql
-- 账号与设备的对应关系
CREATE TABLE device_bindings (
  account_id   TEXT PRIMARY KEY,
  tunnel_host  TEXT NOT NULL,
  last_seen_at INTEGER NOT NULL,
  created_at   INTEGER NOT NULL
);
```

```
POST /api/devices        （桌面端，带账号 token）  → 写入/更新映射
GET  /api/devices/me     （手机，带账号 token）    → 返回 { host, online }
DELETE /api/devices/me   （用户主动解绑）
```

在线判断：桌面端每 60 秒心跳一次；超过 5 分钟没心跳标记 `offline`。

### 阶段 3：手机端取地址（半天）

Web 端登录后：

```ts
const { host, online } = await fetch("/api/devices/me").then(r => r.json());
if (!online) return <Guide>请先在电脑上打开 MengBot 并开启外网访问</Guide>;
location.href = `https://${host}/`;   // 或直接 fetch 到该地址
```

## 五、如果 A 走不通（DNS 不能迁）

退到 B，但要接受两件事：

1. **升带宽**：百度云 10 Mbps 约 250–300 元/月，且是持续的
2. **写 relay**：2–3 周，核心是一个按 accountId 路由的 WebSocket 多路复用网关

中间还有一条捷径：**A + B 混合**——
DNS 不迁也能用 CF：让用户电脑连到**你自己的 relay**（0.5 Mbps 只跑信令），
relay 再把数据转给 CF Tunnel。但这样 CF 也要域名，绕回原点。所以不推荐。

## 六、决策清单

| 问题 | 选 A 就答 | 选 B 就答 |
|---|---|---|
| 域名能改 NS 到 Cloudflare 吗 | 能 → 走 A | 不能 → 走 B |
| 愿意每月多花 250–300 元吗 | 不需要 | 需要 |
| 能等 2–3 周开发吗 | 不用（2–3 天） | 要 |
| 数据是否必须经自己的服务器 | 不需要 | 需要（审计/合规） |

---

写完这份文档时服务器上的实测状态：`app.mengbot.com.cn` 站点正常（200），
隧道版 Web Clip 已可安装，磁盘 90%。