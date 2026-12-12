# 订阅 / 支付 / 额度 / API 现状盘点（避免重复造轮子）

> 结论先行：**订阅、支付、用量计量、企业许可都已经有现成的轮子**；缺的只有三样——人民币收款、额度包闭环、多 provider 聚合网关。

## 一、已经做完的，不要重做

### 1. 订阅与计划（现成）

| 内容 | 位置 |
|---|---|
| 计划档位 starter / personal / pro / max / team，价格单位为 **USD cents** | `electron/cloud-home.mjs`（`offerPlan`、`planAllowances`） |
| 计划额度：cpus / memoryMb / diskGb / computers / computerHours / voiceCharacters / **seats** / snapshotDays | 同上 |
| 试用天数、试用额度（creditUsd）、推荐档位、14 天退款文案 | `electron/cloud-home.mjs`、`src/lib/cloud-plan.ts` |
| 购买弹窗、方案卡片、升级/降级、换机 | `src/components/CloudAddDialog.tsx`、`cloud-plan.ts` |

### 2. 支付（Dodo Payments，现成）

| 内容 | 位置 |
|---|---|
| 托管收银台 `https://checkout.dodopayments.com`（测试环境 test.checkout...） | `electron/cloud-account.mjs`（`checkoutDestination`） |
| 收银台 URL 白名单校验（只允许 Dodo 域名、禁止参数与 fragment） | 同上 |
| 结账会话：3 秒轮询、最长 30 分钟、Reopen / Copy link、重启后恢复 | `electron/cloud-account.mjs`、`cloud-buy.mjs` |
| 重复购买阻断：cap / checkout_open / rate / signups_closed | `cloud-account.mjs`（`ADD_BLOCKS`） |
| 站内账单兜底：`{origin}/cloud/personal/billing` | `cloud-account.mjs` |

**已知限制（对国内是硬伤）**：
- `offerPlan` 里硬校验 `price.currency !== "USD"` 直接拒绝计划 → **目前只能卖美元**
- 没有微信/支付宝/对公转账/发票

### 3. 用量、成本与额度（现成）

| 内容 | 位置 |
|---|---|
| 逐轮用量账本（input / output / cached / costUsd / 触发者 / trace） | `server/usage-ledger.ts` |
| 成本价（模型价格表） | `server/model-prices.ts` |
| 运营方卖价（每百万 token） | `server/config.ts` 的 `billing.prices`，受 `billing` entitlement 控制 |
| 月度预算上限 | `budgets` entitlement（`config.ts`） |
| 前端用量 UI：UsageSection / PlanUsage / CloudUsageMeter / UsageBudget / TrialCreditNotice | `src/components/` |
| 上游订阅窗口（Claude 5h / 每周额度） | `src/components/PlanUsage.tsx`、`server/plan-usage.ts` |

**结论：计量、归属、成本、限额、展示都齐了；缺的是"预付余额/额度包"这一层。**

### 4. 我们自己的 API（已有雏形）

| 内容 | 位置 |
|---|---|
| **试用额度中转**：Admin 下发 OpenAI 兼容端点 `…/api/cloud/services/ai/v1` + 内存 token | `server/cloud-credit-provider.ts` |
| 额度状态码：`trial_credit_used_up` / `trial_credit_too_low` / `trial_credit_ended` / 429 暂停 | `server/trial-credit.ts`、`shared/trial-credit.ts` |
| 额度耗尽后的降级与提示 | `TrialCreditNotice.tsx`、`FailedTurnRow` |

**这就是"卖 token"的最小可行雏形**：现在只给 Cloud 试用发额度，把它扩成"付费额度"即可，不需要另起网关。

### 5. 企业许可与功能门控（现成）

| 内容 | 位置 |
|---|---|
| `MB_LICENSE_KEY` → entitlements：`sso` / `budgets` / `billing` / `whitelabel` / `admin` | `server/enterprise.ts` |
| 许可过期、宽限期、按功能校验 | 同上 + `enterprise.test.ts` |

**座席/企业授权不用重新设计**，直接加 entitlement 项（如 `seats`、`quota`）即可。

## 二、真正缺的（要新建）

| # | 缺口 | 说明 | 最小实现 |
|---|---|---|---|
| 1 | **人民币定价与国内收款** | 计划只收 USD；无微信/支付宝/对公/发票 | 加一层人民币价目表 + 聚合支付，或接 Dodo 支持的本地支付方式；`offerPlan` 放开币种 |
| 2 | **额度包闭环** | 没有"购买额度 → 余额 → 中转扣减"的链路 | 复用 trial credit relay：加 `credits` 余额 + 购买 checkout + 扣减 |
| 3 | **预付余额 UI** | 现有 UI 展示的是计划内 allowance 与上游订阅窗口，不是我们的余额 | 在 UsageSection 加余额卡 + 充值入口 |
| 4 | **多 provider 聚合网关** | 现在一次只接一个 OpenAI 兼容端点 | P2：加路由/降级/限流/成本核算 |
| 5 | **团队额度池** | 只有 seats，没有共享池 | 在 Cloud Home 侧加 pool，客户端显示池余量 |
| 6 | **发票/合同/对公** | 完全没有 | 财务流程 + 支付服务商后台 |

## 三、复用方案（把新代码压到最少）

| 要做的功能 | 复用什么 | 新增什么 |
|---|---|---|
| 人民币价目表 | `offerPlan` / `planAllowances` / `cloud-plan.ts` | 币种字段 + CNY 价目配置 |
| 国内收款 | Dodo checkout 白名单与会话机制 | 国内支付通道（聚合支付/对公）+ 回调 → 同一套 `checkout` 会话 |
| 额度包 | trial credit relay + `usage-ledger` | `credits` 余额表、充值 checkout、扣减逻辑 |
| 额度 UI | `UsageSection` / `CloudUsageMeter` | 余额卡 + 剩余/预估可用天数 |
| 团队额度池 | Cloud Home allowances.seats | pool 字段 + 分配策略 |
| 企业座位/授权 | `enterprise.ts` entitlements | `seats` / `quota` 两个 entitlement |
| P2 聚合网关 | 现有 openai-compat 协议层 | provider 路由、降级、成本看板 |

## 四、建议排期（按依赖）

1. **W1**：人民币价目表 + 国内收款（复用 Dodo 会话结构，只换通道）+ 座位 entitlement
2. **W2–3**：额度包（trial relay → 付费额度）+ 余额 UI
3. **W4–6**：P1 接入 2–3 家国产官方 API；P2 聚合网关立项
4. **W7+**：团队额度池、发票/对公、企业内部结算

## 五、一句话总结

**订阅与支付已有 80%（Dodo + 计划引擎），用量计量与成本已有 90%（usage-ledger + prices），企业许可已有 100%（enterprise.ts）；真正要写的只有"人民币收款 + 额度包 + 聚合网关"三块。**
