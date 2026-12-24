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
- 每个工作台最多 50 个项目，每个项目最多 100 条会话；同一 `(botId, threadId)` 全局只能属于一个项目，重复添加到同一项目幂等，加入别的项目返回 409 `session_other_project`，绝不静默移动。
- 读取时严格校验整个文件（schemaVersion、字段集合、类型、时间戳、重复 id、重复会话、上限）。文件存在但损坏时抛受控 `projects_corrupt`（路由 500），**不当作空簿，也不进入任何写入**，原文件字节保持不变；需在宿主上修复或移走。
- 写入先重新读取并校验，再经现有 `writeFileAtomic`（临时文件 + fsync + 原子 rename）替换整个文档。Node 同步写 + 单进程路由使同一时刻只有一次变更；并发调用不会丢更新。无跨进程文件锁（MengBot 单宿主假设）。
- 删除项目只删组织记录；从项目移除会话只删成员关系。底层任务、消息、附件均不删除；已归档/已删除/不可见的成员在这里安全跳过，不泄漏、不擅自清理用户项目簿。重新启动同任务若产生新线程，会作为新成员加入，旧悬浮引用继续被过滤。

## 2. Host API（全部经过原有登录与 Team Cloud 可见性）

路径统一 `/api/workbenches`。错误体 `{ code, error }`；`bad_request` 400、未知工作台 404、`project_name_invalid/session_invalid` 400、`project_unknown/project_not_found/project_limit/session_limit/session_other_project` 等 4xx、`projects_corrupt/projects_write_failed/projects_unavailable/project_attach_failed` 500。

| 方法与路径 | 作用 |
|---|---|
| `GET /projects?workbenchId=` | 列出本工作台项目；每个项目的 `sessions` 只包含当前 viewer 可见、bot 存在、任务存在且未归档、绑定属于同一工作台的成员；附 `botName/title/taskTitle/roleName/busy/activity` 真实快照 |
| `POST /projects` `{workbenchId,name}` | 创建 |
| `PATCH /projects/:projectId` `{workbenchId,name}` | 重命名 |
| `DELETE /projects/:projectId?workbenchId=` | 只删项目记录 |
| `POST /projects/:projectId/sessions` `{workbenchId,botId,threadId}` | 加入已有绑定会话；校验真实任务、未归档、`binding.workbenchId` 一致、viewer 可见 bot 与 thread |
| `DELETE /projects/:projectId/sessions?workbenchId=&botId=&threadId=` | 只移除成员关系；可见性不符按不存在处理 |
| `GET /projects/:projectId/artifacts?workbenchId=&limit=&before=` | 已完成媒体分页（见下） |
| `POST /tasks` `{workbenchId,taskId,botId?,projectId?}` | 兼容旧启动；可选归属项目 |

### 启动到项目

顺序固定：

1. `planLaunch` 使用官方 registry/role/tool 策略与当前 viewer 的可见性；不可见 bot 与不存在同码 `bot_unavailable`，自动选助手跳过不可见 bot。
2. 复用旧绑定时只考虑当前 viewer 可见且未归档的精确任务，并把目标 `reuseThreadId`（或 `null` 表示必须新建）交给 `Store.createBoundWorkbenchTask`；避免在 Team Cloud 上误复用别人私有但绑定相同的会话。
3. 带 `projectId` 时先校验项目存在且同工作台、成员容量与跨项目冲突，再创建/复用任务。
4. 创建/复用成功后 `addSession`。新任务写成员失败：调用 `deleteTask` 补偿回滚，返回 500 `project_attach_failed` 且带 `rollback: "complete" | "failed" | "not_needed"`；复用任务在 reopen 路径上本身未修改，不删除、不改绑，返回 `rollback: "not_needed"`。回滚失败会记录日志并在响应里如实说明。
5. 无 `projectId` 的启动行为与响应保持兼容；带项目成功响应额外含 `projectId`，普通任务不进入任何项目。

### 安全 / Team Cloud

- 新增依赖注入 `projects`、`visibleFor(auth)`、`artifactMessages(threadId)`、`deleteTask`；`server/index.ts` 注入的正是 `visibleTo(viewerFor(auth))` 与 `store.activeArtifactMessages`。
- **修补既有漏洞**：旧 `GET/POST /api/workbenches/tasks` 现在也检查 botId 可见性，不再允许成员用他人 botId 预检/建任务；未显式指定 bot 时只从可见助手选择，并检查待复用 thread 可见性。
- 项目列表/详情/产物在服务端过滤成员；隐藏 bot 的 id/thread 不进入 DTO，隐藏成员的产物不读。移除成员时也做可见性检查。项目名/时间属于本机组织簿，本身不含 bot 身份。
- 单机/本机全局项目簿沿用 prefs 的定位：所有能通过宿主登录的人看到同一个组织簿，但只能看到并操作自己可见的 bot/thread。它不提供细粒度项目 ACL、不跨 Team Cloud 同步。

## 3. 真实产物读模型

不是 artifact registry，也没有 durable media queue。没有新的任意文件读取接口。

- 数据源：每个有效成员线程的**持久有效 activePath**。`readActiveArtifactMessages` 用 SQLite 递归 CTE 从 `thread_state.active_leaf_id` 沿 `messages.json.parentId` 回溯（`UNION` 防环），只投影 `id,parentId,at,role,kind,attachments,turnId,turnSucceeded,tool.name,tool.ok`；不复制消息正文/卡片/屏幕等大字段，不依赖 `bot.messages` 当前分页，也不走 `Store.activePath()` 的冷缓存全量载入。仅首次遇到旧 JSON 转录时走现有一次性 legacy import。
- 归类只看真正落在 **bot、kind=`text`、当前有效分支** 上的附件：

