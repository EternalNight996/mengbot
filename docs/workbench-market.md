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

发布工具生成索引时，每个 id 的 `title`/`summary` 取该批签名清单中 semver 最新版本的 `name`/`tagline`；`versions` 按 semver 升序。索引本身不是信任根：它只负责发现。host 严格限制：索引 ≤ 256 KiB；items ≤ 128；每项 versions 1..64；未知字段、重复 id/版本/路径、非法 semver/hash/大小、非规范 path（含路径穿越或外部 URL）整体拒绝。下载的 release 还必须核对索引声明的 `bytes`、`rawSha256`、规范路径、canonical payload 摘要、Ed25519 签名、keyId、manifest 合法性，以及 manifest 的 id/version 与请求和索引一致。只有 host 配置的 base 能发起请求，客户端只传 id 和 strict semver version，不能传 URL/路径。

网络约束（`server/workbench/market.ts`）：只 GET、`redirect:"error"`、超时可配置（默认 8s）、非 2xx 拒绝、流式读取限大小（索引 256 KiB、单包 512 KiB）；不把原始异常、URL、文件系统路径、公钥/签名材料回显给客户端。

## 4. 本机不可变存储

位于 `DATA_DIR/workbenches/`（不下发、不写入仓库）：

```text
blobs/<rawSha256>.json   验签通过的原始 canonical 字节；按内容寻址，永不覆盖或删除其他版本
state.json               {format:"mengbot.workbench.state",formatVersion:1,workbenches:{<id>:{active:<installed version|null>,versions:{<version>:{rawSha256,sha256,keyId,installedAt}}}}}
<rawSha256>.pending.json 仅安装事务期间的崩溃恢复意图，不是可用版本
```

- **故障隔离，不再连坐**：`state.json` 只做结构校验（字段、格式版本、semver 形状、记录形状）；不再把当前内置版本下限或 active 指向的记录是否存在当作整库结构条件。每个已装记录独立读取/复验：原始 hash、规范化、摘要、Ed25519 签名与**当前**受信 key、manifest contract 与当前 host facts、id/version/摘要/keyId 与 state 一致。任何一项失败只把该版本标为 `invalid`（原因内部归类为缺 blob、坏 blob、key 不可信、签名、manifest/host 不兼容、state 失配），不阻止其他有效版本解析/安装/回滚/激活，也不删除其字节。`state.json` 本身不可解析/字段非法、意外目录项、非普通文件/目录、无 pending 解释的孤儿等才是结构性 `store_invalid`；此时仅已装库不可用，**内置 catalog 始终独立可用**。
- **缺/错 key**：所有已装记录因当前受信 key 不可验证时只是逐版本不可用；内置仍正常，`DATA_DIR/workbenches` 状态与 blob 不改。把正确公钥重新注入并重启 host 后，同一数据自动恢复验签与原先 active；无需重装。
- 安装顺序：校验 → 原子写 pending 意图 → 原子写不可变 blob → 原子 rename `state.json` → 清理 pending。绝不改写其他版本 blob。若写 state 失败：只有确认新 blob 已不存在才允许删除 pending；若 blob 删除失败则**保留 pending 与 blob 两者**，由 pending 解释未提交 blob，旧 active 仍可用且未提交字节不被认领、列出或绑定。若进程在 blob 已落盘、state 尚未替换时中断，同样由 pending 解释；临时 `.tmp` 文件忽略。成功提交后清理同一 `(id,version)` 的旧 pending：包含旧 blob 遗留则一并移除，无法移除时保留成对文件并按过期意图忽略，绝不再让整库永久 invalid。没有 pending 解释的最终 blob 才视为结构性孤儿。
- 有效 active 计算（新任务/画廊）：内置 id 只接受**当前验签且 host 兼容、版本严格高于当前内置基线**的 active 记录；active 为空、指向无效/缺失记录、版本低于或等于新内置基线、或 key 暂时不可信时，有效 active 回退当前内置版本。market-only id 无内置 fallback，active 无效时暂时没有 active（可用离线 `/activate` 选另一个已验签版本恢复）。
- 同 id+version：已有记录摘要相同且仍有效 → 幂等；摘要不同（即使旧记录已损坏）→ `version_conflict`，绝不静默换内容。已有记录损坏但摘要/原始 raw hash 完全一致时，可在文件验签/兼容后修复该 blob 并重新激活，不改其他版本。新装内置 id 必须严格高于当前内置版本；market-only official id 首次任意严格 semver，之后 `/install`/`/activate` 不降级。
- `/rollback` 只能切到当前仍完整验签且高于内置基线的**更旧**已安装版本，或内置 id 的 bundled 基线；不能用它升回较新版本；目标损坏返回 422 `installed_version_invalid`。`/activate` 是独立的离线恢复/升级入口（见 API）：只激活已完整验签且高于当前有效 active 的已装版本；降级只能走 `/rollback`。不改写任何任务绑定快照。

