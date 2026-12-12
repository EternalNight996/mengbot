# 管理 API 契约（开箱商城，prompt-mall）

鉴权（管理端接口 /api/admin/*，三条通道任一成立）：
1. Authorization: Bearer <商城本地 token>（role=admin，管理端页面登录用）
2. x-promptmall-service: <60s 服务票>（pay 管理台代理调用；HMAC-SHA256，payload {exp,svc:true,actor,role,email,sub,version}）
3. Cookie pay_admin（admin.mengbot.com.cn 同域会话验签）

公开/账号：
- POST /api/auth/mengbot → { token, user, mengbot:{email,name} }   浏览器带 mengbot_session
- GET  /api/auth/me → { user }
- GET  /api/auth/session → { ok, user, source:'local'|'mengbot-cookie' }
- POST /api/auth/sso { token } → { token, user, source:'mengbot', admin:{email,role} }
- POST /api/auth/login { username, password } → 仅管理员；普通用户 403 code=mengbot_only
- POST /api/auth/register → 410 code=mengbot_only（已下线）

作品（公开）：
- GET  /api/projects?q&tag&model&type&author&limit&offset → { items, total }
- GET  /api/projects/:id → { project }
- POST /api/projects → { project }（status=pending）
- POST /api/projects/:id/resubmit → { project }（作者本人；rejected/offline → pending）
- GET  /api/me/projects → { items }

管理端：
- GET  /api/admin/queue → { items }
- GET  /api/admin/projects?status=all|pending|published|offline|rejected&q=&tag=&model=&page=1&pageSize=20 → { items, total, page, pageSize, pages }
- GET  /api/admin/stats → { pending, published, offline, rejected, users, today, featured }
- POST /api/admin/projects/:id/review { decision:'approve'|'reject', note } → { project }（reject 时 note 建议必填）
- POST /api/admin/projects/:id/status { status:'published'|'offline' } → { project }
- POST /api/admin/projects/:id/featured { featured:true|false } → { project }
- POST /api/admin/projects/:id/version { version } → { project }
- GET  /api/admin/audit?limit=50 → { items }
- GET  /api/admin/events（SSE，支持 ?token=）

projectView 字段：id,title,tagline,taglineEn,type,tags,accent,model{name,vendor,short},source,author{id,name},
cover,demo,demoUrl,prompt,promptEn,promptZh,metrics[{k,v}],status,note,reviewNote,featured,version,createdAt,updatedAt,files{entry,dir}


## 事件类型（SSE + audit.log 的 type）

| type | 触发 |
| --- | --- |
| `project.pending` | 新投稿 / 重新投稿 |
| `project.published` | 审核通过、重新上架 |
| `project.rejected` | 驳回（note 落 reviewNote） |
| `project.offline` | 下架 |
| `project.featured` | 推荐位开 / 关（note 写“加入推荐位 / 移出推荐位”） |
| `project.version` | 改版本号（note 写“版本 → x.y.z”） |
| `login` | 登录审计：channel=mengbot / mengbot-first / mengbot-sso / local-admin，含 email、ip、ua |

`GET /api/admin/audit?limit=50&type=project|login`：默认返回全部（新的在前）；带 `type` 时按事件族过滤，
避免登录记录把审核记录刷下去。

## 前台登录流程（对应「登录完弹窗确认回跳」）

1. 未登录点「投稿 / 我的投稿 / 登录」→ 记下意图（sessionStorage `sl.market.intent`）并打开登录弹窗。
2. 点「用 MengBot 账号登录」→ 优先 `window.open` 小窗打开 `cloud.mengbot.com.cn/account?next=<本站>?from=cloud`；
   小窗被拦时：独立页面整页跳，嵌在客户端面板里则提示允许弹窗（不把面板导航成账号页）。
3. 登录成功后 `POST /api/auth/mengbot` 换商城本地会话（Cookie：`.mengbot.com.cn` 的 `mengbot_session`）。
4. 站内立刻弹「登录成功，确认回跳」：写明用户名（邮箱），确认后回到刚才的位置（投稿表单 / 我的投稿）；
   整页跳回的路径也走同一个弹窗（`?from=cloud` 会被清掉，不在地址栏留痕）。

## 管理端页面（/admin/）

- 统计：待审核 / 已上架 / 已下架 / 已驳回 / 投稿用户 / 今日新增 / 推荐位。
- 列表：状态筛选 + 搜索（标题 / ID / 作者 / 标签）+ 分页（20 / 50 / 100 每页）。
- 操作：通过并上架、驳回（必填理由）、下架、重新上架、推荐 / 取消推荐、改版本号、预览 demo（sandbox iframe）。
- 最近操作：`GET /api/admin/audit?limit=50`，显示时间 / 动作 / 作品 / 操作人 / 备注。
- 实时：`/api/admin/events` SSE + 浏览器通知，断线指数退避重连；401 回登录门。
- 纯静态预览：`/admin/?mock=1`（免登录演示数据）、`?mock=1&login=1`、`?fresh` 清演示数据。
