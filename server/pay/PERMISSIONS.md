# 权限架构（pay / 云端账号 / 管理后台）

## 1. 主体（谁在请求）

| 主体 | 载体 | 鉴权 | 能访问 |
|---|---|---|---|
| 普通用户 | 浏览器 Cookie/Bearer `mbs_` | `user_sessions`（30 天，可撤销） | 自己的账号、订单、订阅；公开市场只读 |
| 桌面端 | `device_tokens`（30 天，可撤销） | 设备令牌 | 自己的云会话、订阅状态 |
| API 调用方 | `api_tokens`（scope: client/admin） | Bearer 令牌 | `/api/v1`；admin scope 才可管理类接口 |
| 管理员 | 签名 Cookie `pay_admin` | HMAC + `admin_users.session_version` | 管理后台，按角色授权 |
| 应急超管 | 同上，邮箱留空 | `PAY_ADMIN_PASSWORD` | 全部 |

## 2. 管理员角色（Casbin RBAC）

策略在 `server/pay/permissions.ts`，随代码评审；角色持有者在 `admin_users` 表。

| 资源 | super_admin | ops 运营 | support 客服 |
|---|---|---|---|
| orders | 读+写 | 读 | 读 |
| users | 读+写 | 读 | 读+写 |
| market | 读+写 | 读+写 | 读 |
| leads（官网线索） | 读+写 | 读 | 读+写 |
| site（官网设置） | 读+写 | 读 | 读 |
| settings | 读+写 | — | — |
| tokens | 读+写 | 读+写 | — |
| audit | 读+写 | 读 | 读 |
| admins | 读+写 | — | — |

- 读写分离：`GET` 映射 read，其余映射 write；拒绝退款给客服、改价/改市场给客服、改服务器设置给运营。
- 新增路由必须在 `adminPermissionFor()` 里映射资源，否则默认 `settings.write`（只有超管）。

## 3. 会话与即时撤销

- 登录成功签发 `pay_admin` Cookie：`base64url({exp, role, email, sub, version}) + HMAC`。
- 每个 `/api/admin/*` 请求在进 handler 前：
  1. 验签；
  2. 按 `sub` 读 `admin_users`，检查 `disabled` 与 `session_version`。
- 改角色 / 禁用 / 重置密码都会 `session_version = session_version + 1`，该管理员已登录的会话下一次请求即失效。
- 轮换 `PAY_ADMIN_SECRET` 让所有会话（含应急超管）立即失效。

## 4. 数据边界

- 用户接口只按 `user_sessions.user_id` 或订单归属查询，不接受客户端传入别人的 id。
- 管理端 `/api/admin/*` 统一在入口做角色校验；handler 只处理业务。
- 桌面端 `/api/cloud/desktop/*` 由设备令牌确认设备身份，再转 Cloud Admin。
- 公开市场 `/api/v1/market/*` 只读，写操作按 IP 限流。

## 5. 审计

`admin_audit` 记录 `actor`（管理员邮箱或 env-super）、action、target、detail（含 actorId）、IP。
登录、创建/改角色/禁用/重置管理员、禁用用户、市场变更都会留痕；审计页支持客服只读。

## 6. 界面

- 登录后 `GET /api/admin/session` 返回 `role` 与 `permissions`（资源 → 读/写）；
- 左侧菜单由权限目录生成，不维护第二套角色表；
- 「管理员」页：超管增删角色、重置密码，并查看只读的角色权限矩阵（`GET /api/admin/roles`）。

## 7. 测试

`server/pay/pay.test.ts` 覆盖：
- 角色矩阵（客服不能退款/改设置/管管理员；运营不能改设置；超管全开）；
- 路由 → 资源映射；
- 会话签名载荷（role/sub/version）与篡改拒绝。

生产验证脚本另测：客服 403 settings/admins/refund、200 users；禁用用户同时撤销 device_tokens。
