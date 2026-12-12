# MengBot 云端：第三方云桌面租用方案（重评估与最优解）

> 结论先说：**云桌面不在我们这里跑**。我们做的是「账号 + 订阅 + 权益 + 调度」，
> 实例生命周期交给第三方云桌面厂商（下称 provider）。我们的重资产只有一张 PostgreSQL 和一个 Node 进程。
> 本文回答三件事：现有页面怎么分、数据与状态怎么管、故障与退订怎么收尾。

## 1. 重新评估：云端到底是什么

| 层 | 谁来做 | 我们存什么 | 我们**不**存什么 |
| --- | --- | --- | --- |
| 账号 / 会话 | pay（已有） | users、user_sessions、email_codes | 密码明文、第三方凭据 |
| 计费 / 订阅 | pay（已有） | orders、由订单推导的 subscription | 余额、发票号（第三方开票另说） |
| 权益 | pay（已有） | entitlement（tier/caps/expiresAt） | 客户端自算的套餐 |
| 云桌面实例 | **provider** | 外部 id + 状态镜像 + expires_at | 镜像、磁盘、GPU、VNC 流量 |
| 接入 | 客户端 / 浏览器 | 一次性连接票据 | 长期 provider 账号密码 |

一句话：**我们卖的是「一段时间的云桌面使用权」，不是一台云主机。**

## 2. 页面边界（保留三块独立，并把边界写死）

上一轮合并已经把「账户 + 云端」并成一个中枢，剩下的三块独立面保持不动，理由不是怕重复，是**职责与信任边界不同**：

| 面 | 只负责 | 明确不做 | 会话 | 失败时的样子 |
| --- | --- | --- | --- | --- |
| `/account`（含 `/cloud` 别名） | 我有什么：方案、云桌面启停/连接、已授权设备、消息、订单**查看** | 不发起支付、不做设备码确认 | 必需（pay 会话） | 面板内报错 + 重试，不跳走 |
| `/cloud/desktop` | 设备码确认：官方图标、代码、账号、确认/取消、安全说明 | 不展示方案/订单/云桌面列表 | 必需（同一会话，未登录 302 回 /account?next=） | 码失效 → 明确说明，回桌面端重取 |
| `/subscribe`、`/unlock` | 选套餐、下单、支付回调落点 | 不做账户面板、不列设备 | 下单需要会话；**回调只认签名** | 支付失败/取消 → 页面内可恢复，不丢订单 |
| `/admin` | 运营：实例运维（重试/回收/对账）、订阅、审计 | 不给普通用户开任何入口 | 独立管理员鉴权（pay_admin + 权限位） | 商城/pay 不可达时明确标「不可达」，不吞错 |

落地规则（防止又一次「两块页面各写一遍」）：

1. **写入动作只有一处**：支付只在 `/subscribe|/unlock`，授权确认只在 `/cloud/desktop`，实例启停只在 `/account`（用户侧）与 `/admin`（运营侧）。
2. **读一致**：所有页面读同一批 API（`/api/auth/*`），不各自维护一份「当前方案」。
3. **会话一致**：三个面共用 `.mengbot.com.cn` 的 HttpOnly 会话；跨面一律 `?next=` 回跳，登录只发生一次。
4. **深链**：`/account?panel=devices|inbox|orders`、`/cloud/desktop?code=`、`/subscribe?sku=` 各自可直达。

## 3. 数据模型

