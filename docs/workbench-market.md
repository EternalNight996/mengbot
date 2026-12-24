# 工作台签名分发与静态市场（host 后端）

本阶段只实现 **官方、免费、声明式** 工作台的分发闭环：静态市场目录 → host 校验并安装 → 动态目录/快照 → 固定版本绑定 → 升/回滚。不开放第三方代码、上传、审核、付费或账号云同步；安装是本机宿主全局状态，不写入其他成员的 bot。

## 1. 签名声明包（不是压缩包）

工作台 manifest 仍由 `shared/workbench/contract.ts` 的 `validateWorkbenchPackage` 严格校验。现有官方 manifest 已是自包含纯数据：名称、标语、首页/分组/任务文案、任务 prompt、专家角色指令、能力、工具选择器都在包内。host 使用 `server/workbench/official-copy.ts` 的英文规范文案编译官方 manifest；签名包里没有 i18n key、JS、HTML、SVG、脚本、任意资源或外链拉取。

签名包是单个规范化 JSON 文件：

```json
{
  "payload": {
    "format": "mengbot.workbench.release",
    "formatVersion": 1,
    "publisher": "official",
    "manifest": { "...": "完整 WorkbenchPackage" }
  },
  "sha256": "<sha256(canonicalJson(payload))，小写 hex>",
  "signature": {
    "alg": "ed25519",
    "keyId": "<host 已配置的 keyId>",
    "value": "<Ed25519 64 字节签名的标准 padding base64>"
  }
}
```

- 规范字节：复用 `shared/package-format.ts` 的 `canonicalJson`（键排序、无多余空白、UTF-8）。签名/摘要不在 `payload` 内。
- 签名输入：UTF-8 字节 `"mengbot.workbench.release.v1\n" + sha256(canonicalJson(payload))`。领域隔离防止其他协议的 Ed25519 签名被重放。
- 发布工具输出整个 envelope 的 canonical UTF-8 字节；`rawSha256` 是这些**实际文件字节**的 SHA-256。host 安装时也要求原始字节严格等于 canonical，因此重复键、非规范空白/转义直接拒绝。
- 上限：原始文件及 canonical payload 均 ≤ 512 KiB；未知的 envelope/payload/manifest/signature 字段全部拒绝；manifest 还必须通过当前 host facts（版本范围、权限、能力、工具、图标、引用/重复校验）。
- 首版仅 `publisher:"official"`、`source.kind:"official"`。没有任意 `eval`、脚本沙箱或客户端资源加载路径。

实现：`server/workbench/release.ts`（格式/信任 key/验签）、`server/workbench/publish.ts`（离线签名、构建静态渠道）。

## 2. 密钥与信任配置（默认 fail-closed）

仓库、构建产物和默认配置中**没有**生产或测试私钥/公钥。没有生产签名私钥就无法生成可被生产信任的包；没有配置受信公钥与市场 base 时，安装 API 返回 `market_unavailable`，不会伪装成功。

### 发布端（仅 CLI 进程环境）

- `MB_WORKBENCH_SIGNING_KEY`：Ed25519 私钥 PKCS#8 PEM 文本；或
- `MB_WORKBENCH_SIGNING_KEY_FILE`：仓库外私钥文件路径。两者同时存在时 inline 环境变量优先。
- `--key-id` 或 `MB_WORKBENCH_SIGNING_KEY_ID`：keyId，格式 `[a-z0-9][a-z0-9._-]{0,63}`。

私钥不会写进产物或日志。CI/运营机应把私钥放在仓库外的受控密钥库/挂载文件，只注入发布进程。测试只在临时目录运行时生成一次性 keypair。

### host 端（启动环境，之后改配置需重启 host）

- `MB_WORKBENCH_MARKET_URL`：唯一的受信静态市场 base。必须是 `https://…/`，或本机环回开发用的 `http://127.0.0.1…/`、`http://localhost…/`、`http://[::1]…/`。不能带用户名/密码/查询/片段；可带固定路径前缀（如 `https://cdn.example/mengbot/`）。
- `MB_WORKBENCH_TRUSTED_KEYS`：JSON 对象字符串，keyId → Ed25519 SPKI 公钥 PEM，例如运行环境的秘密配置中：

```json
{"official-2026":"-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n"}
```

空字符串/`{}` 表示未配置信任公钥。任何非法 keyId/PEM/非 Ed25519 公钥都会让信任配置整体失效。市场只在 base 与至少一个受信 key 都显式配置时启用。已安装 blob 必须能由**当前**信任 key 复验，否则本地目录按损坏 fail-closed。