实现：`server/workbench/store.ts`。语义版本只接受既有契约的严格 `x.y.z`（无 prerelease/build 标签）。

## 5. 动态目录与固定版本绑定

- `server/workbench/catalog.ts` 的 `WorkbenchCatalog` 是 host 的动态权威：
  - `resolve(id)`（新任务、启动/预检、画廊快照）：使用有效 active（见上）；无有效已装版本时用 bundled builtin。**已装库结构性 invalid 时仍返回 bundled，不抛错、不隐藏内置。**
  - `resolveBound(id, version)`：按冻结版本解析。内置绑定在已装库结构损坏时仍可解析 bundled；正常结构下按记录独立判断：该版本已装记录存在但 `invalid`（坏 blob/不可信 key/host facts 不兼容/state 失配）→ **fail-closed**，即使 bundled 也有同版本也不回退；记录有效且只有已装版本 → 用它（包括低于新内置基线的兼容旧签名版，仅供旧绑定）；已装记录与 bundled 恰好同版本且 canonical manifest 完全相同 → 安全返回 bundled；同版本但内容不同 → 版本绑定没有内容指纹可区分，**一律 fail-closed（ambiguous）**，不静默换内容。没有已装记录时才返回版本匹配的 bundled。
  - `snapshot()` 返回当前有效 active 全量 manifest 快照；已装库结构损坏时返回全部 bundled 条目，而非错误或空目录。
- `shared/workbench/enforcement.ts` 的 `resolveWorkbenchTurnPolicy` 改用 `resolveBound(binding.workbenchId,binding.workbenchVersion)`，之后照旧核对任务/角色/工具/标题并生成 turn scope；`server/runtime/chat.ts` 用动态 runtime catalog。旧绑定对应版本损坏/不兼容/同版本内容歧义时仍 fail-closed，其他版本与其他工作台不受影响。
- 工作台任务启动/预检绑定 active 版本；升级后新任务绑定新版，旧任务保留原版；回滚 active 只影响新任务/画廊，旧绑定（包括已回滚离开的新版）只要验证完整仍可解析。
- 启停仍由 `WorkbenchPrefsStore`（`workbench-prefs.json`）持久化；仅门禁新启动/预检，不阻止已有绑定会话继续运行，不覆盖用户选择。无需重启进程即可看到新 active。
- 路由和聊天宿主都以动态 catalog 为准；客户端画廊/工作台 home 已改为按下方快照渲染（见第 10 节）。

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
  顺序：内置/被更新的官方 id（有效 active 替代 builtin 项），随后按 id 排序的 market-only 有效 active。被回滚到内置基线、active 无效/缺 key/低于等于新内置基线时该项 `origin:"builtin"`、无摘要；旧已安装版本字节仍保留，兼容且非歧义的版本仅供旧冻结绑定解析。已装库结构损坏时本接口仍 `200` 返回全部内置工作台。
- `GET /api/workbenches/market` → `200 {"available":true,"workbenches":[MarketItem…]}`。host 每次代取真实静态索引并标注本地状态：
  ```ts
  interface MarketItem {
    id: string; title: string; summary: string;
    versions: { version:string; rawSha256:string; bytes:number;
                installed:boolean; active:boolean; builtin:boolean; usable:boolean }[];
    installed: boolean;                // 至少有一个 market 版本已安装
    active: boolean;                   // 有 active 版本（含内置基线）
    activeVersion: string | null;
    activeSource: "builtin" | "market" | null;
    builtinVersion: string | null;
    latestVersion: string;
    updateAvailable: boolean;          // latest 严格高于当前 activeVersion
  }
  ```
  `installed` 表示存在已安装记录（即使当前损坏/缺 key）；`usable` 表示该版本现在能生效（记录已验签且 host 兼容，或它就是 bundled 版本）；`active` 只标当前有效 active。缺 key/坏 blob/host 不兼容的记录会 `installed:true, usable:false, active:false`，内置仍 active。回滚到 builtin 时若索引没列出 builtin 版本，`activeVersion` 仍为 builtin 版本、但索引内版本均 `active:false`，UI 以 `activeSource/activeVersion` 为准。不返回任意 URL/路径；不缓存安装状态。市场索引需要可用受信通道；未配置/无有效 key 时 503 `market_unavailable`，已装库结构损坏时 503 `store_invalid`；均不影响 `GET /api/workbenches` 显示内置。
