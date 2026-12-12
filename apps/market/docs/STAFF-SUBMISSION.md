# 员工模板投稿 API（market.mengbot.com.cn）

商城：`https://market.mengbot.com.cn`，前台投稿入口：`https://market.mengbot.com.cn/submit/`。
服务端在 pay（`server/pay/server.ts` + `market-submissions.ts` + `market-package.ts`）。

## 一、鉴权（三选一）

| 身份 | 方式 | 能做什么 |
| --- | --- | --- |
| 登录用户（浏览器） | `.mengbot.com.cn` / `.mengbot.com.cn` 会话 Cookie | 投稿、存草稿、看自己的投稿 |
| 桌面端 | `Authorization: Bearer <Cloud access token>` | 同上 |
| 机器人 / 脚本 | `Authorization: Bearer mbt_…`（client）或 `mba_…`（admin） | 同上；`mba_` 还能审核上架 |

匿名一律 401。机器人令牌在管理台「API 令牌」里创建，或部署环境用 `UNIFIED_API_TOKEN` / `UNIFIED_API_ADMIN_TOKEN`。

## 二、状态机

```
draft ──提交审核──> pending ──通过──> approved（已上架）
  ▲                    └──驳回──> rejected ──改稿重投──> pending
  └──────────── 作者继续改草稿 ────────────┘
```

- `draft`：只有作者本人可见、可改；可以字段不全。
- `pending`：进入审核队列；必填项必须齐全。
- `approved`：管理员审核通过并执行上架，条目进入公开目录。
- `rejected`：带 `review_note` 驳回原因；作者改完可 PATCH 回 `pending`。
- 投稿不会直接公开；公开列表只读 `approved` 后由管理员 `apply` 上架的条目。

## 三、接口

### 1. 创建投稿 / 草稿

`POST /api/market/submit`

```jsonc
{
  "type": "staff",
  "title": "老子",                 // 员工模板允许 2 字；其他类型至少 4 字
  "summary": "岗位定位：系统与减法顾问｜用《道德经》的减法与反向视角……（未评分）",
  "status": "pending",             // draft = 只存草稿；pending = 直接送审（默认）
  "payload": {
    "id": "laozi",                 // 上架后的稳定标识，小写字母/数字/点/下划线/短横线
    "name": "老子",
    "category": "中国哲学",
    "tags": ["中国哲学", "道家", "未评分"],
    "detail": "岗位定位：系统与减法顾问。来源：nuwa-skills/laozi-skill。质量标注：未评分。",
    "role": "系统与减法顾问",       // 岗位定位（必填）
    "position": "系统与减法顾问",    // role 的稳定别名
    "prompt": "……提示词正文，上限 80000 字……",
    "sourceRepo": "nuwa-skills/laozi-skill",
    "sourceUrl": "https://github.com/nuwa-skills/laozi-skill",
    "sourceKey": "nuwa-skills/laozi-skill",  // 幂等键；缺省用 sourceRepo/sourceUrl
    "quality": "unscored",         // A = A级（只用于来源已有评分）；其余一律 unscored
    "qualityNote": "未评分"         // A级时如 "A级 96"
  },
  "files": [                       // 可选，≤4 个、单个 ≤4MB、合计 ≤8MB
    { "name": "laozi.md", "type": "text/markdown", "data": "<base64>" }
  ]
}
```

返回：`200 { ok:true, id, duplicate:false, status:"pending" }`。
同 `sourceKey` 已有 `pending/approved` 记录时不重复建，返回
`200 { ok:true, id, duplicate:true, status:"pending|approved" }`。

### 2. 改草稿 / 改被驳回的投稿 / 重新送审

`PATCH /api/market/submissions/:id`（作者本人；只允许 `draft`、`pending`、`rejected`）

请求体同创建；`status` 传 `pending` 即重新送审（被驳回的会清空 `review_note`）。
返回 `200 { ok:true, id, status }`；非本人或状态不允许返回 404。

### 3. 草稿单独送审

`POST /api/market/submissions/:id/submit`

用已保存的草稿内容做完整校验，通过后进入 `pending`。返回 `200 { ok:true, id, status:"pending" }`。

### 4. 我的投稿（含草稿）

`GET /api/market/my-submissions` → `{ submissions:[{id,type,region,title,summary,payload,status,review_note,created_at,reviewed_at}] }`

### 5. 标题占用检查

`GET /api/market/submissions/check?title=老子` → `{ taken:false, matches:[] }`
（标题跨 `pending/approved` 投稿与已上架目录查重；2 字起查。）

### 6. 审核队列 / 审核 / 通过并上架

- `GET /api/admin/market/submissions?status=pending|approved|rejected|all`
- `POST /api/admin/market/submissions/review` `{ id, decision:"approved"|"rejected", note }`
- `POST /api/admin/market/submissions/apply` `{ id }` —— 审核通过 + 上架（写目录、发布安装包、生成详情页）。
  返回 `{ ok:true, type, id, files:[…], installUrl }`。

管理接口接受管理员会话，或 `Authorization: Bearer mba_…` / `UNIFIED_API_ADMIN_TOKEN`。

### 7. 公开检索

- `GET /api/v1/market/items?type=staff&pageSize=100&page=1&region=cn`
  返回条目含 `title/summary/category/tags/position/quality/qualityNote/sourceRepo/installUrl/detailUrl`。
- `GET /api/v1/market/items/staff/laozi` —— 单条详情。

公开列表不返回提示词全文；提示词正文在安装包 `installUrl` 指向的 `.md` 里。

## 四、员工包生成

`apply` 时：

1. 如果作者上传了 `.md`，把它发布到 `/files/packages/zh/<id>.md`。
2. 如果没上传但填了 `prompt`，用 `server/pay/market-package.ts` 生成 BotMRR v1 员工包（`botmrr: 1`），
   正文超过 23000 字时按段落拆成多个 playbook，不截断；同样发布到 `/files/packages/zh/<id>.md`。
3. `installUrl` 固定为 `https://market.mengbot.com.cn/files/packages/zh/<id>.md`。
4. 岗位定位、质量标注、来源仓库写入条目的 `extra`，同时出现在公开 API 与站点卡片。

## 五、质量口径

- `quality: "A"` 只允许来源本身已给出 A 级/评分的情况；`qualityNote` 记录原始标注（如 `A级 96`）。
  没写 `qualityNote` 时只记“A级”，不默认补 96。
- 其余一律 `quality: "unscored"`、`qualityNote: "未评分"`。
- 不得把未评分的模板写成“已验证 / 已验收 / 已测试”。

## 六、限制

- 标题 ≤120 字；摘要 ≤600 字；详细说明 ≤4000 字；员工提示词正文 ≤80000 字。
- `payload` JSON ≤1.5 MB；请求体 ≤16 MB；文件单个 ≤4 MB、合计 ≤8 MB。
- 文件类型：`.md .zip .json .yaml .yml .txt .png .jpg .jpeg .webp .svg`。

## 七、调用示例

```sh
# 机器人投稿（mba_ 或 mbt_）
curl -s https://market.mengbot.com.cn/api/market/submit \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d @laozi.json

# 管理员通过并上架
curl -s https://market.mengbot.com.cn/api/admin/market/submissions/apply \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' \
  -d '{"id":"sub_…"}'

# 公开检索
curl -s 'https://market.mengbot.com.cn/api/v1/market/items?type=staff&pageSize=100&page=1'
```
