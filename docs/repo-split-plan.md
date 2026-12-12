# 仓库拆分方案（四仓）

> 结论：拆成 4 个仓 + 1 个共享契约包。支付/账号/管理**不拆**，同仓同部署。

## 一、最终形态

| # | 仓库 | 内容 | 可见性 | 发布节奏 |
|---|---|---|---|---|
| ① | `mengbot` | `src/`、`electron/`、`server/`（除 pay）、`shared/`、`companion/`、`connector/`、`build/`、`assets/` | **公开**（开源） | 按桌面版本号 |
| ② | `mengbot-cloud` | `server/pay/`、`deploy/pay`、`deploy/baidu`、`deploy/hk`、`deploy/edge` | 私有 | 随时（支付/账号/管理） |
| ③ | `mengbot-market` | `apps/market/` | 私有 | 随时（静态站） |
| ④ | `mengbot-prompt-mall` | `apps/prompt-mall/` | 私有 | 随时（独立 Node 服务） |
| ⑤ | `mengbot-contracts` | `packages/contracts/` | 私有 npm 包（公开仓另有副本） | 语义化版本 1.x |

> **可见性原则：只有客户端公开，云端、应用商城、开箱城全部私有。**
> 公开客户端仓已经存在：GitHub `EternalNight996/mengbot`（Gitee 镜像 `eternalnight996/mengbot2`），
> 经核对**不含 `server/pay`、不含 `deploy/`**，只有客户端 + `packages/contracts` 副本。

## 二、为什么 ③ 和 ④ 分开

已验证：两者**零代码引用**。

```
apps/market → apps/prompt-mall      0 处
apps/prompt-mall → apps/market      1 处（仅 README 提到路径）
```

差异也足够大：

| | ③ 应用商城 | ④ 开箱城 |
|---|---|---|
| 形态 | 构建成静态站（`dist/`） | Node 服务（systemd `prompt-mall`，端口 8790） |
| 数据 | `data/*.json` + 构建脚本 | `server/data/db.json` + `uploads/` |
| 部署 | 静态文件 + CDN | 进程 + 文件系统写入 |
| 改版方式 | 重跑 `build.mjs` | 重启服务 |

所以分开是对的：它们的运维动作完全不同，合在一个仓只会让 CI 和部署脚本互相牵连。

## 三、为什么支付/账号/管理不拆

三者同进程、同库、同事务：

```
server/pay/server.ts        一个 Node 服务
├── pay.mengbot.com.cn      下单/收款/订阅
├── accounts.mengbot.com.cn 账号/OIDC/token
└── admin.mengbot.com.cn    管理台 + /api/admin/*
数据库：orders / users / user_sessions / admin_users / admin_role_templates / merchants / merchant_members / oidc_clients / webhook_endpoints
```

拆开就要跨服务分布式事务与双写，收益为零。

## 四、唯一必须做的技术改造：contracts 独立

现状：`packages/contracts` 已经是独立包（`@mengbot/contracts`），但 `private: true` 且用源码路径导出：

```json
"exports": { ".": "./src/index.ts" }
```

四仓后各仓无法用路径引用，要改成构建产物：

```json
{
  "name": "@mengbot/contracts",
  "version": "1.0.0",
  "private": false,
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": { ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js" } },
  "scripts": { "build": "tsc -p tsconfig.build.json" },
  "publishConfig": { "registry": "https://npm.pkg.github.com" }
}
```

升级流程：`contracts` 改 → 发 `1.0.1` → ②③④ 各自 `pnpm up @mengbot/contracts` → 部署。

**引用点只有 7 处**（server/pay 6 处 + 客户端 1 处），改造面很小。

## 五、每个仓的初始内容

### ① mengbot（客户端）

```
src/ electron/ shared/ server/(除 pay) companion/ connector/ build/ assets/ public/
scripts/(桌面相关) electron-builder 配置 / package.json / tsconfig*
```

CI：桌面三平台打包（现有 `package-win.yml` / `package-linux.yml` / `release.yml`）

### ② mengbot-cloud（云端）