| 判据 | kind | origin |
|---|---|---|
| `kind:"image"`、MIME `image/*`、且有非空 `model` 或合法 `source` | `image` | `generated` |
| `kind:"file"`、MIME `video/*`、且有非空 `model` 或合法 `source` | `video` | `generated` |
| `kind:"audio"`、MIME `audio/*` | `audio` | `voice`（真实 bot 语音消息；不伪造生成标记） |
| bot 上无生成标记的图片/视频、`attach_file`、原生 `assistant_image`、其他普通文件 | `other` | `other` |

用户输入附件（role=user）、活动行/非 text 行、失败回合不录入。失败回合按一次用户输入之后的连续 bot 行判断：显式 `turnSucceeded:false` 或失败活动行（`tool.ok=false` 且 tool name 以 `error:` 开头）使整段（含更早落盘但最终失败的回复附件）排除；新的用户行开始新的回合（重试成功后只算新回合）。

- `other` 保留在 API 中显式可见，但 UI 不混入生成物画廊，仅提示数量。运行中但尚未落附件的任务不产生任何占位或百分比。
- 安全 DTO：`id=threadId:messageId:attachmentIndex`、`messageId/threadId/botId/at/kind/origin/mime/displayName/model/modelLabel/source/text?/attachmentName`。`attachmentName` 只是附件库 basename（严格 ASCII 安全模式，拒绝 `..` 路径段）；不返回 `DATA_DIR` 绝对路径或任意宿主路径。`text` 截断到 500 字符；模型字段有界；MIME 规范化。
- 分页：`at DESC, id DESC`（代码单元序，跨线程确定性合并）。`before` 是 base64url 的不透明 `{at,id}` 游标；`limit` 1–100，默认 24，非法 400。每页取每线程最多 `limit+1` 条候选再并集，保留对象数为线程数×(limit+1)，避免大拷贝。当前每请求仍遍历可见成员的 compact active path 行，最坏 O(成员数×路径长度)，成员上限 100；适合本地单用户规模，不是海量索引分页。
- 预览：图片继续走 `/api/attachments/:name`。视频/语音复用现有 `AttachmentGallery` 的精确消息文件路由 `POST /api/threads/:threadId/messages/:messageId/file`。为不把原始绝对路径交给浏览器，该路由新增：bot 消息 POST 的 `path` 若不包含斜杠且恰好等于该**同一精确消息**某一个附件的 basename，则解析为该附件真实路径；原来完整路径继续兼容，多个同名不解析，不会变成任意名字读文件。客户端复用现有播放/下载/预览及拒绝错误 UI，不写重复播放器。

边界：只归档已完成真实产物；不做队列、进度百分比、剪辑、拼接、合成、发布、成片导出。重启会丢失进行中的生成（既有行为），孤儿文件不列入。附件后续被清理时浏览器会显示现有加载失败回退，不会返回假成功。

## 4. UI 用户路径

官方工作台首页的项目区已替换硬编码空态：

1. 真实加载/错误带重试/空态（只有宿主成功返回空数组才显示空态）。创建、重命名、删除、移除/添加成员都以宿主成功响应更新 UI，失败显示可见错误且不乐观修改。
2. 项目卡显示真实名称、可见有效绑定会话数、宿主更新时间。点入内联详情：角色、任务标题/助手名、仅由 `busy/activity` 映射的「进行中 / 等待你处理 / 空闲」；「打开会话」切真实 `botId/threadId`。
3. 选中项目后快捷任务卡 POST 自动带 `projectId`，顶部明示启动上下文并可「不加入项目直接启动」；成功由宿主写入成员并照旧切会话。失败显示错误、不切换，并重新预检/刷新项目。
4. 删除项目需二次确认，文案明确只删组织记录、会话/任务/消息/媒体都保留；移出项目同样保留任务。
5. 已完成媒体画廊只渲染 API 返回的 `generated`/`voice`；区分生成图片/片段/真实语音，显示模型名（若有），复用现有附件组件预览；每件可「打开来源会话」。`other` 只提示数量。加载/错误重试/空态诚实；正在运行但无附件不占位。SSE 经 store 的 `busy/activity/updatedAt/title` 变化触发所选项目产物重载，另有手动刷新；切回项目重新挂载读取。
6. en/zh 新 key 已补齐；其他语言回退既有 i18n 机制。已有会话策略条无关闭、`dshGui` 拒绝和原生绑定策略不变。

## 5. 回归点与不在本轮范围

- 回归：旧 workbench routes 24 例；新项目存储/路由/产物 18 例；精确消息 basename 路由 1 例（加原附件清理 1 例）；前端 flow 20 例、API 11 例；全量 typecheck；改动文件 oxlint；定向 vite/server 构建。
- 不做：持久媒体队列、生成进度、剪辑/拼接/成片/发布、节点画布、项目级 ACL、云同步、新增播放器或文件服务、新依赖。
- 已知性能边界：项目簿按整文件同步原子写（上限 50 项/每项 100 会话，小数据）；产物每请求遍历可见成员的 active path 行，SQLite 投影紧凑但非增量缓存；未做真实媒体文件存在性校验或清理。
