# 商户接入操作方案（最优路径）

> 面向三类人：**商户管理员** / **商户的终端用户** / **MengBot 运营**。
> 每一步都给可点击的地址或可复制的命令。

---

## 一、先分清两条订阅路（这是最容易混的地方）

| | 商户托管（B 端） | 终端用户订阅（C 端） |
|---|---|---|
| 谁付钱 | 商户公司 → MengBot | 终端用户 → 商户 |
| 买的是什么 | 一个云端实例的托管权 | 商户自己的会员 |
| 套餐 | `sub-merchant` ¥199 / `sub-merchant-pro` ¥999 | 商户自定（走我们的收银台） |
| 入口 | `https://pay.mengbot.com.cn/merchant` | 商户自己的升级页 → 跳 `/subscribe` |
| 凭据 | 商户服务端用 `mbz_…` | 用户用 `me_` / 商户用自己的 `mbt_` |

**同一个 MengBot 账号可以两边都买**，权益按商户维度隔离，互不覆盖。

---

## 二、商户管理员：5 步接入

### 步骤 1 登录商户页

打开 **https://pay.mengbot.com.cn/merchant**

两种登录方式任选：
- **邮箱 + 密码**（同域，最稳）
- **用 MengBot 账号一键登录**（跳 accounts.mengbot.com.cn，回来后落在本页）

### 步骤 2 创建商户

填「商户名称」→ 选套餐 → 点「创建商户」。

系统会：
- 生成商户 ID（名称小写加连字符，如 `acme-cloud`，冲突会提示换名）
- 生成服务端凭据 `mbz_…`（**只显示这一次**）

### 步骤 3 保存凭据

把 `mbz_…` 立刻写进你们服务端的环境变量，例如：

```bash
MENGBOT_MERCHANT_ID=acme-cloud
MENGBOT_MERCHANT_KEY=mbz_xxxxxxxx
```

页面底部的「复制凭据」按钮可直接复制；关掉页面就再也拿不到（只能后台轮换）。

### 步骤 4 订阅托管套餐

点「去订阅商户套餐」→ 落在 `/subscribe?sku=sub-merchant&merchant=acme-cloud` → 扫码支付。

支付成功后：
- 你们的 entitlement 由 webhook 推送（带 `merchant` 字段）
- 也可以随时用 `mbz_` 主动查（见步骤 5）

### 步骤 5 服务端自检

```bash
curl -s https://api.mengbot.com.cn/api/v1/merchants/acme-cloud/subscription \
  -H "Authorization: Bearer $MENGBOT_MERCHANT_KEY"
```

返回：

```json
{ "merchantId": "acme-cloud",
  "merchant": { "id": "acme-cloud", "name": "Acme Cloud", "status": "active" },
  "subscription": { "sku": "sub-merchant", "activeUntil": "…", "cards": 50000, "rpm": 600, "vaults": 10 },
  "entitlement": { "plan": "pro", "status": "active", "caps": { … } } }
```

再查成员：

```bash
curl -s https://api.mengbot.com.cn/api/v1/merchants/acme-cloud/accounts \
  -H "Authorization: Bearer $MENGBOT_MERCHANT_KEY"
```

---

## 三、终端用户：3 步订阅商户会员

商户在自己的页面放一个升级按钮，指向：

```
https://pay.mengbot.com.cn/subscribe?sku=<商户的套餐>&merchant=<商户ID>&source=<商户ID>
```

1. 用户点击 → 落在订阅页（未登录会先让他登录/注册）；
2. 扫码支付；
3. 支付成功 → webhook 推给商户 → 商户给自己用户开通会员。

**归因**：`source` 会写进订单 `note`，MengBot 后台「来源」列能看到是哪家商户导来的。

### 商户成员登录第三方面板时

商户实例拿用户的 OIDC `id_token` / userinfo，会看到：

```json
{ "sub": "usr_…", "email": "boss@acme.com",
  "merchant_id": "acme-cloud",
  "merchant_role": "admin",
  "merchant_features": ["accounts","billing","quota"] }
```

商户靠这三个 claim 决定「显示商户功能还是个人订阅」——不需要再自己维护一套角色表。

成员关系由 MengBot 后台维护（`merchant_members` 表）：`admin` 拿三个功能，`member` 拿空数组（只读）。

---

## 四、MengBot 运营侧：要做的三件事

### 1. 看商户与订单

管理台 → 订单：新增 **「商户」列** + 下拉筛选（全部商户 / MengBot 自营 / 各商户）。
新增 **「来源」列** + 筛选（memory-eternal / 其他 / 无来源）。

### 2. 维护商户成员

接口（管理台鉴权）：

```bash
# 把人设为某商户的管理员
POST /api/admin/merchant-members
{ "merchantId": "acme-cloud", "email": "boss@acme.com", "role": "admin" }
```

### 3. 轮换/吊销商户凭据

凭据泄漏时：后台重新生成（当前通过重建商户或后台接口），旧 `mbz_` 立即失效。

---

## 五、验证清单（5 分钟）

| 检查 | 命令 / 动作 | 期望 |
|---|---|---|
| 页面可达 | 打开 `/merchant` | 200，未登录显示登录框 |
| 一键登录 | 点「用 MengBot 账号一键登录」 | 跳 accounts → 回 `/merchant` 且已登录 |
| 创建商户 | 填名称 + 选套餐 | 返回 `mbz_` + 订阅链接 |
| 凭据可用 | `/merchants/{id}/subscription` | 200 |
| 错误凭据 | 换一个假 key | 401 `invalid_merchant_key` |
| 下单归因 | `/subscribe?sku=…&merchant=…&source=…` | 订单 note 带 `source:`，商户列显示商户 |
| webhook | 支付成功后 | `entitlement.updated` 带 `merchant` 字段 |

---

## 六、常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| `{"error":"登录状态已失效"}` | 用了旧的管理台 OIDC 链路（跨域 cookie） | 用 `/merchant` 页内的登录（密码或一键登录） |
| `{"error":"商户标识已被占用"}` | 名称生成的 id 冲突 | 换个名称 |
| `401 invalid_merchant_key` | 凭据错了或已轮换 | 重新拿凭据（只显示一次） |
| `400 unknown_plan` | sku 写错 | 商户套餐只有 `sub-merchant` / `sub-merchant-pro` |
| webhook 没到 | 接收方未登记或服务重启 | 查 `webhook_endpoints` 的 `last_delivered_at` / `last_error` |
| 商户管理员看到个人订阅 | 前端没读 `merchant_role` | 按 claim 隐藏个人订阅区块 |
