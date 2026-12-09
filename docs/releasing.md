# 发版（Release）流程

面向对象：要把一个版本从 main 推到 GitHub Releases 的人。本文只写**这个仓库现在的实际行为**，与
`.github/workflows/release.yml` 对得上；文末列出当前仍然缺失的部件。

## 1. 触发

| 方式 | 条件 | 结果 |
|---|---|---|
| push 到 main | 且本次 push **改了 `package.json`**（paths 过滤） | 走完整发版 |
| 手动 `workflow_dispatch` | 输入 `ref`（默认当前分支）、`publish`（默认 false）、`ship_without_ci`（紧急用） | 走完整发版 |

第一道闸：`prepare` 里比较 push 前那个 commit 的 `package.json` 版本与当前版本，**没变就跳过整个发版**。
所以「改代码不发版」直接推就行；「发版」必须 bump `version`。

第二道闸：canonical 仓里已有同名的**非 draft** release 就拒绝重跑（版本号一旦发布不可重建）。

## 2. 必需的仓库 secrets

| secret | 用途 | 必需 |
|---|---|---|
| `MAC_CERT_P` | macOS 签名证书（base64 p12） | 是（要出 mac 包） |
| `MAC_CERT_PASSWORD` | 上面那张证书的密码 | 是 |
| `APPLE_API_KEY_P` | App Store Connect API key（.p8 内容） | 是（公证） |
| `APPLE_API_KEY_ID` | 对应 key id | 是 |
| `APPLE_API_ISSUER_ID` | 对应 issuer | 是 |
| `RELEASES_PAT` | 旧更新器镜像仓 `mengbot-releases` 的写权限 | **可选**，见 §4 |

Windows 官网包的签名是**另一条线**、默认关闭：见 [signing-windows.md](signing-windows.md) 与
`build/electron-builder.signing.yml`，不配也能出包（用户会看到 SmartScreen「未知发布者」）。

## 3. CI 门

`assemble` 之前有一个 `ci` job：只接受**该 commit 的 CI 绿**（同一 tree 的 run 也算；只有版本号变化的
bump commit 可以继承父提交的绿）。判定逻辑在 `scripts/release-ci.mjs`：它读
`/actions/workflows/ci.yml/runs`，必要时在 `release-ci/v<version>` 分支上补跑一次。

**这意味着 `.github/workflows/ci.yml` 必须存在**，否则永远拿不到 CI 结论，发版会卡在这一步
（见 §6）。

## 4. 旧更新器镜像（可选，现在默认关闭）

历史上每次发版会把这批资产原样镜像到 `EternalNight996/mengbot-releases`，供迁移前安装的客户端找到更新。
该仓已于 2026-12-08 归档删除，所以：

- 没有 `RELEASES_PAT` → `prepare` 打一条 notice 后继续，`assemble` 的镜像步骤整步跳过，
  「两份 draft 字节一致」和「发布后校验」两步只校验 canonical；
- 有 `RELEASES_PAT`（且该仓存在）→ 行为与过去完全一致。

判定收口在 job 级 `env.LEGACY_MIRROR_TOKEN`：所有碰 `mengbot-releases` 的步骤都以它为空/非空为条件。

## 5. 产物与校验

`assemble` 做四件事，任一失败即停：

1. **必需的资产清单**：`latest.yml` / `latest-mac.yml` / `latest-linux.yml`，以及 setup.exe、x64/arm64
   的 zip 与 dmg（含 `.blockmap`）、deb、AppImage，外加稳定名副本（`MengBot-setup.exe` 等）。
   数量不符也失败。
2. **feed 哈希对账**：逐个 `url` 算 sha512 与 size，必须与 yml 里写的一致。
3. **建/更新 canonical draft**（重跑保留人工改过的 release 说明）。
4. **发布**：只有 `inputs.publish = true` 才把 draft 转正并 `--latest`；随后按 tag 手动 dispatch
   `npm-package.yml`、`docker.yml`、`connector-release.yml`（因为 tag 由本 workflow 的 token 创建，
   GitHub 不会自动触发它们）。

默认留下 **draft** 让人复核，这是有意的：0.1.24 曾经以「看不见的 draft」状态卡过一轮。

## 6. 当前缺口（发 0.1.27 之前必须处理）

| 缺口 | 影响 |
|---|---|
| `docs/ci.md` 不存在 | `ci.yml`、`release-ci.mjs` 与 workflow 注释都指向它 |
| `devs-report-send` 的 HMAC 向量与实现不符 | CI 会红在这一例，发版门关着，直到拿 Cloud 仓 `server/bug-reports.ts` 对齐 |
| 7 个 tag 全指向导入提交 `b3018fc` 且是轻量标签 | updater 版本溯源无意义；新版本应打 annotated tag 指向真实 commit |

> 历史：`ci.yml`、`scripts/ci-scope.mjs` 与三个下游 workflow（npm-package / docker /
> connector-release）在仓库被压平成一个导入提交时丢失，已于 2026-12-09 从
> `_archive/mengbot-internal.tar.gz` 的同一份快照恢复。

## 7. 现在的推荐动作顺序

1. 修测试（electron OIDC 那批 + `devs-report` 的 HMAC 向量），让 `pnpm test` 能绿；
2. 补 `ci.yml`（install → typecheck → lint → i18n:check → vitest → electron node tests），把 `CI` 这个名字
   对齐 `release-ci.mjs` 的期望；
3. 补或删三个下游 dispatch workflow，二选一并写进本文；
4. `pnpm package:win:appx` 出 Store 包，按 [store-distribution.md](store-distribution.md) §8 真机过一遍；
5. bump 版本 → push（自动触发）或手动 dispatch `Release`，先看 draft，再 `publish`。
