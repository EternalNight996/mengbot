# MengBot 1.0 安全与隐私审计

范围：公开客户端仓库 mengbot（1.0.0），代码 + 依赖 + 发布配置。方法：静态审查、依赖审计、配置核对；未做渗透测试/动态抓包。

## 结论

没有发现真实密钥或私有代码泄漏；Electron 隔离、日志脱敏、文件权限做得较好。主要风险集中在：

1. 运行时依赖 undici 存在高危 CVE；
2. 产品统计默认开启、发往美国 PostHog、未显式征求同意；
3. 安装包/更新未做代码签名；
4. 本地 API 的 loopback 信任边界；
5. 市场计数与云同步的数据披露不足。

## 高风险

### H1. undici 8.11.2 存在多个高危 CVE

证据：

- package.json 直接依赖 undici@8.11.2；
- pnpm audit --prod：6 high（undici 占 4 个），含 TLS 证书校验绕过、跨域重定向缓存投毒/跨用户泄露、DoS；
- 运行时动态加载：server/bot-box/broker-probe.ts、server/drivers/openai-chat.ts 使用 undici Agent/fetch。

影响：使用自定义代理/兼容端点的请求可能绕过 TLS 校验或被注入。

修复：升级 undici >= 8.12.2，重新构建 1.0.1；验证 broker-probe/openai-chat 代理路径。

### H2. 产品统计默认开启、跨境、未显式同意

证据：

- src/lib/analytics.ts：analyticsEnabled() 默认返回 true，只有 opt-out key 才关闭；
- 端点 https://us.i.posthog.com（美国）；
- 未设置 disable_geoip/ip:false，PostHog 服务端可能记录来源 IP；
- README 无隐私说明、无首次启动同意页；
- 事件属性有 allowlist（计数/枚举），URL/referrer 会被删除，autocapture/recording/survey/flags 关闭——数据面控制较好，但默认同意与跨境传输仍是合规风险（PIPL/GDPR）。

修复：

- 新安装默认关闭，首次启动提供“开启匿名统计/不开启”；
- 设置 disable_geoip，或改用区域端点；
- 发布 PRIVACY.md（已补）并在 README 链接；
- 保留现有 opt-out 路径。

### H3. 安装包与更新未签名

证据：electron-builder.yml 明确写“No signing config yet”，Windows 安装包未签名，macOS 未 notarize；自动更新仅依赖 HTTPS + latest.yml sha512，无发布者签名。

影响：SmartScreen 未知发布者；镜像/账号被攻破时可替换更新包；用户无法验证发布者。

修复：

- Windows：Azure Trusted Signing / EV 证书；
- macOS：Developer ID + notarize + staple；
- Linux：发布 SHA256SUMS 并用 GPG/minisign 签名；
- 签名后设置 publisherName，保持证书 subject 稳定。

## 中风险

### M1. 本地 API loopback 信任

证据：server/index.ts 只监听 127.0.0.1；server/request-auth.ts：

- 桌面模式 loopback = owner，任何本机进程可调用 admin 接口；
- 共享服务器/Cloud Home 降为 service，但 SERVICE_ALLOW 允许机器人 shell 调部分路由；源码注释自认“open risk”，计划用 relay token。

影响：同机恶意程序可改设置/读数据；托管环境中机器人 shell 可越权触发部分操作。

修复：推进 relay token；对敏感路由要求进程级令牌；文档写清本地威胁模型。

### M2. 市场计数默认上报、无开关

证据：server/market-events.ts 在打开模板/导入时 POST type/id/kind/actor/version；actor 是本地随机值，但请求 IP 会被服务端看到；无 opt-out。

修复：遵循 analytics 开关；或在隐私设置提供“市场计数”独立开关；PRIVACY.md 已披露。

### M3. 云端数据披露不足

证据：

- electron/main.mjs 用 os.hostname() 作为 deviceName 上报；
- cloud-account.mjs 发送 email、deviceName、platform、appVersion；
- cloud-sync outputs 默认 enabled（Documents/MengBot 输出同步）。

修复：设备名默认随机/可编辑；首次云登录展示数据说明；PRIVACY.md 已披露；提供“不同步 outputs”默认或显式确认。

### M4. 开发工具链漏洞

vite 7.3.6 / @vitest/mocker 4.1.11 / source-map-js 1.2.1 有 moderate（launch-editor 命令注入、mock 注入、路径绕过）。仅影响开发/构建机，不进入客户端运行时；仍应升级 vite >= 7.3.7、vitest >= 4.1.12、source-map-js >= 1.2.2。

## 低风险 / 已确认良好

- 未发现真实密钥：仓库内匹配到的 ghp_/sk-/PEM 均为测试夹具或脱敏规则；PostHog phc_ 是公开写入 key。
- 公开仓库无后端代码、无 monorepo 历史；4 个干净提交。
- Electron：contextIsolation true、sandbox true、nodeIntegration false、webSecurity 默认 true；权限处理器、外链 allowlist、will-navigate 测试齐全。
- 日志/诊断：redactSecretsInLine 覆盖 token/PEM/Cookie/URL 参数；诊断只导出元数据。
- 文件权限：数据/密钥文件 0600，目录 0700。
- 本地服务默认仅 127.0.0.1。
- 发布更新走 HTTPS + sha512 校验（但无签名，见 H3）。

## 修复优先级

P0（1.0.1 前）：

1. undici 升级 8.12.2，重建发布；
2. 统计默认改为 opt-in + disable_geoip + 首次启动同意；
3. README 链接 PRIVACY/SECURITY（已补文档）。

P1（1.0.x）：

4. 代码签名（Windows/macOS/Linux）；
5. relay token / 收紧 SERVICE_ALLOW；
6. 市场计数遵循统计开关。

P2：

7. 设备名随机化、云输出同步显式确认；
8. 升级 vite/vitest/source-map-js；
9. 第三方渗透测试与 SBOM。

## 验收命令

~~~bash
pnpm audit --prod
pnpm typecheck
pnpm test
~~~

发布前确认 latest.yml sha512 与新包一致，镜像与 GitHub 同步。