## 3. 离线打包与静态渠道

```powershell
# 一键构建官方渠道：从 host 的规范官方 manifest 签名并生成索引
$env:MB_WORKBENCH_SIGNING_KEY_FILE = 'D:\outside-repo\workbench-signing.pem'
pnpm workbench:build-official --out D:\static-market-dist --key-id official-2026

# 从输入 manifest 构建渠道（可多个 --manifest；同 id 要发布多个版本时逐个列）
pnpm workbench:build-market --out D:\static-market-dist --key-id official-2026 --manifest .\a.json --manifest .\b.json

# 只签名单个 manifest 到指定文件（例如已有上传流水线）
pnpm workbench:pack --manifest .\a.json --out D:\signed\a.json --key-id official-2026
```

等价于 `node --experimental-strip-types scripts/workbench-market.ts <pack|build|build-official> …`。工具完全离线。`build*` 输出：

```text
<out>/files/workbenches/index.json
<out>/files/workbenches/<id>/<version>/<rawSha256>.json
```

把 `<out>/files/…` 整棵树原样部署到受信 base 下（不要重排/美化/改写产物字节），并把 host 的 `MB_WORKBENCH_MARKET_URL` 指向其根。构建可重复：同一 manifest/key 生成相同字节；已存在的不可变文件若字节不同会拒绝覆盖。**不要把 `<out>` 放在仓库默认发布物里，也不要把私钥放进静态目录。** 本轮未执行任何真实上传、部署或发版。

### 静态索引格式

`/files/workbenches/index.json` 也是纯 JSON：

```json
{
  "format": "mengbot.workbench.market",
  "formatVersion": 1,
  "items": [{
    "id": "official-short-video",
    "title": "…",
    "summary": "…",
    "versions": [{
      "version": "1.1.0",
      "rawSha256": "<实际签名文件字节 SHA-256>",
      "bytes": 1234,
      "path": "/files/workbenches/official-short-video/1.1.0/<rawSha256>.json"
    }]
  }]
}
```

索引本身不是信任根：它只负责发现。host 严格限制：索引 ≤ 256 KiB；items ≤ 128；每项 versions 1..64；未知字段、重复 id/版本/路径、非法 semver/hash/大小、非规范 path（含路径穿越或外部 URL）整体拒绝。下载的 release 还必须核对索引声明的 `bytes`、`rawSha256`、规范路径、canonical payload 摘要、Ed25519 签名、keyId、manifest 合法性，以及 manifest 的 id/version 与请求和索引一致。只有 host 配置的 base 能发起请求，客户端只传 id 和 strict semver version，不能传 URL/路径。

网络约束（`server/workbench/market.ts`）：只 GET、`redirect:"error"`、超时可配置（默认 8s）、非 2xx 拒绝、流式读取限大小（索引 256 KiB、单包 512 KiB）；不把原始异常、URL、文件系统路径、公钥/签名材料回显给客户端。

## 4. 本机不可变存储

位于 `DATA_DIR/workbenches/`（不下发、不写入仓库）：

```text
blobs/<rawSha256>.json   验签通过的原始 canonical 字节；按内容寻址，永不覆盖或删除其他版本
state.json               {format:"mengbot.workbench.state",formatVersion:1,workbenches:{<id>:{active:<installed version|null>,versions:{<version>:{rawSha256,sha256,keyId,installedAt}}}}}
<rawSha256>.pending.json 仅安装事务期间的崩溃恢复意图，不是可用版本
```

- 每次目录解析、回滚和启动后读取都重新读取并复验已引用的每个 blob：原始 hash、规范化、摘要、签名/受信 key、manifest contract、id/version/摘要/keyId 与 state 一致。`state.json` 严格校验字段、semver、内置版本下限、active 引用等。
- 安装顺序：校验 → 原子写 pending 意图 → 原子写不可变 blob → 原子 rename `state.json` → 删除 pending。绝不修改旧版本 blob。若写 state 失败则旧 state 保留并尽力清理新 blob/pending；若进程在 blob 已落盘、state 尚未替换时中断，pending 解释这个未提交 blob：旧 active 仍可用，未提交字节**不会被认领、列出或绑定**。没有 pending 解释的最终 blob 视为孤儿并整库 fail-closed；临时 `.tmp` 文件被忽略直至新操作替换。
- 损坏 state/blob、缺失 blob、孤儿、非普通文件/目录、意外目录项路径异常等使存储不可用并 fail-closed；不会悄悄退回内置版本来掩盖篡改，也不在错误体里暴露 `DATA_DIR`。
- 同 id+version：摘要相同 → 幂等成功（无状态变化）；摘要不同 → `version_conflict`。内置 id 不能安装等于或低于内置版本；只能安装严格更高的 semver 更新，内置版本始终保留为回滚基线。market-only official id 首次可安装任意严格 semver，之后 `/install` 只能严格升级。
- `/rollback` 只能切到当前仍完整验签的**更旧**已安装版本，或内置 id 的 bundled 基线；不能用它升回较新的已安装版（用 `/install` 重新激活，同版同摘要幂等）。market-only 无内置基线时不能回滚到不存在版本。不改写任何任务绑定快照。

