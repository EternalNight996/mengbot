# CI 门（已启用）

`arch-guard.yml` 已于 2026-11-17 移入 `.github/workflows/`，因为 `refactor/` 已入库。

## 四道门

| 步骤 | 抓什么 |
|---|---|
| `arch-guard` | 顶层 `let` 复活、模块超 400 行、`runtime/` 反向依赖 `index.ts`、裸赋值 state |
| `contract-offline` | `hosts.yaml` 与生成的 Caddyfile/routes 不一致 |
| `load-smoke` | 类型导入未擦除（启动即崩）、循环 import TDZ、构造期空引用 |
| `tsc --verbatimModuleSyntax` | 任何类型导入漏写 `type` |

## 本地等价命令

```bash
node refactor/verify-all.mjs --repo .   # 七道门（含上面四道 + lint + 定向测试）
```
