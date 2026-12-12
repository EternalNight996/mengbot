# 统一登录与账号体系设计（Cloud / Admin / Analytics / Desktop）

结论：方向是对的——**一个 Cloud 账号通行所有端**；但实现不要“检测 cloud token 后复制一个 admin token”，而要用标准 **OIDC/OAuth2**：Cloud 做唯一身份提供方（IdP），admin/analytics 作为客户端，各自建本地会话，权限各自映射。

## 1. 你的方案里需要修正的点

| 你的想法 | 问题 | 建议 |
|---|---|---|
| admin 检测到 cloud token 后创建 admin token 存储 | 自定义令牌复制，容易权限放大、无法撤销、审计困难 | OIDC authorization code + PKCE，admin 换自己的会话 |
| 一个账号全通行 | 认证可以统一，授权不能自动全给 | 认证统一；admin/analytics 各自 RBAC |
| admin 不能创建账号，引导去 cloud | 正确 | 但要有“邀请 + 分配角色”流程，不能建影子账号 |
| analytics 也检测 cloud token 登录 | Umami 自托管没有成熟 OIDC | 不建议把 Umami 登录暴露给用户；用管理端“行为分析”或网关 |
| analytics/cloud/admin 独立账号 + 互相 OAuth2 | 会变成多套身份、互相授权，维护爆炸 | 只保留一个 IdP，其他都是客户端 |

## 2. 目标架构

~~~text
Cloud IdP（accounts.mengbot.com.cn）
  users / credentials / sessions / clients / consents / audit
  OIDC: authorize, token, userinfo, logout
        │
        ├── admin.mengbot.com.cn      OIDC 客户端 + 本地会话 + RBAC
        ├── analytics（管理端页面）    OIDC 客户端；Umami 仅后台
        ├── market.mengbot.com.cn     可选 OIDC 客户端
        └── desktop                    Device Code + 系统钥匙串
~~~

Cloud 是唯一账号库；admin/analytics 不再有独立密码，只有“本地会话 + 角色”。

## 3. 自动检测与授权登录流程（admin）

1. 打开 admin，没有 admin 会话。
2. 前端发起静默 OIDC：
   /oauth/authorize?client_id=admin&redirect_uri=...&scope=openid profile email&state=...&code_challenge=...&prompt=none
3. IdP 检查自己的 SSO 会话：
   - 有：返回 code 或 consent_required；
   - 无：返回 login_required。
4. 有 SSO 会话时，admin 显示：
   “检测到 Cloud 账号 xxx，是否授权登录管理端？”
   用户必须点“授权”，不能自动登录。
5. 授权后回调带 code；admin 后端用 code + PKCE 换 ID Token/Access Token，校验签名、aud、nonce、email_verified。
6. admin 创建自己的 HttpOnly 会话，记录 sub/email；按 admin_memberships 映射角色。
7. 没有 admin 角色时显示“无管理权限，请联系管理员”，不自动成为超管。
8. 无 SSO 会话时跳 Cloud 登录/注册，完成后回 admin。

关键：**cloud token 不进 admin 的浏览器存储，也不复制成第二个长期 token**。admin 只保存自己的会话 cookie。

## 4. analytics 怎么处理

Umami 自托管当前没有成熟的 OIDC 登录（官方文档未见 SSO 配置；按无 OIDC 处理）。三条路：

### 推荐 A：不让用户登录 Umami

- Umami 只做后端；
- 用户统一走管理端“行为分析”页面（已实现）；
- Umami 仪表盘只给运维，放在 VPN/IP 白名单后，保留独立强密码；
- 用户侧只有一个 Cloud 登录。

### B：Umami 前面加认证网关

- oauth2-proxy / Authentik forward-auth 挡住 analytics 域名；
- 但 Umami 自己仍会弹登录页，做不到真正 SSO；
- 需要 patch Umami 或接受“网关登录 + Umami 再登录”，体验差。

### C：换支持 OIDC 的可视化

- Metabase / Grafana / Superset 都支持 OIDC；
- 直接连 Umami 的 PostgreSQL 只读账号做报表；
- 代价是另建仪表盘。