```
server/pay/            （72 个文件）
deploy/pay/ deploy/baidu/ deploy/hk/ deploy/edge/ deploy/umami/
Dockerfile（pay 版）
docs/（API.md、PERMISSIONS.md、pay-partner-api.md）
```

CI：`docker build` + `tsc --noEmit -p server/pay` + `vitest server/pay`

### ③ mengbot-market（应用商城）

```
apps/market/{data,assets,scripts,packages,deploy,dist}
apps/market/package.json
```

CI：`pnpm -C apps/market build` → 产物推对象存储/COS

### ④ mengbot-prompt-mall（开箱城）

```
apps/prompt-mall/{server,web,package.json,README.md}
deploy/（systemd unit + nginx 片段）
```

CI：`node --check` + 单测 + 构建 web 资源

## 六、迁移步骤（按顺序，每步可停）

| 步 | 动作 | 停机 | 回滚 |
|---|---|---|---|
| 1 | `contracts` 改成构建产物 + 发 `1.0.0` 到 GitHub Packages | 无 | 改回 `private: true` 用路径 |
| 2 | 三个引用方切到 `@mengbot/contracts`（先不动目录） | 无 | 同上 |
| 3 | `git subtree split -P apps/market -b split/market` → 推 ③ | 无 | 保留原路径 |
| 4 | `git subtree split -P apps/prompt-mall -b split/prompt-mall` → 推 ④ | 无 | 同上 |
| 5 | `git subtree split -P server/pay -b split/cloud` → 推 ②，并带上 `deploy/{pay,baidu,hk,edge}` | 有（改部署脚本路径） | 用旧仓 tag 回滚 |
| 6 | 主仓删掉已迁目录，CI 精简 | 无 | 从 split 分支还原 |

**关键**：3/4/5 都用 `subtree split`，保留完整 git 历史；原仓在新仓验证通过前不删目录。

## 七、跨仓共享的东西

| 共享物 | 处理 |
|---|---|
| `@mengbot/contracts` | **双轨**：私有仓用私有 npm 包；公开客户端仓保留源码副本（`packages/contracts`），由私有仓发版后同步 |
| 品牌图标 `icon.png` / `brand-icon.ts` | 放进 contracts 包（`@mengbot/contracts/brand`） |
| 部署机密钥 / env | 不进任何仓，留在服务器 `/etc/*.env` |
| 文档 / 操作手册 | 主仓 `docs/`，云端仓只放 API 契约 |

### 公开仓的红线（客户端开源时不能带出去）

| 禁止进公开仓 | 原因 |
|---|---|
| `server/pay/` | 支付/账号/OIDC/管理台全部逻辑，含套餐与限流策略 |
| `deploy/{pay,baidu,hk,edge}/` | 服务器地址、部署脚本、env 文件名 |
| `apps/market/` `apps/prompt-mall/` | 商城与开箱城的服务端与数据 |
| 任何 `.env` / 密钥 / token | 直接泄漏 |

现状已满足（公开仓无上述内容）；拆仓时用 `git subtree split` 只取客户端路径，天然不会带出去。

## 八、CI 与权限

每个仓独立：

```yaml
# .github/workflows/ci.yml（云端仓示例）
on:
  push: { branches: [main] }
  pull_request: {}
jobs:
  pay:
    steps:
      - pnpm install
      - pnpm exec tsc --noEmit -p server/pay
      - pnpm exec vitest run server/pay
      - docker build -t mengbot-pay:ci .
```

权限：② 仓只允许 @cloud-team 合并；③④ 可对外开放 PR。

## 九、现在就做 vs 以后做

**现在做（低风险）**：
1. `contracts` 改成可发布包（本仓内完成，不影响运行）；
2. 加 `CODEOWNERS` 与路径过滤 CI（拆不拆仓都有用）；
3. 建 ③④ 两个空仓并 `subtree split` 推上去（纯增量，不删原目录）。

**以后做（需要窗口）**：
4. ② 云端拆出（要改部署脚本路径、重启 pay）；
5. 主仓删目录。

## 十、如果你现在不想拆

单仓也完全可行，只要做到：

```
CODEOWNERS 分区 + CI paths 过滤 + contracts 保持独立包
```

这三点做完后，将来要拆随时能拆（因为边界已经是硬的）。