```sql
create table if not exists cloud_desktops (
  id            text primary key,              -- cd_xxx（我们自己的 id）
  user_id       text not null,
  email         text not null,
  order_id      text unique,                   -- 触发开通的那笔订单：天然幂等键
  plan_sku      text not null,                 -- 买的是哪个订阅（决定规格/时长）
  provider      text not null,                 -- wuying / tencent / generic / mock
  external_id   text,                          -- 厂商实例 id
  status        text not null,                 -- pending|provisioning|ready|suspended|failed|released
  connect_url   text,                          -- 一次性连接地址（或 SSO 换取）
  region        text,
  expires_at    timestamptz,                   -- 跟随订阅 activeUntil
  grace_until   timestamptz,                   -- 到期后的宽限（默认 3 天）再停
  attempts      int not null default 0,
  last_error    text,
  meta          jsonb,                         -- 厂商返回的原始字段（不含密钥）
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists cloud_desktops_user on cloud_desktops (user_id);
create unique index if not exists cloud_desktops_external on cloud_desktops (provider, external_id) where external_id is not null;
```

设计取舍：

- **order_id 唯一**：支付回调可能重放，靠唯一键把「一单只开一台」变成数据库约束，而不是代码里的 if。
- **只存状态镜像**：真实状态永远以 provider 为准，本地 status 是缓存 + 用户可见文案；对账任务覆盖它。
- **不存连接密码**：connectUrl 由 provider 签发（或我们签一张 5 分钟票换 SSO），过期就重取。

## 4. 状态机

```
                 ┌─────────── retry（退避） ───────────┐
                 ▼                                     │
 (paid) → pending → provisioning → ready → suspended → released
             │            │           │         │
             └── failed ◄─┘           └─────────┘
                   │                 re-subscribe → provisioning（同一台复活）
                   └── retry ────────┘
```

| 事件 | 动作 | 用户看到 |
| --- | --- | --- |
| 订单支付成功（订阅） | 建 pending 行 → 调 provider.create | 「正在开通，通常 1-3 分钟」 |
| provider 返回成功 | 写 external_id/connectUrl → ready | 「运行中 · 剩余 X 天」+「打开桌面」 |
| provider 超时/5xx | failed + last_error，5 分钟内自动重试（最多 N 次） | 「开通失败」+「重试」+ 客服入口 |
| 订阅到期 | 到期日进 grace（默认 3 天），到期即 suspend | 「已停用，续费后恢复」 |
| 续费/升级 | 延长 expires_at；若 suspended 则 resume | 「已恢复运行」 |
| 宽限期结束仍未续 | destroy + released | 实例消失，页面不再展示 |
| 全额退款 | 立即 suspend → 7 天内 destroy | 明确告知回收时间 |

要点：**支付成功绝不等 provider**。开通是最终一致的副作用（跑在队列/定时器里），provider 挂了也不能让用户付了钱看到 500。

## 5. Provider 适配层（唯一对接点）

```ts
interface CloudDesktopProvider {
  name: string;
  create(input: { email: string; planSku: string; region?: string; idempotencyKey: string }):
    Promise<{ externalId: string; connectUrl?: string; status?: string; meta?: unknown }>;
  get(externalId: string): Promise<{ status: DesktopStatus; connectUrl?: string; meta?: unknown }>;
  suspend(externalId: string): Promise<void>;
  resume(externalId: string): Promise<void>;
  destroy(externalId: string): Promise<void>;
}
```

- 默认 `mock`（本地/预发可用，秒级 ready，零成本）。
- `generic`：REST + Bearer，字段映射放配置（`CLOUD_DESKTOP_API_BASE/TOKEN`），对接无影/腾讯云桌面时只换适配器，不动业务。
- **凭据只在服务端**；浏览器永远拿不到 provider token。
- 所有调用带 `idempotencyKey`（用 order_id），厂商没幂等就走本地唯一键兜底。

## 6. 故障、退款与滥用

| 场景 | 处理 |
| --- | --- |
| provider 全部不可用 | 订单照常成功；实例停在 pending，页脚提示「供应商维护中」；恢复后自动补齐 |
| 用户续费晚于宽限期 | 实例已回收；续费后重新开通一台（老磁盘不保证保留，文案要写清） |
| 退款 | 按退款比例：全额 → 立即停 + 7 天回收；部分 → 不回收，按剩余期结束 |
| 恶意占号 | 每账号实例数上限（默认 1，Max 2）、空闲 30 分钟自动关机策略交给 provider、重复开通走唯一键 |
| 多账号刷订阅 | 同一邮箱多实例上限 + 风控记录；退款黑名单 |

