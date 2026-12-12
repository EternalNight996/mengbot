# 多端访问云端 API：Token 与静态资源模型

对象：桌面客户端、Cloud runtime（云端）、管理端、市场站（可选用户）。
目标：所有端只通过一个云端 API 完成鉴权、拿 token、拿资源清单；静态字节走 CDN/对象存储，不挤在 API 里。

## 1. 先分清四种“客户端”

| 端 | 信任级别 | 拿 token 的方式 | token 放哪 |
|---|---|---|---|
| 桌面客户端 | 用户设备，可能被逆向 | OAuth Device Code（浏览器授权） | Electron 主进程 safeStorage，渲染层永远拿不到 |
| Cloud runtime | 服务端，受控 | Client Credentials（service token） | 服务端内存/密钥管理，短 TTL |
| 管理端 | 浏览器，高权限 | 登录会话 Cookie（HttpOnly）+ CSRF | 浏览器 Cookie，不落 localStorage |
| 市场站 | 公网匿名 | 不需要 token；登录用户才拿用户 token | 匿名只读；用户操作可用 Cookie/Bearer |

**不要四种端共用一种长期令牌。** 信任边界不同，令牌类型、TTL、存储位置都必须不同。

## 2. 统一 token 服务

一个 issuer（cloud-api），三种 grant：

### 2.1 Device Code（桌面端）

~~~text
POST /oauth/device_authorization   client_id=desktop
  -> device_code, user_code, verification_uri, interval
浏览器打开 verification_uri，登录并 approve
POST /oauth/token grant_type=urn:ietf:params:oauth:grant-type:device_code
  -> access_token(15m JWT), refresh_token(30d, rotating)
POST /oauth/token grant_type=refresh_token
  -> 新 access + 新 refresh（旧的立即失效）
~~~

- access token 只放主进程内存；refresh token 用系统钥匙串；
- 渲染层通过 IPC 调主进程，不接触令牌；
- 设备撤销：identity.devices revoked -> refresh 失效，access 到期自然失效。

### 2.2 Client Credentials（Cloud runtime / 内部服务）

~~~text
POST /oauth/token grant_type=client_credentials
  client_id=cloud-runtime, client_secret=...
  -> access_token(5–15m, scope=cloud:instances identity:read entitlement:read)
~~~

- 不进浏览器、不进用户设备；
- 滚动密钥，按服务分配 scope；
- 调用方缓存到过期前 1 分钟。

### 2.3 管理端会话

- 浏览器登录（邮箱 OTP/密码）后签发 HttpOnly、Secure、SameSite=Strict 的会话 Cookie；
- 管理端写操作加 CSRF token（双提交或 header）；
- 会话 12 小时，可撤销；管理员角色走 RBAC scope；
- 不把 access token 放 localStorage。

### 2.4 外部 API 调用方（可选）

- 现有 api_tokens 保留，改成短 TTL + refresh 或至少可轮换；
- scope 明确：market:read、orders:read、admin:orders；
- 绑定创建者、最后使用时间、可撤销。

## 3. Token 设计

- JWT：iss、sub、aud、scope、exp、jti、client_id；
- audience 分离：api / admin / cloud；不同端不能混用；
- scope 示例：
  - desktop: market:read、orders:write、devices:self、cloud:session
  - cloud-runtime: identity:read、entitlement:read、cloud:instances
  - admin-ui: admin:users、admin:orders、admin:market（由角色再收窄）
- refresh token 只存哈希；轮换时检测重放；
- 撤销：refresh 表 + devices 表；access 不查库，靠短 TTL。

## 4. 静态资源：API 只发清单和签名，不发字节

原则：

1. 公开资源（市场目录、技能包、团队包、安装包）：CDN/对象存储直出，immutable 缓存；
2. 受权益控制资源（付费团队包、云端安装物）：API 校验 entitlement 后返回**短时签名 URL**（5–10 分钟）；
3. API 只返回 manifest：

~~~json
{
  "resources": [
    { "kind": "teams", "url": "https://cdn.../catalog.json", "format": "mengbot.catalog", "files": "https://cdn.../files" },
    { "kind": "package", "url": "https://cdn.../signed/...", "expiresAt": 1797000000000 }
  ]
}
~~~

4. 客户端拿到清单后自己下载，支持断点/重试/CDN 缓存；
5. 不要让所有客户端把 API 当文件服务器（当前 /files/* 和 market /files 双份镜像就是这个问题）。

## 5. 各端调用流程

### 桌面端

1. device code -> 浏览器 approve -> token；
2. GET /v1/market/resources 拿清单；
3. 公开文件 CDN 直下；付费文件先 GET /v1/entitlement 再要签名 URL；
4. 调 /v1/orders、/v1/cloud/* 时带 Bearer access token；
5. 401 -> refresh；refresh 失败 -> 重新 device code。

### Cloud runtime

1. client_credentials 拿 service token；
2. 调 /v1/identity/introspect 校验用户会话；
3. 调 /v1/entitlement 取用户套餐；
4. 不直连数据库，不签发用户令牌。

### 管理端

1. 浏览器会话 Cookie；
2. 调 /v1/admin/*，CSRF header；
3. 管理端静态资源由 CDN 提供，API 只做数据；
4. 角色变更立即失效会话（session_version）。

### 市场站

1. 匿名：公开 manifest + CDN；
2. 登录用户：Cookie/Bearer 仅用于点赞/安装计数；
3. 不暴露 API token。

## 6. 共享调用库怎么切

| 层 | 共享 | 不共享 |
|---|---|---|
| 类型/契约 | OpenAPI + 生成类型 | — |
| 浏览器客户端 | token 刷新、错误、401、CSRF | — |
| Electron | 只共享类型 | 传输层（安全约束） |
| Cloud runtime | 只共享类型 | service token 管理 |

## 7. 落地顺序

1. 统一 issuer 与 scope（identity + token 端点）；
2. 桌面端从长期 omc_ 令牌迁到 access+refresh；
3. Cloud runtime 改 service token；
4. 静态资源改为 manifest + CDN/签名 URL；
5. 管理端加 CSRF、会话撤销联动；
6. 各端接共享浏览器客户端/类型；
7. 审计与轮换。

## 8. 现状差距

- 桌面端是 30 天固定 device token，没有 refresh/轮换；
- 管理端是签名 Cookie，无独立 CSRF token（SameSite=Strict 兜底）；
- API 令牌是长期静态 token；
- 静态文件由 API 镜像一份、market 再一份，没有 CDN/签名；
- 没有统一 issuer/audience/scope。

## 9. 结论

- 多端都应该只调一个云端 API 拿 token、拿清单、拿权限；
- 但 token 类型要按端分开：device code、client credentials、会话 Cookie；
- 静态资源 API 只发清单/签名，字节走 CDN；
- 共享的是契约和浏览器客户端，不是同一种令牌或同一个传输层。
