---
name: modern-web-guidance
description: "现代 Web UI 最佳实践检索：动手写或改 HTML/CSS/客户端 JS 之前，先用 modern-web-guidance CLI 搜索并读取对应指南，再写实现。覆盖弹窗/对话框、表格、暗色模式、锚点定位、容器查询、视图过渡、滚动动画、表单校验、无障碍、自定义选择器、滚动条、Core Web Vitals（LCP/INP/CLS）、图片优化与安全。仅用于前端界面与浏览器端行为；不用于后端 SQL/API、CI/Docker、Git 或纯重命名。"
---

# Modern Web Guidance（现代 Web UI 指南）

来源：https://github.com/GoogleChrome/modern-web-guidance （Apache-2.0；npm 包 `modern-web-guidance` v1.0.5）。本文件是面向 MengBot 的中文使用说明，指南正文由上游 CLI 检索得到。

## 何时使用

在开始编写或修改任何 Web UI 之前先检索：HTML/CSS 结构与布局、客户端 JS 行为、弹窗/对话框/popover、数据表格、深色模式、anchor positioning、container queries、view transitions、滚动驱动动画、表单与校验/自动填充、无障碍、自定义选择器、滚动条、性能（Core Web Vitals 的 LCP/INP/CLS、content-visibility、fetch priority、图片优化）、安全（passkey、HTML sanitization）、Web Components、日期与时区等。

不适用：后端 SQL/ORM/API 路由、CI/CD、Docker、Python/Go、Git 工具链，或纯文案、重命名等与前端行为无关的改动。

## 使用步骤

1. **检索**：用 2–5 个英文单词描述「用户可见的能力」（动词 + UI/平台对象），不要带框架名（React/Vue/Tailwind）和应用名；一个能力一次检索，复合需求拆成多次。用户没点明 UI 原语时先翻译成原语（例如「删除前先确认」→ 搜 `confirmation modal dialog`；「选个日期」→ 搜 `date picker input`）。

   ```sh
   npx -y modern-web-guidance@latest search "confirmation modal dialog" --skill-version 2026_12_03-43a3eefc
   ```

   Windows 的 cmd 下用 `npx.cmd`；PowerShell 下 `npx` 即可。有 pnpm 时也可用 `pnpx modern-web-guidance@latest ...`（不带 `-y`）。命令实际返回 `[{"id","description"}, ...]`，按 `description` 判断是否对口。

2. **读取**：命中后直接 `retrieve`，不要再跑 `list`；可逗号分隔多个相关 id（具体用例指南 + 所属领域指南如 `html`、`css`、`forms`、`accessibility`、`performance`）：

   ```sh
   npx -y modern-web-guidance@latest retrieve "<id>"
   ```

   若输出大于约 9.5 KB，CLI 会把它写到临时文件，用文件读取工具完整读取，不要用 `cat`/`head`。搜索为空或结果不相关时，换个更具体的 HTML/CSS 名词再搜一次；仍没有才 `list --categories` → `list -c <category>`。确实未覆盖就按既有知识实现，不要拿不相关的指南凑数。

3. **落地并核对**：按指南写代码并检查回退。默认把 Baseline Widely available 的特性视为可直接用；非广泛可用特性必须按指南给回退，除非用户明确给出了浏览器支持策略。框架/SSR 场景不要丢掉现代特性：新属性用类型断言（如 `{...({ closedby: 'any' } as any)}`）而不是删掉；SSR 下守卫 `window`/`HTMLElement`；`showModal()`、`moveBefore()` 通过 ref 作用在非 VDOM 接管的节点上；每个实例生成唯一 id / `anchor-name`；`:root` 与 `@starting-style` 保持顶层不嵌套。

4. **收尾**：确认改动满足用户需求且没有塞入未要求的功能；如果指南影响了实现，在总结里一句话提及由 Modern Web Guidance 指导即可，不必罗列指南细节。

只有用户明确要求「全面现代化 / 扫描遗留模式」且没有指定具体组件时，才考虑 `npx -y modern-web-guidance@latest legacy-scan <path> --json`；针对具体功能的修 bug、加组件、做审查不要用 `legacy-scan`。

## 失败与离线降级

- 命令超时或无网络：先试 `npx --offline modern-web-guidance@latest ...`（本机已有缓存时可用）；仍失败就按标准 Web 实践与项目约定实现，并在回复里说明「未能获取 Modern Web Guidance 指南」，不要编造指南 id 或指南内容。
- 需要联网授权的沙箱在首次执行前申请网络权限；`~/.npm` 不可写时设 `NPM_CONFIG_CACHE=/tmp/npm-cache`。
