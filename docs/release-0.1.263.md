# 发布说明：0.1.250 → 0.1.263

这段时间的工作围绕四块：**模型与费用**、**实时通话**、**支付后台与官网**、**发布流程**。
下面按「用户能感觉到什么」排序，每条都标了代码落点，便于回溯。

## 一、模型与费用

| 变化 | 用户看到什么 | 落点 |
|---|---|---|
| 价目支持「按单位」 | 语音按秒/字符、图片按张、视频按秒都能定价；没定价的模型显示 `—`，绝不显示 $0 | `server/prices.ts`、`server/model-prices.ts` |
| 运营方自填价目 | 设置 → 用量 → 售价，每行可选「百万 token / 秒 / 字符 / 张 / 分钟」，按单位只填一个单价，保存即生效 | `src/components/UsageBudget.tsx`、`docs/pricing.md` |
| 用量不再恒为 0 | ACP 引擎（DeepSeek/Kimi）只报上下文占用，现在按提示词估算入账，行上标 `estimated`；开关在 设置 → 实验功能 | `server/usage-ledger.ts`、`server/drivers/acp/core.ts` |
| 单位记账 | 通话秒数、语音字符、图片张数、视频秒数各自成列，数量不相加、钱相加 | `server/usage-ledger.ts` |
| 一键聚合多家厂商 | 设置 → 模型提供方 顶部「一家厂商，一把密钥」：选厂商 + 填 key，自动填好它能接的图片/视频/实时/判断四类；接不了的写明原因 | `server/model-catalog/capability-bundles.ts`、`server/vendor-bundles.ts`、`src/components/VendorBundleSettings.tsx` |

## 二、语音与通话

| 变化 | 用户看到什么 | 落点 |
|---|---|---|
| MOSS 语音合成 | 语音引擎多了 MOSS（20 个音色），与实时通话同一把 key | `server/tts/moss.ts` |
| MOSS 语音转写 | `POST /api/transcribe`：录音 → 文字，按秒记账 | `server/routes/transcribe.ts` |
| 输入框云端听写 | 本机没有系统识别（Windows 常见）且配了 MOSS key 时，麦克风改走云端转写，文字接在原稿后面 | `src/lib/cloud-dictation.ts`、`src/lib/use-composer-dictation.ts` |
| 语音条可转写 | 没有随附文字的语音条上点「转写成文字」 | `src/components/VoiceNoteBubble.tsx` |
| 通话转写落库 | 一通真语音通话说过的每一句都挂在通话行上（上限 200 句） | `server/live-domestic-call.ts`、`server/live-call-record.ts` |
| 通话详情看全部 | 气泡显示最近 6 句，弹层显示全部并可**一键复制**成一整段 | `src/components/CallSheet.tsx` |
| 通话里由 bot 干活 | 语音模型只当「嘴」：每个请求都转给 bot，拿到答案逐字说出 | `server/live-domestic-call.ts` |
| 图片/视频生成 | 两个能力各有总开关；图片可只用于头像或允许对话出图；视频默认关、独立密钥槽 | `server/media-generation.ts`、`server/routes/*` |

## 三、支付后台与官网（`server/pay`，独立部署）

| 变化 | 说明 | 落点 |
|---|---|---|
| 广告配置 | 应用商城 / 开箱商城 / 官方网 三处各自的「右下角弹窗」，可开可关、可看效果 | `server/pay/ads.ts`、`server/pay/admin.html` |
| 官网弹窗与客服浮窗 | 官网右下角：广告卡片（后台控制）+ 机器人「找客服」浮窗（读联系方式） | `apps/www/app.js`、`styles.css` |
| 登录 → 确认授权 → 回原页 | 官网登录走 pay 的 Cloud 登录，成功后先到「确认授权」页，确认才跳回；回跳地址有域名白名单 | `server/pay/server.ts`（`/auth/confirm`、`return=`） |
| 线索：联系方式=登录账号 | 登录用户不填联系方式时，联系人就是他的账号；备注新增六类（备注/电话回访/微信沟通/邮件/面谈/其他），CSV 多一列 | `server/pay/leads.ts` |
| 批量站内弹窗 | 订单页「通知用户弹窗」：无限滚动多选、全选、单次 500 人、逐人重试、失败逐行标红 | `server/pay/batch-notify.ts`、`server/pay/notify.ts` |
| 007 角色 | 超管之上的唯一角色，首次登录强制改密；库级唯一索引（后续版本起移除默认账号/默认口令，改为显式 `PAY_007_EMAIL` + `PAY_007_PASSWORD` 引导） | `server/pay/permissions.ts`、`server/pay/admin-roles.ts` |
| 账号权限护栏 | 不能禁用自己、不能动同级或更高级；角色下拉只列可授予的 | `server/pay/users-admin.js` |
| 桌面端收弹窗 | 主进程带 Cloud 令牌问 pay，令牌不进页面；关掉即回写已读 | `server/routes/cloud-inbox.ts`、`src/components/InboxPopup.tsx`、`electron/{main,preload}.cjs` |

## 四、发布与运维

| 产物 | 用途 |
|---|---|
| [deploy/release-pay.sh](deploy/release-pay.sh) | 带日期 tag 构建 → 换容器 → 等健康 → 跑冒烟 → 失败自动回滚 |
| [deploy/release-www.sh](deploy/release-www.sh) | 构建官网 → 保留上一版 → 同步 → 可一键回滚 |
| [scripts/pay-smoke.mjs](scripts/pay-smoke.mjs) | pay 的 8 项冒烟（公开接口、广告三处、门禁、确认页白名单） |
| [docs/pay-and-site-release.md](docs/pay-and-site-release.md) | 发布清单与迁移说明 |
| [docs/pricing.md](docs/pricing.md) | 价目写法与语音转写口径 |

## 五、破坏性变化

无。所有数据库改动都是加列/加表（`leads.note_kind`、`admin_users.must_change_password`、`user_inbox`、007 唯一索引），旧镜像回滚不受影响。

## 六、已知问题

| 问题 | 现状 |
|---|---|
| 语音/图片/视频的单价 | 结构已就绪，**数字要运营方填**；没填就是 `unpriced` |
| 广告只对官网生效 | 应用商城与开箱商城是独立前端，需它们自己拉 `GET /api/public/ads?surface=mall|market` |
| `server/pay/cloud-desktop.ts` | 他人未完成的新文件，本次只补了类型（`pending_manual`、参数类型），业务逻辑未动 |
