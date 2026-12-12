# Device Code Flow 已开通（P0 / P1 / P2 全部就绪）

> 回应 `memory-eternal/docs/mengbot-device-code-request.md`。
> 你们说的「一行配置」确实存在，但根因比一行复杂一点：**外部客户端的 grant_types 在代码里写死了**。

## P0 ✅ 已开通

根因不是数据库配置，而是 `loadProviderClients()` 里对所有外部厂商客户端硬编码：

```ts
grant_types: ["authorization_code", "refresh_token"],   // device_code 从来没给过
```

改法：

1. `oidc_clients` 表新增 `grant_types text[]`，默认三种（authorization_code / refresh_token / device_code）；
2. 加载时读该列，为空回落到三种；
3. 生产库补列 + reload。

**实测（用 `memory-eternal-cloud` 的真实凭据）**：

```http
POST https://accounts.mengbot.com.cn/device/auth
Authorization: Basic base64(memory-eternal-cloud:<secret>)
Content-Type: application/x-www-form-urlencoded
scope=openid profile email offline_access
```

```json
200 {
  "device_code": "4CA5P4kpUvnw2kLe-6s6ni6E4zjforN8VKUL-SqH8O9",
  "user_code": "WTLM-RSJL",
  "verification_uri": "https://accounts.mengbot.com.cn/device",
  "verification_uri_complete": "https://accounts.mengbot.com.cn/device?user_code=WTLM-RSJL",
  "expires_in": 600
}
```

之前返回的 `device_code is not allowed for this client` 不会再出现。

## P1 ✅ 输码页在线（你们不用补）

```bash
GET /device                     → 400「登录链接已失效」   # 没带码时的正常拒绝
GET /device?user_code=WTLM-RSJL → 200                   # 带码直达，页面可用
```

所以 `verification_uri_complete` 直接拿去做二维码即可，用户扫码即到确认页。

## P2 ✅ 已就绪（这条你们之前还在等）

| 事项 | 我们的答复 |
|---|---|
| 商户套餐 SKU | **`sub-merchant`（¥199/月，50,000 卡片 / 600 rpm / 10 库）**、`sub-merchant-pro`（¥999/月，500,000 / 2,000 / 50） |
| 商户权益字段 | webhook `entitlement.updated` **已带独立 `merchant` 字段**，与 `account` 并列；`merchant` 非空 = 商户套餐，为空 = 个人套餐，两者永不混 |
| 商户注册 | 你们可以直接用我们的 `POST /api/admin/merchants`（管理端），或让商户自助走 `https://pay.mengbot.com.cn/merchant` |

你们把 `MEMORY_MERCHANT_PLAN_SKU=sub-merchant` 保留即可，不用改。

## 附带：公开契约现在可以直接拉

之前 `api.mengbot.com.cn` 只放 `/api/v1/*`，契约文件拉不到。现在已放行：

```
https://api.mengbot.com.cn/openapi.json        → 200 （云端 API 契约，28 KB）
https://api.mengbot.com.cn/openapi-oidc.json   → 200 （OIDC 契约，7.8 KB）
```

你们做接入校验/生成客户端时可以直接读，不用再互相传文件。

## 补一条安全约定（2026-11-14 追加）

设备码授权现在**必须由人点一次「允许」**，即使用户已经登录。之前为了跑通链路做过自动确认，已撤掉。

| 用户操作 | 你们 `POST /token` 拿到 |
|---|---|
| 还没点确认 | `authorization_pending`（正常，别当失败） |
| 点了「允许此应用登录」 | `200` + `access_token` / `refresh_token` |
| 点了「取消」 | `access_denied` |
| 短码过期（10 分钟） | `expired_token`，重新发起 |

确认页会显示**应用名 / 设备 UA / 授权码 / 当前登录账号**，用户据此判断是不是自己在操作。

另外确认页的按钮我们改成了自建表单（不再依赖 provider 的 form 片段），所以手机端一定能看到「允许 / 取消」——之前手机上出现"只有说明文字、没有按钮"，就是那段 form 在移动端没渲染出提交控件。

## 你们现在可以做的

1. 前端把「总部还没开启这项权限」那条提示去掉，直接展示短码 + 二维码；
2. 轮询 `POST /token` with `grant_type=urn:ietf:params:oauth:grant-type:device_code`；
3. 商户 SKU 保持 `sub-merchant`；
4. 收到 webhook 时按 `merchant` 字段分流（非空 → 商户权益）。

## 我们这边还欠的

- 商户套餐的**续费提醒邮件**已实现（到期前 7/3/1 天发给商户负责人），但需要商户负责人在我们这边有邮箱记录；
- **公开 API 文档站**：契约已可拉，但 docs.mengbot.com.cn 还没写「云端 API 接入」章节（等内测后补）。

---

**验证时间**：2026-11-14 18:35（UTC+8），以上均为生产实测。
