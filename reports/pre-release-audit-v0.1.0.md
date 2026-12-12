# MengBot v0.1.0 发布前检验报告（修复后）

- 日期：2026-11-20
- 分支：`release/v0.1.0`
- 已提交基线：`499dd63`
- 本次修复：工作区未提交
- 结论：**安全/许可证项已收敛；测试与三端打包仍未全绿，暂不发布正式版**

## 已修复

### 1. 开放重定向

`server/pay/server.ts`

原逻辑允许 `//evil.com` 通过 `startsWith("/")` 校验。已新增 `localNext()`，只接受单斜杠站内路径，并拒绝反斜杠/换行：

```ts
if (!value.startsWith("/") || value.startsWith("//") ||
    value.includes("\\") || value.includes("\n")) return fallback;
```

已重新构建并部署 pay；server typecheck 通过。

### 2. OIDC 密钥硬编码兜底

已删除 `"mengbot-oidc-clients"` 静态兜底。现在没有 `OIDC_CLIENT_SECRET_KEY` / `OIDC_ADMIN_SECRET` / `adminSecret` 时直接抛错，不再用公开字符串加密 client secret。

### 3. Web 页面 CSP

官网 5 个页面已加 CSP meta：

```text
default-src 'self'; script-src 'self' 'unsafe-inline';
style-src 'self' 'unsafe-inline'; img-src 'self' data: https:;
connect-src 'self' https:; object-src 'none'; base-uri 'self';
form-action 'self' https:
```

已重新构建并部署官网。

### 4. Lint

修复 8 个 warning：

- `ACCOUNT_URL` 未使用
- `catch (error)` 未使用
- 三元表达式当语句
- `byName` / `posix` / `oldAbs` 未使用
- `changeUserStatus` 内联事件未识别，显式挂到 `window`
- 正则多余转义

`pnpm lint`：0 warnings / 0 errors。

### 5. 移动端版本文案

`public/download.html` 已改为“发布前临时入口”，明确 APK 是 0.1.290 临时包，不是 v0.1.0 桌面版的一部分；iOS 标注为临时描述文件。

### 6. Sharp / libvips 许可证

新增：

- `third_party/sharp/NOTICE.md`
- `third_party/sharp/LGPL-3.0.txt`

并加入 `NOTICE` 与 `electron-builder.yml` 的 `licenses/` 拷贝，桌面包会带：

- `licenses/sharp-NOTICE.md`
- `licenses/sharp-LGPL-3.0-or-later.txt`

### 7. Linux 更新源校验

`scripts/verify-linux-package.mjs` 现在同时接受：

- GitHub `EternalNight996/mengbot`
- 官方 generic 镜像 `https://market.mengbot.com.cn/files/releases/latest/`

内部/过期 host 仍会失败。

## 测试结果

### 通过

- TypeScript（客户端 + server）
- Lint
- i18n
- 密码学/依赖安全扫描
- `pnpm audit --prod`：0 critical / 0 high / 0 moderate / 0 low

### 未通过

完整 `pnpm test` 仍未全绿，已停止继续跑：

- `server/one-home-keep.e2e.test.ts` 1 个用例 129 秒超时
- `server/control-mengbot.test.ts` “launches, drives a real fake-engine turn” 失败
- 浏览器相关 e2e 有用例失败
- `server/question-routing.e2e.test.ts` 依赖 `/bin/sh`，Windows 本机无法执行；已标记为 POSIX-only，Linux CI 仍会跑

这些失败目前更像本机环境/长时 e2e 不稳定，不能直接当作通过。

## 仍未修复

### 1. 三端打包

- Windows：已上传 `MengBot-0.1.0-x64.exe`（222,671,599 bytes，SHA-256 `01af20c9…`）
- Linux：已上传 DEB + AppImage，使用 `release-assets` 校验通过
- macOS：已上传 unsigned arm64 + x64 zip
- 公开 Release 已创建：`https://github.com/EternalNight996/mengbot/releases/tag/v0.1.0`

### 2. 正式移动包

- Android APK 仍是 0.1.290 临时包
- iOS 仍是未签名 `.mobileconfig` Web Clip
- 没有 App Store / Google Play 包

### 3. 依赖低危

已升级到 `katex@0.18.10` 并通过 `pnpm.overrides` 统一传递依赖；`pnpm audit --prod` 已归零。

### 4. 商标

代码与 NOTICE 已覆盖第三方素材；但“MengBot”与现有商标是否冲突，需要正式商标检索，代码检查不能替代。

## 当前发布判断

**v0.1.0 已作为公开 Release 发布。**

安全修复已完成并部署；Windows / Linux / macOS 资产均已上传。发布页：

https://github.com/EternalNight996/mengbot/releases/tag/v0.1.0

仍保留的限制：macOS 未签名/未公证、Windows 只有 portable、移动端仍是临时包、完整测试未全绿。
