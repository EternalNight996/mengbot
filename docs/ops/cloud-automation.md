# 云桌面全自动链路（订阅 → 收款 → 开通 → 下发客户端）

> 目标：用户付钱后不需要任何人点按钮，10 分钟内能自己打开一台云电脑。

## 1. 链路总览

```
① 用户下单          /pricing → /subscribe?sku=…           （无需登录？需要，已强制）
② 支付              微信/支付宝（自动回调）或 手工二维码
③ 确认收款          POST /api/notify/xorpay → store.markPaid → afterOrderPaid
                    手工二维码模式：后台「订单 → 确认收款」（唯一人工点）
④ 创建实例          CreateInstances（provider=tencent-cvd）
⑤ 绑定用户          BindInstances（从 cvd_users 池里领一个空闲用户）
⑥ 取登录信息        DescribeInstanceFetchMsg → FetchUrl（启动链接）
                    DescribeInstanceLoginMsg → LoginMsg（账号串）
⑦ 下发              /api/auth/cloud-desktops 返回 connectUrl + login
                    账户页「打开云桌面」/ 客户端读同一接口
⑧ 生命周期          reconcile（每 5 分钟）：到期停 → 超期释放 → 用户回池
```

## 2. 哪些已经自动

| 环节 | 状态 | 说明 |
| --- | --- | --- |
| 下单 / 定价 / 折扣 | ✅ | 契约层定价，前端改价无效 |
| 支付回调自动确认 | ✅ | `/api/notify/xorpay` 验签后 `markPaid` + `afterOrderPaid` |
| 开通实例 | ✅ | `create` 已实测（cdi-… 60 秒 ready） |
| 绑定用户 | ✅ | 池化自动领取（`cvd_users.bound_desktop is null`） |
| 取启动链接 | ✅ | 绑定成功才会返回 `FetchUrl` |
| 下发到账户页 | ✅ | `connectUrl` + `login` 字段 |
| 到期停 / 释放 / 用户回池 | ✅ | 对账定时器 + `releaseCvdUser` |

## 3. 仍然需要人工的两处（都是"一次配置"，不是每单操作）

### 3.1 云桌面用户池的种子
CVD 的 `CreateUsers` 接口存在但`Password`/`PasswordKey`的加密格式没公开文档（试过 20+ 组合：PEM / base64(DER) / RequestId × PKCS1 / OAEP-SHA1/256/512 全部 `rsa-oaep decrypt failed`）。

**做法**：控制台「组织架构 → 新建用户」一次建 5–10 个（命名建议 `mb01…mb10`，密码统一），系统自动同步进池。之后每一单自动领一个，用完回池。

> 拿到控制台 CreateUsers 的请求体会更快：那之后可以按需创建用户，彻底去掉这一步。

### 3.2 支付通道
- **自动**：接微信/支付宝官方商户号或 XorPay，配 `XPAY_AID` / `XPAY_SECRET`，回调地址填 `https://cloud.mengbot.com.cn/api/notify/xorpay`；
- **人工**：个人收款码（现在）——回调不存在，每单要在后台点一次「确认收款」。这一步无法自动化，是渠道限制。

## 4. 客户端接入

客户端（Electron）只需要：

```http
GET /api/auth/cloud-desktops     Authorization: Bearer <会话 token>
→ { desktops: [{ status, planSku, connectUrl, login, expiresAt, needsBind }] }
```

- `status=ready` 且 `connectUrl` 非空 → 用系统浏览器/内置窗口打开 `connectUrl`（腾讯云 CVD 的桌面启动链接）；
- `login` 是给云桌面客户端的账号串（有值时展示"复制"按钮）；
- `needsBind=true` → 说明池里没用户，提示"等待开通/联系客服"。

## 5. 自动化自检（每次发版跑）

```bash
pnpm exec tsc -p tsconfig.server.json --noEmit
node node_modules/vitest/vitest.mjs run server/pay     # 229 条，含 13 条防回归断言
bash /opt/mengbot/ops/daily-reconcile.sh               # 订单↔点数↔实例 对账
```

防回归断言覆盖：五种 kind 的下单解析、四种 kind 的发货分支、后台确认不发买断码、云桌面动作名与 `InstanceIds`。

## 临时人工按钮：确认收款 → 一键开通（2026-11-16）

个人收款码没有回调，所以后台订单行给了一个「**确认收款并开通**」按钮：

1. `POST /api/admin/confirm` → `store.markPaid` + `afterOrderPaid`（创建实例 → 领用户 → 绑定 → 取启动链接）；
2. 订单列表接口现在每行带 `desktop` 字段（status/provider/external_id），后台直接显示「云桌面：开通中… / 已就绪 · cdi-xxx / 开通失败」；
3. 失败时同一行出现「重试开通」按钮（`POST /api/admin/cloud-desktops/:id/retry`）。

以后接上商户号回调（`/api/notify/xorpay`）时，这个按钮就变成兜底，不需要改代码。

## 端到端验收（2026-11-16 通过）

走的是**产品链路**（不是裸 API）：

```
POST /api/order {sku:cloud-40h}         → 订单 MBMWJANT5L8085FB
POST /api/admin/confirm                  → 确认收款并开通
  → CreateInstances                      cdi-e9kbi7amo18c6up
  → 60~180s 后 RUNNING
  → 对账（60s 一次）刷新 → 领用户 mb01 → BindInstances → BOUND
  → DescribeInstanceFetchMsg             connectUrl = http://gzvpx01.cloud-desktop.myqcloud.com/Citrix/Store/clientAssistant/getIcaFile
                                          ticket = ICA_Oq3t…，LoginMsg = ICA 配置
  → cloud_desktops.status = ready        /api/auth/cloud-desktops 返回 connectUrl + login + needsBind=false
```

### 本轮修的四个真问题

| 问题 | 修复 |
| --- | --- |
| `BindInstances` 永远报「出错了，请稍候重试」 | 补 **`InstanceRegion`**（文档标可选，实际必填） |
| 绑定是异步的（BINDING→BOUND），立刻取登录信息报 `UserResourceNotFound` | attachLogin 里 4 次 × 5 秒重试 |
| 重复绑已绑过的实例报 `some instance cannot bind`，被当成失败 | 容错：绑定失败也继续去取登录信息，以能否取到为准 |
| 对账 5 分钟才刷新一次，用户要等很久 | 改成 **60 秒**；数据盘默认 50G→0（创建更快） |

### 清理

测试实例 `cdi-e9kbi7amo18c6up` 已 Terminate；订单/用户/会话已删；`mb01` 已回池（带密码 `Work@)@#((*123`），下一单可直接复用。
