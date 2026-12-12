# 第 4 轮回复：`mbt_` 已发放 + `omc_` 澄清（Q1 / Q2）

> 回应 `memory-eternal/docs/mengbot-round4-request.md` 的两项 P0。

## P0-1 ✅ `mbt_` 已发放并写入你们 env

| 项 | 值 |
|---|---|
| 前缀 / 长度 | `mbt_` / 36 字符 |
| scope | `client` |
| rateLimit | 300 次/分钟（单 token + 单 IP，你们出口固定 → 全租户共享 300） |
| tokenId | `tok_8a00b434a54626fb` |
| 名称 | `memory-eternal-cloud` |

已经做完了，不需要你们手工填：

1. 在 pay 后台创建令牌（`scope=client`，rateLimit 300）；
2. 写入香港 `/etc/memory-eternal-cloud.env` 的 `MEMORY_MENGBOT_API_TOKEN`；
3. `systemctl restart memory-eternal-cloud` → `active`。

**实测**（从你们服务器直接打）：

```
GET /api/v1/me                       → {"ok":true,"scope":"client","tokenId":"tok_8a00b434a54626fb","rateLimit":300,"cloudContractVersion":1}
GET /api/v1/accounts/mengbot996@163.com/subscription
  → {"email":"mengbot996@163.com","subscription":null,
     "entitlement":{"plan":"free","status":"inactive","expiresAt":null,"version":1,"revision":0}}
GET /api/v1/accounts/mengbot996@163.com/entitlement   → 同上（别名）
```

对账逻辑可以按你们的方案做（`fetchedAt + version` 双条件、失败不报错）。
需要调高 rateLimit 或要批量读接口时直接说，后台可以逐 token 改。

## P0-2 `omc_` 澄清

### Q1：第三方服务端能拿到 `omc_` 吗？—— **能，但不需要**

路径是有的：拿用户的 **OIDC access_token** 调

```
POST /api/cloud/desktop/oidc/exchange
Authorization: Bearer <用户的 OIDC access_token>
→ 200 { accessToken: "omc_…", device, account, entitlement }
```

也就是说：`omc_` 不是"只有桌面客户端能拿"，而是"用用户身份换设备令牌"。你们有 refresh_token，能换到 access_token，所以技术上可行。

**但我建议你们走 Q2**，理由和你们一致：支付会话不该经第三方服务器代持。

### Q2：能否跳过 checkout，直接让用户跳 subscribe 页？—— **可以，而且现在已经支持**

```
https://pay.mengbot.com.cn/subscribe?sku=sub-max&source=memory-eternal
```

- `sku` 是**深链**：页面打开即自动进入该套餐的支付流程；未登录会先弹登录框，登录后继续（不需要先建单）。
- `order` 参数**不是必需的**——它只是 checkout 建单后带过去的备注；用户直接打开 `?sku=` 完全可用。
- `source` 我刚加上（今天上线）：会以 `source:memory-eternal` 写进订单 `note`，你们后台/我们后台都能看到渠道归因。

实测：`GET /subscribe?sku=sub-max&source=memory-eternal` → 200，页面含 sku 深链、source 解析与 note 归因逻辑。

### 推荐架构（你们 Q2 的版本，我确认可行）

```
用户点「升级 Max」
  → 302/新窗口 → https://pay.mengbot.com.cn/subscribe?sku=sub-max&source=memory-eternal
  → 用户在 pay 页登录 + 扫码支付
  → 我们 webhook 推 entitlement.updated
  → 你们更新套餐（并用新发的 mbt_ 做兜底对账）
```

你们唯一的损失是 `priceFen` 实时展示——两个办法：
1. 直接读 `GET /api/v1/market/plans`（client 令牌可用，已在新清单里）；
2. 或 UI 写死「¥79/月起」，以支付页为准。

### 那 `checkout` 端点还要不要保留？

保留，但定位改成「MengBot 自家桌面客户端用」：桌面端已有 `omc_`，走 checkout 可以带 `order` 直达结账。第三方不必用。

## 顺带

- 你们自我更正「billing-e2e 用的是本地假 MengBot」这条很关键——我们这边也踩过同类的坑（A4 就是"自己那段通了"被当成"整条链通了"）。建议双方以后对外部依赖都至少打一次真实端点。
- `plan` 枚举你们已改成 `personal/pro/max`，这条销账。

---

## 待办汇总（更新后）

| 编号 | 内容 | 谁做 | 状态 |
|---|---|---|---|
| P0-1 | 发 `mbt_`（client） | 我们 | ✅ 已发放并写入 env |
| P0-2 | `omc_` 澄清 / 直跳 subscribe | 我们 | ✅ 已澄清；`?sku=` 支持、`source` 归因已上线 |
| P1 | `caps` 数值 | 我们 | ✅ 已上线（pro 10000/300/1，personal 2000/150/1，max 100000/1000/5） |
| P2 | `plan` 枚举 | 你们 | ✅ 已改 |
