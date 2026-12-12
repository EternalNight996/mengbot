# OIDC 落地实现方案（Cloud 为 IdP，admin 为客户端）

决策：Cloud 账号库做唯一 IdP，admin/analytics/desktop 都是 OIDC 客户端；Umami UI 隐藏，只保留脚本与采集接口。

## 1. IdP 选型

推荐：panva/oidc-provider 嵌入 Cloud API。

- 直接复用现有 users 表、邮箱/密码/OTP；
- 不新建账号库，不迁移密码；
- Node 24 原生运行，MIT；
- 需要补 PostgreSQL adapter（code/token/session 持久化）。

备选：Authentik / Keycloak。成熟但多一个服务；密码哈希不兼容，用户需重置密码。

## 2. 拓扑

~~~text
accounts.mengbot.com.cn（Cloud API 内的 OIDC Provider）
  /oauth/authorize
  /oauth/token
  /oauth/userinfo
  /oauth/jwks
  /.well-known/openid-configuration
  /interaction/:uid       登录/授权页
  /session/end            全局登出

客户端：
  admin.mengbot.com.cn     client_id=admin
  analytics（管理端页面）  client_id=analytics（可选）
  desktop                  Device Code
~~~

## 3. 客户端注册

| client_id | 类型 | redirect_uri | scope |
|---|---|---|---|
| admin | confidential | https://admin.mengbot.com.cn/auth/callback | openid profile email |
| analytics | confidential | https://admin.mengbot.com.cn/analytics/callback | openid profile email analytics:read |
| desktop | public + device code | - | openid profile email offline_access |

## 4. 登录流程（admin）

1. 打开 admin，没有本地会话；
2. 重定向到 /oauth/authorize?client_id=admin&prompt=none&...&code_challenge=...；
3. IdP 有 SSO 会话：返回 code（已授权过）或跳到 /interaction 让用户确认；
4. 无 SSO 会话：显示 IdP 登录页（邮箱密码/OTP）；
5. 登录后回到 admin 回调；
6. admin 后端用 code + PKCE 换 token，校验 ID Token；
7. 按 email/sub 查 admin_memberships，创建 admin 本地会话；
8. 无角色 -> 403，引导联系管理员；不自动超管。

## 5. 自动检测的边界

- 只通过 prompt=none 检测 IdP 会话；
- 不读取其他域 Cookie，不复制 token；
- 检测到账号后必须由用户点“授权登录”；
- 登录 CSRF 用 state + PKCE + nonce；
- 退出：admin 本地会话 + IdP /session/end（可选全局）。

## 6. 数据模型

~~~sql
oidc_clients(client_id, secret_hash, redirect_uris, scopes, created_at)
oidc_grants(sub, client_id, scope, created_at, revoked_at)
oidc_sessions(id, sub, expires_at, data jsonb)
oidc_codes(id, client_id, sub, redirect_uri, scope, code_challenge, expires_at, consumed_at)
oidc_tokens(id, client_id, sub, kind, expires_at, revoked_at, data jsonb)
admin_memberships(sub, email, role, created_at)
~~~

- sub = users.id（UUID），稳定不变；
- email 变更不改 sub；
- 用户禁用 -> 撤销 sessions/tokens + admin 会话。

## 7. admin 改造

- 登录页只保留“使用 Cloud 账号登录”按钮 + break-glass 本地超管入口；
- /auth/callback 新增：code 换 token、校验、建会话；
- 现有 admin_users 按 email 迁移到 admin_memberships；
- 管理员不能创建账号，只能邀请已存在 Cloud 账号并分配角色；
- 角色仍由 Casbin 管，资源不变；
- 退出时同时清 admin cookie 和 IdP 会话（可选）。

## 8. Umami

- UI 已隐藏：仅 /script.js、/api/send、/api/batch 公开，其余 401（临时 ops basic auth）；
- 用户统一走 admin 行为分析页；
- Umami 不再作为账号体系；
- 后续若需自助报表，换 Metabase/Grafana OIDC，而不是给 Umami 造 OIDC。

## 9. 实施阶段

1. 安装 oidc-provider，增加 Postgres adapter（2–3 天）；
2. 实现 authorize/token/userinfo/jwks/discovery（3–4 天）；
3. 登录/授权 interaction 页面（2 天）；
4. admin 回调 + 会话 + 角色映射（2–3 天）；
5. 旧 admin 账号迁移 + break-glass（1–2 天）；
6. desktop device code 接 IdP（3–5 天）；
7. 安全测试：PKCE/state/nonce、重放、开放重定向、token 混淆（2 天）。

## 11. 密码保留策略（用户自选）

现有密码全部保留，不强制重置；由用户自己决定是否继续保留密码登录。

- users 增加 password_login_enabled boolean default true；
- 首次 OIDC 登录的授权页显示选择：
  - 保留密码登录（默认，兼容旧客户端）；
  - 仅使用 Cloud 授权（关闭密码登录，更安全）；
- 用户也可以在账号设置里随时切换；
- 关闭密码登录时：
  - 密码登录接口返回统一提示“请使用 Cloud 登录”，不暴露账号是否存在；
  - 撤销该账号已有的密码登录会话；
  - 重新开启需要邮箱验证码 + 设置新密码；
- 密码哈希不迁移、不强制改密；
- 管理员账号同样可选，但建议开启 MFA；
- 所有切换写审计。

## 12. 实现顺序补充

- Phase 1 增加 users.password_login_enabled；
- Phase 2 在 OIDC interaction 页显示“保留密码登录”选项；
- Phase 3 账号设置页增加开关；
- Phase 4 密码登录接口检查该开关。

## 10. 需要确认

1. IdP 域名用 accounts.mengbot.com.cn 吗？（当前 DNS 需要加 A 记录）
2. 现有 users 密码保留，还是强制重置？
3. admin 旧本地密码保留多久作为 break-glass？
4. analytics 是否只保留管理端页面，不再给 Umami 登录？
