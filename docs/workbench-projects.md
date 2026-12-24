# 短视频工作台：项目簿与已完成媒体

第三阶段把真实项目、绑定会话和已经落盘的真实媒体接入官方短视频工作台。这里是设计、API 与边界说明；实现入口：

- 项目簿：`server/workbench/projects.ts`
- 产物读模型：`server/workbench/artifacts.ts` + `server/message/message-db.ts::readActiveArtifactMessages`
- 宿主路由：`server/routes/workbenches.ts`（`server/index.ts` 注入存储、可见性和消息投影）
- UI：`src/components/WorkbenchPage.tsx`、`src/components/WorkbenchProjects.tsx`

## 1. 项目簿（本机组织记录）

`DATA_DIR/workbench-projects.json`，缺失等于空簿；与 `bots.json` 完全独立，不改写 `TaskRecord.projectId`（它属于助手文件夹功能），也不做云同步、团队共享项目或侧栏补丁。

```json
{
  "schemaVersion": 1,
  "projects": [
    {
      "id": "prj_<uuid>",
      "workbenchId": "official-short-video",
      "name": "秋季上新",
      "createdAt": 1700000000000,
      "updatedAt": 1700000000000,
      "sessions": [{ "botId": "bot-a", "threadId": "thread-a", "addedAt": 1700000000000 }]
    }
  ]
}
```

约束与策略：

- 名称先 trim，1–80 个 Unicode 码点，拒绝空串和 C0/C1 控制字符；请求字段严格白名单，不接受 role/tools/prompt/任意 workbench 覆写。
- 每个工作台最多 50 个项目；每个项目最多 **100 个当前有效成员**（见下）。同一 `(botId, threadId)` 全局只能属于一个项目；重复添加到同一项目幂等，加入别的项目返回 409 `session_other_project`，绝不静默移动。
- 成员容量/冲突按结构存活计算（`isLive(session, projectWorkbenchId)`）：bot 存在、任务存在且未归档、绑定解析成功且属于**该成员所在项目的 workbenchId**。这个 workbench 参数逐项目传入：容量检查用目标项目的工作台，冲突查找和清理循环用每个候选项目自己的工作台，绝不能拿触发写请求的 workbench 去判整本簿。已删除任务、已归档任务、bot 不存在或绑定不属于其项目的失效引用不再占容量；成功新增成员时，存储在同一次原子写里清理整个项目簿中这些客观失效引用。**viewer 不可见但结构仍存活的成员不会被当成失效删除**，它继续保留在簿中并占用一个有效名额、参与全局唯一冲突；列表/详情只向当前 viewer 展示其可见的存活成员。读取和其他操作不静默改簿。因此“100 条都已归档/删除”的项目仍可加入新会话，向 WB1 新增也绝不会清掉 WB2 的有效成员或漏掉 WB2 成员跨工作台的冲突；原始文件上限仍是 100，清理后不会写出超限文档。
- 读取时严格校验整个文件（schemaVersion、字段集合、类型、时间戳、重复 id、重复会话、上限）。文件存在但损坏/读失败时抛受控 `projects_corrupt`（路由 500），**不当作空簿，也不进入任何写入**，原文件字节保持不变。
- I/O 细节只写服务端 `console.error`；对外 API 只返回稳定 `code` 与固定文案，不回传 `error.message`、绝对 `DATA_DIR`、ENOSPC/EACCES 路径。用户可据固定提示检查宿主存储或修复文件。
- 写入先重新读取并校验，再经现有 `writeFileAtomic`（临时文件 + fsync + 原子 rename）替换整个文档。Node 同步写 + 单进程路由使同一时刻只有一次变更；并发调用不会丢更新。无跨进程文件锁（MengBot 单宿主假设）。
- 删除项目只删组织记录；从项目移除会话只删成员关系。底层任务、消息、附件均不删除。重新启动同任务产生新线程时作为新成员加入，旧悬浮引用在视图/产物读取时继续被过滤。

## 2. Host API（全部经过原有登录与 Team Cloud 可见性）

路径统一 `/api/workbenches`。错误体 `{ code, error }`；`bad_request` 400、未知工作台 404、`project_name_invalid/session_invalid` 400、`project_unknown/project_not_found/project_limit/session_limit/session_other_project` 等 4xx、`projects_corrupt/projects_write_failed/projects_unavailable/project_attach_failed` 500。