- `POST /api/workbenches/install`，body **只能是** `{"id":"<lower-kebab>","version":"<strict x.y.z>"}`（其他字段/类型/`latest`/路径/URL → 400 `bad_request`）。版本必须存在于刚取得的受信索引中，否则 404 `release_not_found`。成功 `200 {"ok":true,"id":…,"version":…,"idempotent":boolean}`。
- `POST /api/workbenches/rollback`，同一 strict body，纯本地不触网。成功 `200 {"ok":true,"id":…,"version":…,"idempotent":boolean}`。
- `POST /api/workbenches/activate`，同一 strict body；**需管理员 scope**，纯本地不触网、不需要市场配置。只可激活仍完整验签且严格高于当前有效 active 的已装版本（内置 id 还必须高于当前内置基线）；成功 `200 {"ok":true,"id":…,"version":…,"idempotent":boolean}`。它可用于离线切回已装的更高版，或在原 active blob 损坏、有效 active 已回退 builtin 时激活另一个仍有效的已装版本恢复；较旧目标返回 409 `rollback_not_allowed`（降级用 `/rollback`），损坏目标 422 `installed_version_invalid`，缺失 404 `version_not_installed`。
- `POST /api/workbenches/reset-installed`，无请求体；**需管理员 scope**。仅处理 `DATA_DIR/workbenches`：若存在，将其原子 rename 到同父目录的隔离备份 `workbenches.quarantine-<timestamp>-<random>`，不递归删除、不碰 `bots.json`、消息、projects、`workbench-prefs.json`、附件等外部数据。成功 `200 {"ok":true,"reset":boolean,"backupCreated":boolean}`（目录不存在时两者 false）；响应不含任何绝对路径。成功后当前 runtime/store/catalog 立即以空已装库工作，内置正常，可重新安装。rename 失败返回 503 `store_unavailable` 且不退回删除；不会自动恢复旧备份。

常见错误状态/码：

| HTTP | code | 含义 |
|---|---|---|
| 400 | `bad_request` | body 非严格 `{id,version}` 或格式不合法 |
| 403 | `admin_required` | `/activate` 或 `/reset-installed` 缺少管理员 scope |
| 404 | `release_not_found` | 索引/市场没有该 id+version |
| 422 | `release_invalid` | 下载字节、大小、hash、canonical、签名、keyId、manifest、id/version 任一不符 |
| 422 | `installed_version_invalid` | rollback/activate 选中的已装版本验签、blob、state 或 host facts 校验失败 |
| 502 | `market_invalid` | 配置的市场返回坏索引（字段/路径/重复/超限等） |
| 503 | `market_unavailable` | 未配置受信 base/key，或上游/超时/非 2xx/流中断 |
| 409 | `version_conflict` | 同版不同摘要、低于/等于内置版本、与已装记录冲突 |
| 409 | `downgrade_not_allowed` | `/install` 试图降到当前 active 以下 |
| 409 | `rollback_not_allowed` | 回滚目标不是更旧版本（或 market-only 无基线可用） |
| 404 | `version_not_installed` | 回滚目标既不是已装版本也不是内置基线 |
| 503 | `store_invalid` / `store_unavailable` | 已装库结构完整性失败/存储不可写；`GET /api/workbenches` 仍返回 bundled，`/reset-installed` 可恢复结构损坏；不会回显路径或原始异常 |

既有 `/api/workbenches/prefs`、`/tasks`（GET 预检/POST 启动）、`/projects…`、artifacts API 保持原形状与 Team Cloud visibility。安装只影响本机全局可用的工作台目录。