## 7. 与现有代码的落点

| 位置 | 改动 |
| --- | --- |
| `server/pay/cloud-desktop.ts`（新增） | provider 适配 + 状态机 + 开通/对账/回收 + 用户与运营 API 所需的纯逻辑 |
| `server/pay/server.ts` | `store.markPaid(...)` 的每条路径后挂 `afterOrderPaid`；建表；`/api/auth/cloud-desktops*`；`/api/admin/cloud-desktops*`；定时对账 |
| `server/pay/account.html` | 「云端电脑」面板：云桌面列表（状态/到期/打开/停止/重试）+ 原设备授权列表 |
| `server/pay/admin.html` | 运营表：实例、状态、到期、失败原因、重试/停用/回收、对账按钮 |
| 文档 | 本文 + `docs/pay/cloud-desktop-provider.md`（对接字段与回调约定） |

## 8. 分阶段

- **P0（本次）**：provider 适配（mock + generic）+ 表 + 支付成功开通 + 对账/到期回收 + 账户页展示与启停 + 运营 API。
- **P1**：运营面板（重试/回收/对账报表）、开通成功/失败邮件、宽限期提醒（7/3/1 天）。
- **P2**：多实例与加购、SSO 免密进桌面、按用量计费（闲置自动关机省成本）、与 device 授权联动（桌面端里直接打开云桌面）。

## 9. 待你拍板的三件事

1. **供应商**：无影 / 腾讯云桌面 / 华为云桌面 / 其它（决定适配器与成本模型；代码先用 generic + mock，不阻塞）。
2. **档位**：哪些订阅含云桌面（建议 Pro/Max 各 1 台，Merchant 按席位）；加购单价。
3. **宽限期**：默认 3 天暂停 + 7 天回收（数据不保留），要不要改成 7 + 30。


## 10. P0 已落地（2026-11-16）与实测

| 面 | 状态 | 证据 |
| --- | --- | --- |
| provider 适配（mock + generic） | 已实现 | `server/pay/cloud-desktop.ts`；generic 缺 base/token 自动回落 mock |
| 表 + 幂等 | 已建 | `cloud_desktops`，`order_id` 唯一键；线上已有表，0 行 |
| 支付成功开通 | 已挂 | 订阅订单 `markPaid` 的 6 条路径 + 后台「手动开通」都走 `afterOrderPaid` |
| 对账/到期 | 已挂 | 进程内 5 分钟定时：失败重试 → 同步 → 到期停用 → 超期释放 |
| 用户 API | 已上线 | `GET /api/auth/cloud-desktops`（未登录 401）、`POST .../:id/start|stop|reconnect` |
| 运营 API | 已上线 | `GET /api/admin/cloud-desktops`（无鉴权 403）、`POST .../:id/retry|suspend|resume|release` |
| 账户页 | 已上线 | 「云端电脑」面板列出实例（状态/到期/打开/停止/重试），空态指向订阅 |
| 单测 | 13 条 | `server/pay/cloud-desktop.test.ts`：幂等、失败重试、上限、启停、回收、对账窗口 |

**线上端到端（生产环境，mock provider，测完已清理）**：

```
后台给测试账号开 sub-pro            → {"ok":true,"orderId":"MBG…"}
3 秒后 /api/admin/cloud-desktops    → status=ready, provider=mock, external_id=mock-0001-…, expires_at=+30d
suspend / resume / retry / release  → 状态依次 suspended → ready → ready → released
清理：desktops=0 users=0 orders=0（测试行全部删除）
```

下一步（P1）：运营面板表（重试/回收/对账按钮）、开通成功/失败邮件、宽限期 7/3/1 天提醒。