实现：`server/workbench/store.ts`。语义版本只接受既有契约的严格 `x.y.z`（无 prerelease/build 标签）。

## 5. 动态目录与固定版本绑定

- `server/workbench/catalog.ts` 的 `WorkbenchCatalog` 是 host 的动态权威：
  - `resolve(id)`（新任务、启动/预检、画廊快照）：有验签通过的已安装 active 则用它，否则用 bundled builtin；market-only 需 active 已安装。
  - `resolveBound(id, version)`：先按冻结版本在所有已安装且完整验签的版本里解析，再解析版本恰好相等的 builtin。升级/回滚后旧线程继续用旧版本，不 silently rebind。
  - `snapshot()` 返回当前 active 全量 manifest 快照；存储异常时失败而不是给部分/降级结果。
- `shared/workbench/enforcement.ts` 的 `resolveWorkbenchTurnPolicy` 改用 `resolveBound(binding.workbenchId,binding.workbenchVersion)`，之后照旧核对任务/角色/工具/标题并生成 turn scope；`server/runtime/chat.ts` 用动态 runtime catalog。旧绑定若不完整或对应版本丢失/损坏仍 fail-closed。
- 工作台任务启动/预检绑定 active 版本；升级后新任务绑定新版，旧任务保留原版；回滚 active 只影响新任务/画廊，旧绑定（包括已回滚离开的新版）只要验证完整仍可解析。
- 启停仍由 `WorkbenchPrefsStore`（`workbench-prefs.json`）持久化；仅门禁新启动/预检，不阻止已有绑定会话继续运行，不覆盖用户选择。无需重启进程即可看到新 active。
- 路由和聊天宿主都以动态 catalog 为准；首阶段客户端画廊仍可能读 compiled builtins，UI 代理接下方快照后切换。

## 6. Host HTTP API（均已走宿主认证；稳定错误体 `{code,error}`）

成功响应：

- `GET /api/workbenches` → `200 {"workbenches":[CatalogEntry…]}`
  ```ts
  interface CatalogEntry {
    manifest: WorkbenchPackage;        // 完整可用快照（文案/任务/角色/工具引用全含）
    origin: "builtin" | "market";
    active: true;
    digest?: string;                   // 仅 market active：payload 摘要
    rawSha256?: string;                // 仅 market active：原始签名文件字节 SHA-256
  }
  ```
  顺序：内置/被更新的官方 id（active 替代 builtin 项），随后按 id 排序的 market-only active。被回滚到内置基线时该项 `origin:"builtin"`、无摘要；旧已安装版本仍保留供旧绑定使用。
- `GET /api/workbenches/market` → `200 {"available":true,"workbenches":[MarketItem…]}`。host 每次代取真实静态索引并标注本地状态：
  ```ts
  interface MarketItem {
    id: string; title: string; summary: string;
    versions: { version:string; rawSha256:string; bytes:number;
                installed:boolean; active:boolean; builtin:boolean }[];
    installed: boolean;                // 至少有一个 market 版本已安装
    active: boolean;                   // 有 active 版本（含内置基线）
    activeVersion: string | null;
    activeSource: "builtin" | "market" | null;
    builtinVersion: string | null;
    latestVersion: string;
    updateAvailable: boolean;          // latest 严格高于当前 activeVersion
  }
  ```
  `installed` 表示已安装记录；active 标志逐版本给出。回滚到 builtin 时若索引没列出 builtin 版本，`activeVersion` 仍为 builtin 版本、但索引内版本均 `active:false`，UI 以 `activeSource/activeVersion` 为准。不返回任意 URL/路径；不缓存安装状态。