## 7. 给画廊/商城 UI 代理的接口注意点

- 动态数据源：`GET /api/workbenches` 的 `entry.manifest` 直接替代客户端 compiled builtins 作为「已可用工作台」快照；保留 `origin/active/digest/rawSha256` 用于标识来源。不要把 manifest 当第二套 i18n key 解析：包内是具体规范文案。
- 市场页读 `GET /api/workbenches/market`；安装按钮只提交 `{id,version}`，成功后刷新以上两个 GET（以及需要时任务预检）。回滚、管理员激活或重置成功同样刷新快照/市场标注。
- 市场不可用（503/502）显示真实不可用/重试，不显示“已安装”；`installed:true` 但 `usable:false` 表示本机记录当前验签/host 不兼容（例如缺 key），不要显示成可用 active，也不要自动卸载。`updateAvailable` 只表示有更高版本可装。索引可能没有内置版本条目，逐版本 `active` 可能全 false，以 `activeSource/activeVersion` 为准。
- `/rollback` 只向下；需要离线切回已安装的更高版本时由管理员调用 `POST /api/workbenches/activate`（body 同 `{id,version}`）。`/reset-installed` 是管理员恢复入口，不是普通卸载按钮；UI 可不在普通市场页暴露，或明确二次确认并仅对管理员显示。
- 任务启动/预检/绑定/运行时仍由 host 决定；UI 不应提交版本、工具、角色或作用域。旧任务列表仍显示其冻结标题/角色，升级/回滚不要求也不允许重绑。
- 当前轮未改任何商城/画廊 UI、旧 pay market 类型或 `apps/market` 构建；没有新增上传/审核/付费/第三方代码入口。

## 8. 运维恢复 Runbook

### 8.1 密钥轮换 / 缺 key

1. 旧公钥在轮换窗口内继续保留于 `MB_WORKBENCH_TRUSTED_KEYS`，同时加入新公钥；重启 host 让信任配置生效。用新私钥/keyId 签新版本并发布；已装旧签名在旧公钥仍在时可验证，新装版本用新公钥验证。
2. 只有确认不再需要验证对应旧已装版本后，才从受信映射移除旧公钥。若只是漏配/配错 key：内置仍可用，数据完全不删；恢复正确公钥并重启即可让原已装 active 回归。不要用 reset 处理单纯缺 key，否则会把可恢复的已装版本移动进隔离备份。
3. 已装版本 `keyId` 不在当前受信映射时只隔离该版本；绑定旧任务的 turn fail-closed，不会退回同版本 bundled 或执行未验证内容。

### 8.2 内置基线上调

- 新 bundled 版本严格高于已装 active：正常重启后新任务/画廊用新 builtin；已装高版仍可用。若内置升到与某个已装签名版本相同：有效 active 总是 bundled（绝不同版覆盖）；兼容的旧签名版本低于基线时只供其冻结绑定解析。同版本若 bundled 与旧签名内容不同，该 id+version 的旧式绑定（仅含 id+version，无内容指纹）按歧义 fail-closed，其他版本/工作台继续。若确认要让该内置版本可启动新任务，管理员先在评审后执行 `reset-installed`（隔离旧已装）或发布一个与旧签名内容完全一致的 bundled（canonical manifest 相同才视作无歧义）；不要手改 state 把旧记录丢掉。
- 内置升到更高新版本使旧已装记录低于/等于基线时，`state.json` 保留旧记录与 blob，不因旧版不再 active 而报结构损坏；旧绑定是否可运行仅取决于该旧版本当前仍验签且 host facts 兼容、且不与 bundled 同版本异内容。

### 8.3 单个已装记录损坏 / host facts 不兼容

- 坏签名、缺/坏 blob、key 暂不可信、host 范围/能力不兼容：只有该版本标记无效，旧绑定 fail-closed；其他有效版本、内置、市场发现及新装健康版本继续。`rollback`/`activate` 到无效目标返回 422 `installed_version_invalid` 且不改 state。
- 若无效的是原 active：内置 id 自动回退 bundled；market-only 无 active。可离线 `/activate` 另一个已验签且高于内置基线的已装版本恢复；或安装严格更高健康版；或对同一版本、同一摘要与 raw bytes 的签名包重装修复 blob。不可修复时用管理员 reset，将整个旧库移入隔离备份后重装。