| 方法与路径 | 作用 |
|---|---|
| `GET /projects?workbenchId=` | 列出本工作台项目；`sessions` 只包含当前 viewer 可见、bot/任务存活未归档、绑定同工作台的成员；附 `botName/title/taskTitle/roleName/busy/activity` 真实快照 |
| `POST /projects` `{workbenchId,name}` | 创建 |
| `PATCH /projects/:projectId` `{workbenchId,name}` | 重命名 |
| `DELETE /projects/:projectId?workbenchId=` | 只删项目记录 |
| `POST /projects/:projectId/sessions` `{workbenchId,botId,threadId}` | 加入已有绑定会话；校验真实任务、未归档、`binding.workbenchId` 一致、viewer 可见 bot 与 thread；容量/清理按上面的结构存活语义 |
| `DELETE /projects/:projectId/sessions?workbenchId=&botId=&threadId=` | 只移除成员关系；可见性不符按不存在处理 |
| `GET /projects/:projectId/artifacts?workbenchId=&limit=&before=` | 已完成媒体分页（见下） |
| `GET /tasks?workbenchId=&botId=&projectId=` | 启动预检；带 `projectId` 时按**目标项目**将实际复用的任务投影引擎与策略；无效项目 404 `project_unknown` |
| `POST /tasks` `{workbenchId,taskId,botId?,projectId?}` | 兼容旧启动；可选归属项目 |

### 启动到项目（项目间隔离）

顺序固定：

1. `planLaunch` 使用官方 registry/role/tool 策略与当前 viewer 的可见性；不可见 bot 与不存在同码 `bot_unavailable`，自动选助手跳过不可见 bot。带 `projectId` 先解析项目存在且同工作台（`projects_corrupt` 等由路由统一映射）。
2. 复用时只考虑当前 viewer 可见、未归档的精确语义绑定任务，并交给 `Store.createBoundWorkbenchTask` 精确的 `reuseThreadId`（或 `null` 必须新建）。**带目标项目时还要求该任务已经是目标项目的有效成员**；预检与正式启动都调用同一个 `planLaunch`，因此 engine 投影、角色/工具拒绝路径一致。
3. 若同绑定任务只属于别的项目、只属于“未归属项目”的普通启动、或目标项目里的成员已归档/删除：不复用、不移动、不报抢绑错；传 `reuseThreadId:null` 为目标项目新建一条真实绑定 thread，再归入目标项目。显式 `POST /projects/:id/sessions` 想把别的项目成员拉进来仍是 409 `session_other_project`。
4. 带 `projectId` 时先校验目标项目、有效成员容量与跨项目冲突，再创建/复用任务；成功后 `addSession`（同样带结构存活策略，原子清理失效引用并加入）。
5. 新任务写成员失败：调用 `deleteTask` 补偿回滚，返回 500 `project_attach_failed` 且带权威 `rollback`：
   - `complete`：新任务已回滚；客户端文案明确已回滚。
   - `failed`：回滚失败，新任务仍存在但未归入项目；客户端明确提示检查会话，不谎称成功清理。
   - `not_needed`：复用了目标项目已有任务，reopen 路径未修改它；不删除、不改绑，客户端提示会话保持原样。
   - 字段缺失/未知：客户端使用保守兜底，提示无法确认是否回滚。
   回滚失败会记录服务端日志并在响应中如实说明。
6. 无 `projectId` 的启动保持旧行为与旧响应体；带项目成功额外返回 `projectId`，普通启动不会自动归属项目。

### 安全 / Team Cloud

- 依赖注入 `projects`、`visibleFor(auth)`、`artifactMessages(threadId)`、`deleteTask`；`server/index.ts` 注入的正是 `visibleTo(viewerFor(auth))` 与 `store.activeArtifactMessages`。
- **修补既有漏洞**：旧 `GET/POST /api/workbenches/tasks` 也检查 botId 可见性，不再允许成员用他人 botId 预检/建任务；未显式指定 bot 时只从可见助手选择，并检查待复用 thread 可见性。
- 项目列表/详情/产物在服务端过滤成员；隐藏 bot 的 id/thread 不进入 DTO，隐藏成员的产物不读。移除成员时也做可见性检查。容量策略只看结构存活，不读取或删除当前 viewer 不可见但有效的成员。
- 单机/本机全局项目簿沿用 prefs 的定位：所有通过宿主登录的人看到同一个组织簿，但只能看到并操作自己可见的 bot/thread；不提供细粒度项目 ACL、不跨 Team Cloud 同步。