- `POST /api/workbenches/install`，body **只能是** `{"id":"<lower-kebab>","version":"<strict x.y.z>"}`（其他字段/类型/`latest`/路径/URL → 400 `bad_request`）。版本必须存在于刚取得的受信索引中，否则 404 `release_not_found`。成功 `200 {"ok":true,"id":…,"version":…,"idempotent":boolean}`。
- `POST /api/workbenches/rollback`，同一 strict body，纯本地不触网。成功 `200 {"ok":true,"id":…,"version":…,"idempotent":boolean}`。

常见错误状态/码：

| HTTP | code | 含义 |
|---|---|---|
| 400 | `bad_request` | body 非严格 `{id,version}` 或格式不合法 |
| 404 | `release_not_found` | 索引/市场没有该 id+version |
| 422 | `release_invalid` | 下载字节、大小、hash、canonical、签名、keyId、manifest、id/version 任一不符 |
| 502 | `market_invalid` | 配置的市场返回坏索引（字段/路径/重复/超限等） |
| 503 | `market_unavailable` | 未配置受信 base/key，或上游/超时/非 2xx/流中断 |
| 409 | `version_conflict` | 同版不同摘要、低于/等于内置版本、与已装记录冲突 |
| 409 | `downgrade_not_allowed` | `/install` 试图降到当前 active 以下 |
| 409 | `rollback_not_allowed` | 回滚目标不是更旧版本（或 market-only 无基线可用） |
| 404 | `version_not_installed` | 回滚目标既不是已装版本也不是内置基线 |
| 503 | `store_invalid` / `store_unavailable` | 本地目录完整性失败/存储不可写；不会回显路径或原始异常 |

既有 `/api/workbenches/prefs`、`/tasks`（GET 预检/POST 启动）、`/projects…`、artifacts API 保持原形状与 Team Cloud visibility。安装只影响本机全局可用的工作台目录。

## 7. 给画廊/商城 UI 代理的接口注意点

- 动态数据源：`GET /api/workbenches` 的 `entry.manifest` 直接替代客户端 compiled builtins 作为「已可用工作台」快照；保留 `origin/active/digest/rawSha256` 用于标识来源。不要把 manifest 当第二套 i18n key 解析：包内是具体规范文案。
- 市场页读 `GET /api/workbenches/market`；安装按钮只提交 `{id,version}`，成功后刷新以上两个 GET（以及需要时任务预检）。回滚成功同样刷新快照/市场标注。
- 市场不可用（503/502）显示真实不可用/重试，不显示“已安装”；`updateAvailable` 只表示有更高版本可装。索引可能没有内置版本条目，逐版本 `active` 可能全 false，以 `activeSource/activeVersion` 为准。
- 任务启动/预检/绑定/运行时仍由 host 决定；UI 不应提交版本、工具、角色或作用域。旧任务列表仍显示其冻结标题/角色，升级/回滚不要求也不允许重绑。
- 当前轮未改任何商城/画廊 UI、旧 pay market 类型或 `apps/market` 构建；没有新增上传/审核/付费/第三方代码入口。

## 8. 验证与尚未具备的生产条件

`server/workbench/workbench-market.e2e.test.ts` 使用真实 CLI 发布器、运行时临时生成 Ed25519 keypair、真实 Node HTTP server（127.0.0.1 随机端口）、真实磁盘临时 `DATA_DIR` 与真实网络栈，覆盖：发现/安装/重启重新验签/偏好门禁/严格更新/内置和市场独占 ID 回滚/冻结绑定、篡改原始字节/签名/keyId/envelope/manifest 未知字段/id/version 不匹配、索引坏 JSON/路径穿越/外部 URL/未知字段/重复/超限/大小或哈希不符、同版改内容/覆盖 builtin/降级、非 2xx/重定向/超时、临时写残留、崩溃 pending 恢复、坏 state/坏旧 blob/孤儿/异常路径与错误体不泄漏路径。现有 workbench contract/runtime/policy/enforcement/projects/routes 测试同步回归。

**上线前仍缺（本轮明确未做）**：

1. 生成并离线保管真实 Ed25519 生产签名私钥（仓库外），确定 keyId 与轮换策略；
2. 把对应公钥通过 `MB_WORKBENCH_TRUSTED_KEYS` 注入生产 host，把真实 HTTPS 静态市场 base 配入 `MB_WORKBENCH_MARKET_URL`；
3. 用生产私钥实际构建官方渠道、评审真正要发布的版本清单，并部署静态 `files/` 到受信 CDN/站点（需另行批准；本轮无网络发布/上传）；
4. UI 画廊从 compiled builtins 切到动态快照（后续 UI 代理）；客户端本地化如需保留，仅做纯视觉标签，不要改变 host 持有/校验的规范文案与绑定。