### 8.4 结构性损坏 / 不可恢复库

- 症状：`GET /api/workbenches` 仍返回 bundled（正常），但 `GET /api/workbenches/market`、`/install`、`/rollback`、`/activate` 对已装库返回 503 `store_invalid`；常见原因是 `state.json` 非 JSON/字段非法、意外路径/目录、无 pending 解释的孤儿 blob。已装绑定无法确认时不执行，内置继续可用。
- 管理员（host `/activate`/`/reset-installed` 需 admin scope）调用 `POST /api/workbenches/reset-installed`（无 body）。store 在互斥锁内只对 `DATA_DIR/workbenches` 做同父目录原子 rename 到 `workbenches.quarantine-<timestamp>-<random>`，不删除；响应 `{ok:true,reset:true,backupCreated:true}` 不含路径。失败则 503 且不会删数据。
- 成功后当前进程无需重启：catalog 立即看到空已装库并正常提供内置；市场可重新安装。旧已装版本冻结的绑定在重装对应同版同内容前保持 fail-closed。`bots.json`、消息库、projects、`workbench-prefs.json`、附件等均未被 reset 触碰；需要人工取证/恢复时在主机文件系统找到隔离备份目录另行处理，不要直接把损坏目录放回运行路径。`reset-installed` 再次调用且无已装目录时幂等返回 `reset:false,backupCreated:false`。

## 9. 验证与尚未具备的生产条件

`server/workbench/workbench-market.e2e.test.ts` 使用真实 CLI 发布器、运行时临时生成 Ed25519 keypair、真实 Node HTTP server（127.0.0.1 随机端口）、真实磁盘临时 `DATA_DIR` 与真实网络栈。除原有签名/市场/升级回滚/篡改/索引/超时/路径攻击外，新增真实磁盘+新 runtime 覆盖：内置基线升到同版异内容（active 回 bundled、歧义旧绑定 fail-closed、同内容不歧义）、更高基线（旧兼容签名仅冻结绑定可用、新任务用新内置）、缺/错 key（内置可用、数据不变、恢复 key 自动恢复 active）、host facts 不兼容单版本隔离且其他有效版继续、坏旧 blob 时安装/回滚其他版本不受阻、管理员 reset 原子隔离并保留外部哨兵文件、pending 无/有旧 blob 两态重签清理、写 state 与 blob 删除故障注入（两者保留或两者清理、重启有效）、离线 `/activate` 与坏 active 恢复、CLI 索引 title/summary 取最新版。现有 workbench contract/runtime/policy/enforcement/projects/routes 测试同步回归。

**上线前仍缺（本轮明确未做）**：

1. 生成并离线保管真实 Ed25519 生产签名私钥（仓库外），确定 keyId 与轮换策略；
2. 把对应公钥通过 `MB_WORKBENCH_TRUSTED_KEYS` 注入生产 host，把真实 HTTPS 静态市场 base 配入 `MB_WORKBENCH_MARKET_URL`；
3. 用生产私钥实际构建官方渠道、评审真正要发布的版本清单，并部署静态 `files/` 到受信 CDN/站点（需另行批准；本轮无网络发布/上传）；
4. ~~UI 画廊从 compiled builtins 切到动态快照~~（已完成，见第 10 节）；真正上线仍需完成上面 1–3 的生产密钥/渠道配置。

## 10. 客户端 UI 接入（应用商城「工作台」页签 + 动态画廊）