结论：**短期用 A，长期需要自助报表再评估 C；不建议为了 Umami 造独立账号体系。**

## 5. 桌面端

- Device Code 流程：客户端请求 device_code，浏览器打开 Cloud 授权页；
- 浏览器已有 SSO 会话时，直接显示“授权这台电脑登录”；
- 客户端拿 access/refresh，refresh 放系统钥匙串；
- 不再走 admin 的账号密码。

## 6. 令牌与会话

| 端 | 令牌 | 存储 |
|---|---|---|
| Cloud 浏览器 | SSO 会话 Cookie（HttpOnly, Secure, SameSite=Lax） | 浏览器 |
| admin | 本地会话 Cookie（opaque，服务端存） | 浏览器 |
| analytics（如保留） | 同上或网关 Cookie | 浏览器 |
| desktop | access 15m + refresh 30d 轮换 | 系统钥匙串 |
| 服务间 | client credentials | 服务端 env |

- Access Token 用 JWT，带 iss/aud/sub/exp/jti/scope；
- ID Token 用于登录，不用于调 API；
- PKCE S256、state、nonce、精确 redirect_uri、code 60 秒；
- 所有会话可撤销；角色变更/禁用账号立即失效。

## 7. 权限模型

认证统一，授权分开：

- Cloud：user / staff / admin 只是身份标签，不直接等于 admin 权限；
- admin_memberships：sub -> super_admin / ops / support；
- analytics：analytics:viewer / analytics:admin；
- 首个 super_admin 用 CLI/env 引导，不能靠“第一个登录的人”自动获得；
- admin 只能邀请已存在的 Cloud 账号并分配角色，不能创建密码；
- Cloud 禁用/删除账号 -> webhook 或 introspection -> admin/analytics 会话撤销。

## 8. 账号迁移

1. 统一 Cloud 身份库：把 pay users 与 control-plane better-auth 合并到一套 PostgreSQL；
2. 给 admin_users 增加 cloud_sub 字段，按邮箱匹配；
3. 迁移期保留 admin 本地密码作为 break-glass，仅 super_admin；
4. 所有用户首次用 Cloud 登录后，删除本地密码；
5. Umami 用户不再作为登录账号，保留一个运维账号/VPN。

## 9. 推荐 IdP 选型

| 方案 | 结论 |
|---|---|
| 现有 better-auth + OIDC Provider 插件 | 复用现有账号，改造成本低，推荐优先评估 |
| Authentik | 自托管、OIDC/LDAP/UI 完整，运维多一个服务 |
| Keycloak | 企业级、重，适合大规模/复杂联邦 |
| 自研 OAuth2 | 不推荐，安全细节太多 |

## 10. 安全清单

- 授权页必须显式确认，不能静默自动登录；
- 防登录 CSRF：state + SameSite + 一次性 code；
- 防账号枚举：统一提示；
- 邮箱变更必须重新验证；admin 角色变更要二次确认/审计；
- 管理端建议强制 MFA；
- 不在 URL、localStorage 放 token；
- 全局登出 + 单端登出；
- 审计：登录、授权、角色变更、失败尝试；
- 限流/锁定；异常 IP 提醒；
- 定期轮换 client secret / signing key。

## 11. 落地顺序

1. Cloud 身份库合并（1–2 周）；
2. OIDC Provider + admin 客户端 + 静默检测/授权页（1 周）；
3. admin 角色映射与迁移（3–5 天）；
4. 管理端行为分析替代 Umami 登录（已完成大半，1–2 天）；
5. desktop device code 接 Cloud SSO（3–5 天）；
6. 下线本地密码、清理会话、文档（2–3 天）。

## 12. 需要你拍板

1. IdP 用现有 better-auth，还是 Authentik/Keycloak？
2. Umami 是否直接隐藏登录、只保留管理端行为分析？
3. admin 角色跟 Cloud 分组走，还是继续存 admin_memberships？
4. 旧 admin/analytics 账号是否保留 break-glass，保留多久？