## 3. 真实产物读模型

不是 artifact registry，也没有 durable media queue。没有新的任意文件读取接口。

- 数据源：每个有效成员线程的**持久有效 activePath**。`readActiveArtifactMessages` 用 SQLite 递归 CTE 从 `thread_state.active_leaf_id` 沿 `messages.json.parentId` 回溯（`UNION` 防环），只投影 `id,parentId,at,role,kind,attachments,turnId,requestMessageId,steered,aside,peerAsk,turnSucceeded,tool.name,tool.ok`；不复制消息正文/卡片/屏幕等大字段，不依赖 `bot.messages` 当前分页，也不走 `Store.activePath()` 冷缓存全量载入。CTE 无保证顺序：拿到父链行后在 JS 中从 active leaf 沿 `parentId` 自行回溯、防环、反转成 oldest-first，保证失败活动行能归并到更早落盘的附件。仅首次遇到旧 JSON 转录时走现有一次性 legacy import。
- 归类只看真正落在 **bot、kind=`text`、当前有效分支** 上的附件：

| 判据 | kind | origin |
|---|---|---|
| `kind:"image"`、MIME `image/*`、且有非空 `model` 或合法 `source` | `image` | `generated` |
| `kind:"file"`、MIME `video/*`、且有非空 `model` 或合法 `source` | `video` | `generated` |
| `kind:"audio"`、MIME `audio/*` | `audio` | `voice`（真实 bot 语音消息；不伪造生成标记） |
| bot 上无生成标记的图片/视频、`attach_file`、原生 `assistant_image`、其他普通文件 | `other` | `other` |

用户输入附件（role=user）、活动行/非 text 行不录入。失败回合按真实请求归组：

- 普通用户行开启 `request:<userId>`；`steered:true`（中途注入运行中回合）、`aside:true`、`peerAsk` 用户行是透明的，不切分请求。
- bot 行优先按投影的 `requestMessageId` 加入原请求，否则按已见的 `turnId`，否则归当前打开的请求。因此 `user → bot(text+图片, 无 turnSucceeded) → user(steered) → bot error activity` 中错误行仍归原请求，未终态图片不收录。
- 显式 `turnSucceeded:false` 或失败活动行（`tool.ok=false` 且 tool name 以 `error:` 开头）使整个请求 **粘性失败**，之后同一请求内即使出现 `turnSucceeded:true` 也不再收录其附件；`turnSucceeded:true` 不是对失败的清除。新的普通用户行开启新请求，重试成功只算新请求的附件。
- 兼容普通/legacy 回合：没有终态戳但也无任何失败信号的请求仍可收录；无用户行开头的旧附件自成一匿名组，且后续无归属失败只作用于当前组，不泛化污染其他请求。无 `requestMessageId`/`turnId` 的晚到错误若恰在另一新请求之后到达，只能按当前请求保守归并（这是现有投影能力的边界，真实直发回合通常带 `requestMessageId`）。

- `other` 保留在 API 中显式可见，但 UI 不混入生成物画廊，仅提示数量。运行中但尚未落附件的任务不产生占位或百分比。
- 安全 DTO：`id=threadId:messageId:attachmentIndex`、`messageId/threadId/botId/at/kind/origin/mime/displayName/model/modelLabel/source/text?/attachmentName`。`attachmentName` 只是附件库 basename（严格 ASCII 安全模式，拒绝 `..` 路径段）；不返回 `DATA_DIR` 绝对路径或任意宿主路径。`text` 截断到 500 字符；模型字段有界；MIME 规范化。
- 分页：`at DESC, id DESC`（代码单元序，跨线程确定性合并）。`before` 是 base64url 的不透明 `{at,id}` 游标；`limit` 1–100，默认 24，非法 400。每页取每线程最多 `limit+1` 条候选再并集，保留对象数为线程数×(limit+1)。当前每请求仍遍历可见成员的 compact active path 行，最坏 O(成员数×路径长度)，成员上限 100；适合本地单用户规模，不是海量索引分页。
- 预览：图片继续走 `/api/attachments/:name`。视频/语音复用现有 `AttachmentGallery` 的精确消息文件路由 `POST /api/threads/:threadId/messages/:messageId/file`。该路由对 bot 消息 POST 的 `path` 若不包含斜杠且恰好等于该**同一精确消息**某一个附件的 basename，则解析为该附件真实路径；原来完整路径继续兼容，多个同名不解析，不会变成任意名字读文件。客户端复用现有播放/下载/预览及拒绝错误 UI，不写重复播放器。