- 客户端目录层 `src/lib/workbench-catalog.ts`：`GET /api/workbenches` 是唯一「已可用工作台」来源。按最小 shape 严格解析（manifest 的 id/name/tagline/icon/version/capabilities/tools/home.hero/groups/tasks/experts 等），畸形应答进入 `error` 而不是空列表；快照 `{status, entries, error, refreshing}` 可订阅（`useWorkbenchCatalog`）和强制刷新（`loadWorkbenchCatalog(true)`）。首次加载、失败、成功空列表三态分开；刷新失败保留上次成功条目并显示可重试横幅。
- `WorkbenchPage.tsx`：画廊卡片、各工作台 home、任务卡、角色、能力与图标都来自 snapshot 的 active manifest；home 以 id+version+digest/rawSha256 为 key，active 变化后重新挂载并按新 manifest 重新预检/加载项目。图标只映射白名单 8 个 lucide 图标，未知或不允许的 key 回退 `layout-grid`。内置中文翻译只由 `workbenchForDisplay` 在 `origin:"builtin"` 且 id+version 与内置一致时覆盖描述性文案；id、task/role id、tools、prompt 等仍取 host 快照。市场 release 原文按纯数据展示，绝不走 `t()`。任务的启动/预检/绑定/开关仍只走既有 `workbench-api.ts`，客户端不提交版本/角色/工具；已绑定会话条继续只读 `task.workbench` 冻结快照，升级/回滚不重绑旧任务。
- 应用商城新增独立页签「工作台」（`marketHub.tab.workbenches`，`MarketHubTab = skills|apps|templates|mcp|workbenches`），组件 `WorkbenchMarketPanel.tsx`，不复用旧 `MarketItemKind`/`market-install.ts` 安装分支。该页签下隐藏社区投稿/我的投稿/社区仓库入口；顶部保留既有「市场/本地」切换与搜索，本地侧列出宿主当前 active 目录。
- 市场侧客户端 `src/lib/workbench-market.ts`：只新增 `GET /api/workbenches/market` 与 `POST /api/workbenches/{install,rollback,activate}`（请求体仅 `{id,version}`）。`available:false` 或 503 `market_unavailable` 显示「未配置或不可达，内置仍可用」；`market_invalid`、`store_invalid`、`store_unavailable`、403 `admin_required`、409/422/404 等错误码映射为本地化说明并保留重试。普通界面不提供 `reset-installed`。
- 卡片展示 `title`/`summary`（纯文本）、`latestVersion`、`builtinVersion`、`activeVersion`/`activeSource`、`updateAvailable`、整体 `installed` 及逐版本 `installed/builtin/usable/active` 标记。按钮由 `workbenchMarketActionPlan` 按真实 flags + 严格 semver 推导：
  - `install vX`：仅当 `latestVersion` 在索引中没有任何本机记录（`!installed`）且严格高于当前 active（或无 active）；有 active 时文案为「更新到 vX」。
  - `activate vX`：仅 `installed && usable` 且严格高于 active 与内置基线的最高已装版本（纯离线；从内置基线恢复已装新版走它）。
  - `rollback vX`：仅 `activeSource:"market"` 时，目标为 active 之下、内置基线之上的有效已装版本，或内置基线本身（即使索引未列出该版本，只要 `builtinVersion` 更低也可回滚）；每个合格目标一个按钮。
  - `installed:true && usable:false`：版本行明确标注「损坏或不可验证」，卡片说明本地记录当前不可用；正常按钮不会以它为目标（不激活、不回滚、不重复安装）。
- 执行反馈：点击后按钮 `aria-busy`、禁用市场按钮并在 ref 防重复；只有宿主返回 `{ok:true,id,version,idempotent}` 才显示成功，随后并行刷新 `GET /api/workbenches`（强制）与 `GET /api/workbenches/market`。失败不改任何本地状态，在卡片内显示本地化原因与「重试」。成功后订阅同一 catalog 快照的画廊/已打开 home 随之显示新 active。
- i18n：新外壳文案仅加入 `src/locales/en.json` 与 `zh.json`；其余语言经 `t()` 回退英文。宿主 manifest/索引 title/summary 不经过 `t()`。
- 测试与验证：新增 `src/lib/workbench-catalog.test.ts`、`src/lib/workbench-market.test.ts`、`src/components/WorkbenchMarket.flow.test.ts`（happy-dom，真实 catalog + market 客户端 + 真实画廊/市场面板，仅脚本化 `api`/prefs）；`Workbench.flow.test.ts` 改用宿主快照 mock；`MarketHubPanel.test.ts` 增加页签用例。定向 11 个测试文件 143 用例通过；`tsc -b --force`、`tsc -p tsconfig.server.json`、`vite build` 通过；改动文件 `oxlint --deny-warnings` 0 warning。`i18n:check` 在改动前已有大量旧 key 的 stale 翻译（非本轮引入），新增 key 仅 en/zh 是既定回退策略。未在真实 Electron 窗口里手工点验，UI 闭环由上述 happy-dom 流程测试和构建覆盖。

### 10.1 复核加固（第二轮 UI 提交）

