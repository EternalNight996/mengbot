# 商户接入：对五条请求的答复（第 5 封）

> 回应 `memory-eternal/docs/mengbot-merchant-request.md`。
> 结论先给：**选模型 B（我们签发商户凭据）**，权限走**方式 1（id_token / userinfo 带 claim，已上线）**。

## 总览

| 请求 | 我们的选择 | 状态 |
|---|---|---|
| 一、商户套餐 SKU | `sub-merchant` / `sub-merchant-pro`，**绝对量 caps** | ✅ 已上线 |
| 二、权益下发路径 | **方案 C**：webhook 带我们签发的商户 ID | ✅ 已实现（字段已加） |
| 三、信任链模型 | **模型 B**：我们发 `mbz_`，商户实例直连我们 | ✅ 已上线 |
| 四、权限模型 | **方式 1**：`merchant_id` / `merchant_role` / `merchant_features` 进 OIDC claim | ✅ 已上线 |
| 五、商户维度接口 | `/api/v1/merchants/{id}/subscription`、`/accounts`（`mbz_` 鉴权） | ✅ 已上线 |

---

## 一、商户套餐（已上线）

| sku | 名称 | 价格 | caps.cards | caps.rpm | caps.vaults |
|---|---|---|---|---|---|
| `sub-merchant` | MengBot 商户托管（月付） | ¥199/月 | 50,000 | 600 | 10 |
| `sub-merchant-pro` | MengBot 商户托管 Pro（月付） | ¥999/月 | 500,000 | 2,000 | 50 |

**caps 口径：绝对量，不按终端用户数缩放。**

理由：托管成本主要在存储与出口带宽，与「商户下有多少人」不是线性关系；按人头缩放会让商户不敢扩容，也会让账单不可预测。
如果你们确实需要按人头，我们在 nächste 版本加 `caps.per_user_cards`，由你们乘本地租户数——**但那需要你们先给出终端用户数**（见下）。

你们现在把 `MEMORY_MERCHANT_PLAN_SKU` 改成 `sub-merchant` 即可（占位值 `sub-merchant` 恰好就是我们定的 id，不用改）。

## 二、权益下发路径 —— 方案 C

webhook 的 `account` 仍然填**商户负责人的邮箱**（兼容你们现有按邮箱写租户的逻辑），
同时**新增 `merchant` 字段**填我们签发的商户 ID：

```json
{ "id": "evt_…", "event": "entitlement.updated",
  "account": "boss@acme.com", "merchant": "memory-eternal",
  "plan": "pro", "status": "active", "expiresAt": "…", "version": 1794…,
  "caps": { "seats": null, "apps": null, "cards": 50000, "rpm": 600, "vaults": 10 } }
```

**判定规则**：`merchant` 非空 = 商户套餐；为空 = 个人套餐。商户管理员不会因此拿到个人配额（个人权益按 `merchant=''` 独立计算）。

## 三、信任链 —— 模型 B（已实现）

我们签发商户凭据 `mbz_…`（只在创建/轮换时明文返回一次，库里存 sha256）。

```
商户在 MengBot 后台创建 → 拿到 mbz_
商户实例用 Authorization: Bearer mbz_ 调我们的接口
```

可用的商户自助接口（**只能读自己**）：

| 接口 | 返回 |
|---|---|
| `GET /api/v1/merchants/{id}/subscription` | 商户信息 + 商户套餐 subscription/entitlement |
| `GET /api/v1/merchants/{id}/accounts` | 该商户的成员列表（email/role） |

实测：

```
创建商户 → 200，返回 mbz_（只显示一次）
GET …/subscription（正确凭据）→ 200 {merchant, subscription, entitlement}
GET …/accounts（正确凭据）→ 200 {members: [{email, role: "admin"}], total: 1}
GET …/subscription（错误凭据）→ 401 invalid_merchant_key
```

你们把本地的 `mch_`/`msk_` 降级为「本地登记」即可；真正的主体标识用我们的 `mbz_`。

## 四、权限模型 —— 方式 1（已上线）

OIDC 的 `openid` scope 现在会带三个 claim（**没有商户归属时不返回**）：

```json
{ "sub": "usr_…", "email": "boss@acme.com",
  "merchant_id": "memory-eternal",
  "merchant_role": "admin",
  "merchant_features": ["accounts", "billing", "quota"] }
```

规则：
- `merchant_role = admin` → `features = ["accounts","billing","quota"]`；
- `merchant_role = member` → `features = []`（只读）；
- 没有 `merchant_id` → 个人用户，按你们现有逻辑处理。

我们用 `merchant_members(merchant_id, email, role)` 决定这三项，后台可改。

**关于「商户下有哪些终端用户」**：终端用户在你们实例里，我们看不到，也不应该看到。
所以 `/accounts` 返回的是**商户成员**（管理员/成员），不是终端用户。终端用户计数请你们自己按本地租户数统计；
如果将来 caps 要按人头缩放，你们把数字报给我们，我们按 `per_user_cards × 报告数` 下发。

## 五、商户维度接口（已上线）

见第三节表格。短期替代口径：

- 商户套餐状态 → `/api/v1/merchants/{id}/subscription`；
- 成员列表 → `/api/v1/merchants/{id}/accounts`；
- 用量统计 → 暂缺，需要时我们加 `/usage`（给一个时间点：等有商户真实跑量后再设计指标，避免拍脑袋）。

---

## 你们可以立刻改的三处

1. `MEMORY_MERCHANT_PLAN_SKU=sub-merchant`（已是我们的正式 id，不用改值，只需确认）；
2. 商户注册改为「调我们创建商户 + 保存返回的 `mbz_`」，本地 `mch_`/`msk_` 降级；
3. 权限面板改成读 id_token/userinfo 的 `merchant_id`/`merchant_role`/`merchant_features`。

## 我们这边还差的

- 商户注册的**自助页面**（目前只能后台/接口创建，商户还不能自己注册）——下一项做；
- 商户套餐的**续费提醒与到期降级**（现在到期后 entitlement 会变成 free，但没有提前通知）。

---

## 附：实测记录（2026-11-14）

```
创建商户      200  id=memory-eternal  credential=mbz_…（只返回一次）
设置成员      200  {merchantId: memory-eternal, email: mengbot996@163.com, role: admin}
商户自助订阅  200  {merchant:{id,name,status}, subscription, entitlement}
商户自助成员  200  {members:[{email,role:admin}], total:1}
错误凭据      401  invalid_merchant_key
商户套餐下单  200  sku=sub-merchant merchant=probe-…（探针数据已清理）
```
