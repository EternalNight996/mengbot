> 说明：本文中 `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# 备案未下来时的上线路线（境外源站 → 备案后回切国内）

> 触发场景：mengbot.com.cn 备案还在审核，本周必须发布，云端功能不能砍。
> 核心结论：**ICP 备案只约束「域名 + 境内服务器」这一组合，源站在境外就不需要备案。**
> 所以本周上线的卡点不是备案，而是 cloud.mengbot.com.cn 至今没有任何解析。

## 0. 现状核查（2026-11-07 实测）

| 项 | 实测结果 | 影响 |
|---|---|---|
| mengbot.com.cn NS | ns1.bdydns.cn / ns2.bdydns.cn（百度云） | deploy/cloud/README.md 第 0 步「zone 已接入 Cloudflare」**尚未满足**，Workers 控制面暂时起不来 |
| cloud.mengbot.com.cn | 无 A/CNAME，不解析 | 客户端正式版无 HTTPS 端点 |
| accounts. / www. | 均不解析 | 同上 |
| 国内 BCC <origin-ip>:8060 | 存活，/api/health → {"app":"mengbot"} | 只能裸 IP + 非标端口跑，不能作为发布形态 |

> 注意：.com.cn 必须完成**域名实名**，否则会被 serverHold（解析全停）。这是唯一比备案更硬的前置。

## 1. 三条可行路线

| 方案 | 上线耗时 | 成本 | 大陆访问 | 风险 |
|---|---|---|---|---|
| **A. 香港轻量 VPS + 百度云 DNS 直指 A**（推荐主路） | 2–3 小时 | ¥24–60/月 | 广东 20–40ms，全国 40–80ms | 低；静态 IP、链路可控 |
| **B. 香港/Fly 源站 + Cloudflare 代理** | 半天（含 NS 迁移）+ 1 天生效 | CF 免费 | 视 CF 就近节点，晚高峰可能抖动 | 中；换取 Workers + D1 + 自动 TLS |
| **C. Fly.io hkg（deploy/fly 已就绪）** | 30 分钟 | 按量 ~$5/月 | 一般 | 中；*.fly.dev 在国内有被干扰记录，需绑自有域名 |
| D. 国内 BCC + IP 直连 / LE IP 证书 | 0（现状延伸） | 0 | 最好 | 高；LE IP 证书仅 6 天有效期，需自动续期 + 客户端 pinning；只算灰度 |
| E. 国内 BCC + 已备案主体子域 | 若成立则 1 天 | 0 | 最好 | 需「主体已有备案」+「接入商一致」同时成立，大概率不成立 |

**E 的判断方式**：备案是「域名 ↔ 主体 ↔ 接入商」绑定。只有 ① 惠州旧备案的主体确为公司、且 ② 那个已备案域名的接入商已是百度云，才能直接挂子域；否则要办「新增接入」，同样进管局排队，救不了本周。

## 2. 推荐节奏：双轨

### 今天（11-07 周六）
1. 确认 mengbot.com.cn 实名已通过、百度云可改 DNS。
2. 开一台香港轻量（阿里云/腾讯云香港，1C2G 够），安全组放 22/80/443。
3. 部署 Home（用现成 compose，Caddy 走 http-01 自动签证书；境外 80 端口可用，不涉及备案）：

   git clone <repo> && cd mengbot/deploy
   cp .env.example .env          # DOMAIN=cloud.mengbot.com.cn
   docker compose up -d --build  # Caddy 自动申请正式证书

4. 百度云 DNS 加记录（默认线路）：
   - cloud → A → 香港 IP
   - teams / docs → 同法（按 deploy/edge/README.md 的 host 表）
5. 验证：curl https://cloud.mengbot.com.cn/api/health → {"app":"mengbot"}。
6. 客户端侧：server/devs-report-send.ts 的 PRODUCTION_CLOUD_ORIGIN 已是该域名，无需改代码；connector/install.sh 同理。

### 本周内（并行，不阻塞上线）
7. 周一（11-09）提交 mengbot.com.cn 备案（主体：惠州市梦游科技有限公司；接入商：百度云）。
   - 云厂商初审 1–2 工作日 → 短信核验 / 视频核验 → 广东管局 1–20 工作日（实际常见 5–10）。
   - **管局没有「加急」**，任何声称能加急的代办都是话术。
8. 把域名 NS 迁到 Cloudflare（为 Workers 控制面 + D1 + 后续 CDN/防护）。accounts. / composio. 两个 Worker 必须有 CF zone 才能绑自定义域名。
   - 迁移窗口选上线后低峰，NS 生效通常几小时内；迁完按 deploy/cloud/README.md 第 2–3 步继续。

### 备案通过后（回切国内）
9. 只改 DNS：cloud 的 A 记录改回 <origin-ip>，Caddy 重签证书。
10. 客户端零发版（域名不变）。
11. 香港源站保留为海外用户 / 故障回源（后续可做分线路解析或双活）。

## 3. 明确不要做

- 国内服务器挂未备案域名走 80/443：接入商会拦，工信部扫描会封 IP，连累现在这台 BCC。
- 「免备案 CDN / 高防 / 备案域名出租挂靠」：灰产，主体不符的备案号会被注销，且随时被断。
- 借他人备案域名：同上，一旦被投诉直接断站。
- 靠微信小程序绕：小程序服务器域名必须备案，新小程序自身还要「小程序备案」（平台初审 + 管局），更慢。

## 4. 三个真实风险与对策

1. **数据出境（PIPL）**：源站在香港 = 个人信息出境。现行规则下 <10 万人且不含敏感信息可免于申报，但隐私政策要写明境外存储、取得单独同意；身份证 / 支付类数据不要放香港。
2. **支付与短信**：微信支付 / 支付宝商户回调域名、短信签名审核都要求域名备案 → 本周上不了。首发先做免费 / 邀请制，或走境外收款（Paddle / Lemon Squeezy / Stripe）。
3. **应用商店与微信内分享**：会校验域名备案。桌面端官网分发没问题，别急着上国内应用商店。

## 5. 验收清单

- [ ] curl https://cloud.mengbot.com.cn/api/health → {"app":"mengbot"}
- [ ] openssl s_client -connect cloud.mengbot.com.cn:443 -servername cloud.mengbot.com.cn 证书链完整
- [ ] mengbot pair 手机 / 桌面端配对通过
- [ ] 客户端「检查更新」命中 GitHub Release
- [ ] 备案申请已提交并记录受理号