边界：只归档已完成真实产物；不做队列、进度百分比、剪辑、拼接、合成、发布、成片导出。重启会丢失进行中的生成（既有行为），孤儿文件不列入。附件后续被清理时浏览器会显示现有加载失败回退，不会返回假成功。

## 4. UI 用户路径

官方工作台首页的项目区已替换硬编码空态：

1. 真实加载/错误带重试/空态（只有宿主成功返回空数组才显示空态）。创建、重命名、删除、移除/添加成员都以宿主成功响应更新 UI，失败显示可见错误且不乐观修改。
2. 项目卡显示真实名称、可见有效绑定会话数、宿主更新时间。点入内联详情：角色、任务标题/助手名、仅由 `busy/activity` 映射的「进行中 / 等待你处理 / 空闲」；「打开会话」切真实 `botId/threadId`。
3. 选中项目且项目列表为 `ready` 时，快捷任务卡 POST 与预检都带 `projectId`，顶部明示启动上下文并可「不加入项目直接启动」。项目列表刷新中或刷新失败时，即使还保留着旧行和选中 id，也不把陈旧项目当作启动目标，预检/启动退回无项目请求。成功由宿主写入成员并照旧切会话；失败显示权威回滚文案、不切换，并重新预检/刷新项目。
4. 删除项目需二次确认并把焦点移入确认区，文案明确只删组织记录、会话/任务/消息/媒体都保留；移出项目同样保留任务。
5. 已完成媒体画廊只渲染 API 返回的 `generated`/`voice`；区分生成图片/片段/真实语音，显示模型名（若有），复用现有附件组件预览；每件可「打开来源会话」。`other` 只提示数量。加载/错误重试/空态诚实；正在运行但无附件不占位。
6. 画廊竞态保护：`ProjectArtifacts` 按 `workbenchId:projectId` 设 React key，切项目强制重挂；初始加载、手动刷新、同项目 `refreshKey` 刷新共用单调 `generationRef`，卸载/重载会推进代际并清 `moreRef`。首屏与 load-more 的响应或错误落地前校验代际，旧项目/刷新前的迟到响应（含其 nextCursor）全部丢弃，不污染新项目或新游标。
7. 刷新收敛：SSE 经 store 到达。产物重载 key 只含成员 `busy/activity/title` 与真实任务身份，不含每个流式更新都会变的 `updatedAt`；回合完成/失败会翻转 busy/activity 从而重载，正常 token 流不反复拉画廊。手动刷新仍可用；切回项目重新挂载读取。更长线程仍由 SQL 投影承担，属已记录压力边界。
8. en/zh 新 key 已补齐；其他语言回退既有 i18n 机制。已有会话策略条无关闭、`dshGui` 拒绝和原生绑定策略不变。

## 5. 回归点与不在本轮范围

- 回归：旧 workbench routes 24 例；新项目存储/路由/产物（含本项目独立性、预检投影、容量失效清理、双工作台按所属项目判定存活与清理、I/O 不泄路径、steer/runtime.error 与 SQLite 顺序）27 例；精确消息 basename 路由 1 例（加原附件清理 1 例）；前端 flow 24 例（含项目切换/同项目刷新 load-more 迟到响应、三种 rollback 文案、陈旧选中上下文、刷新收敛）、API 12 例；全量 typecheck；改动文件 oxlint；定向 vite/server 构建。
- 不做：持久媒体队列、生成进度、剪辑/拼接/成片/发布、节点画布、项目级 ACL、云同步、新增播放器或文件服务、新依赖。
- 已知性能边界：项目簿按整文件同步原子写（上限 50 项/每项 100 个有效成员，小数据）；产物每请求遍历可见成员 active path 行，SQLite 投影紧凑但非增量缓存；前端仅在选中成员的生命周期/标题变化时自动重拉，不按 token/updatedAt 轮询；未做真实媒体文件存在性校验或清理。