- **刷新中/失败时不再把旧 active 当当前版本**：`WorkbenchPage` 的 home 在 catalog `status:"error"` 或 `refreshing:true` 时不再挂载 `WorkbenchHomeView`——不显示旧版本号/旧任务卡、不发预检、不可启动；刷新中显示阻断提示，失败显示阻断错误与重试（`workbench.home.catalogError`），重试成功后才按新 manifest 重新挂载并预检。画廊在 refresh 期间或失败后把保留的旧卡片标为「已过期 / Outdated」并禁用「打开」，刷新失败横幅可重试；只有成功刷新后才恢复可打开。安装/回滚/成功后的强制刷新若被延迟或拒绝，不会再出现「市场显示已更新、home 仍按旧版可启动」。
- **商城「工作台」页签完全隔离旧商城搜索**：`MarketHubPanel` 在 `tab === "workbenches"` 时整块只渲染 `WorkbenchMarketPanel`，不进入社区 skills/apps/templates/mcp 的 `hasMatches`/全局搜索分支，也不显示 `marketHub.globalSearchHint`；搜索框只按工作台自身 `title/summary/id` 过滤，无匹配显示工作台自己的「无匹配」而不是旧商城卡片/空态。
- **手动 Refresh 同时刷新两个权威**：市场页签的手动刷新按钮与错误/不可用重试现在并行 `loadMarket()` 与 `loadWorkbenchCatalog(true)`，另一窗口或管理员操作导致的外部 active 变化会同时反映到市场卡片与已打开的画廊。
- **会话条只按冻结绑定 + 当前确认匹配命名**：`WorkbenchSessionBar` 的 task 标题、role、tools 始终取自 `task.workbench`；工作台名仅当 catalog 为已确认的 ready（非 loading/refreshing/error）且存在 `id` 与 `workbenchVersion` 完全一致的 active entry 时取该 manifest 的展示名（内置可走纯展示 overlay）。升级后旧绑定、回滚后新绑定、market-only 非 active 绑定一律显示中性「Workbench」，不显示 raw id 或旧内置名。绑定会话在 catalog `idle` 时触发一次共享加载，普通会话不触发。
- **已下架但本机有效的 active release**：若 `activeSource:"market"` 的 active 版本不在索引 `versions` 中，卡片明确说明它是已验签的有效本机安装并继续可用，不把它计入「全部损坏」；`versions` 中有效旧已装版本与内置基线仍作为回滚按钮给出（索引未返回的其它已装旧版不可枚举，这是既有 API 边界）。「全部记录不可验证」提示仅在索引确实列出 `installed && !usable` 记录且没有有效 active 时出现。
- **通用失败文案不承诺无变更**：`workbench.market.error.failed` 用于无错误码的网络断开/响应丢失/畸形应答，文案说明宿主可能已应用也可能没有、请刷新确认当前状态、重复提交同一版本是幂等安全的；不再说「Nothing was changed」。
- **损坏记录恢复文案**：不提供普通 UI 一键 reset/修复；说明文件保留、需恢复受信签名密钥或由管理员处理本机安装库，或安装健康版本，且不承诺普通安装一定修复损坏记录。
- **图标白名单与原型键安全**：`WORKBENCH_ICONS` 改为 `Map` 查找，manifest 的 `icon`/group `icon` 为 `__proto__`、`toString` 等任何字符串都不会命中继承属性，未知值回退 `layout-grid`。
- **active 更新保留项目选择**：选中的项目 id 提升到 `WorkbenchPage` 按 workbench id 保存；版本更新导致的 home 重挂载不再清空选择，仍存在的项目在项目书加载完成后继续作为预检/启动的 `projectId`；只有项目书刷新成功且该项目已不存在时才清除。项目加载中/失败时仍不把保留的 id 当作可信启动上下文。
- 测试补充：catalog 延迟/拒绝刷新后的 home 阻断与重试恢复、画廊过期禁用与恢复、手动 Refresh 双刷新、通用断连文案与刷新后看到已提交结果、delisted active 不误报与基线回滚、会话条 builtin/market-only/升级/回滚/刷新中/错误/idle 触发加载、`__proto__`/`toString` 图标回退、项目选择跨版本保留与项目消失后清除、工作台页签搜索隔离（真实 `WorkbenchMarketPanel` + mocked host client）。
