# 许可说明（Licensing）

本项目 **MengBot** 由 **惠州市梦游科技有限公司** 拥有并维护。仓库内不同部分适用不同许可，逐条如下。

## 1. 主程序

**Apache License 2.0** —— 完整条款见 [LICENSE](LICENSE)。
你可以自由使用、修改、分发（含商用），需保留版权与许可声明。

## 2. `third_party/` 与随包分发的第三方组件

保留各自许可与归属声明，见各子目录内的 `LICENSE*`、`THIRD_PARTY_*`、`SBOM.cdx.json`。
构建安装包时这些文件会被复制进 `licenses/` 目录随包分发。

主要第三方组件：

| 组件 | 许可 | 位置 |
|---|---|---|
| Cua Driver | MIT（部分 MPL-2.0） | `third_party/cua-driver/`、`@trycua/cua-driver` |
| agent-browser / Chrome for Testing | MIT / 各自条款 | `third_party/browser/` |
| Playwright 注入脚本 | Apache-2.0 | `third_party/playwright-injected/` |
| models.dev 目录数据 | MIT | `third_party/models-dev/` |
| opencode 目录逻辑 | MIT | `third_party/opencode/` |
| T3 Code（浏览器控制部分改写） | MIT | `third_party/t3-code/` |
| Cache Tax（保活设计） | MIT | `third_party/cache-tax/` |
| Provider 图标（Lobe Icons / Simple Icons） | MIT / CC0 | `third_party/provider-icons/` |
| cloudflared | Apache-2.0 | `third_party/cloudflared/` |
| Web 字体（Inter / Geist / Geist Mono / KaTeX） | OFL-1.1 | `third_party/fonts/` |
| noVNC（桌面浏览器查看器） | MPL-2.0 | `third_party/novnc/` |
| Agency Orchestrator / agency-agents-zh（市场模板） | Apache-2.0 / MIT | `third_party/agency-orchestrator/` |
| Puppeteer / hpke-js / 1Password SDK 等 | 见各自 LICENSE | `third_party/*` |

## 3. 商标

"MengBot"、"梦游" 及本项目图标为惠州市梦游科技有限公司的商标/标识。
Apache-2.0 **不授予**商标使用权；分发时请更换名称与图标，避免让用户误认官方来源。

## 4. 贡献

代码贡献默认按 Apache-2.0 授权（见 [CONTRIBUTING.md](CONTRIBUTING.md)）。提交时只须提供你有权按本项目许可贡献的代码，无需签署额外协议。

## 5. 版权

- 本项目代码与修改部分：Copyright 2026 惠州市梦游科技有限公司，按 Apache License 2.0 授权。
- 第三方组件：归属与许可见 [NOTICE](NOTICE) 及 `third_party/` 各目录内的许可文件。
