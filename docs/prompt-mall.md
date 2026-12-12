# 提示词商城（apps/prompt-mall）

> 归属：MengBot 运营 · 域名：prompt.mengbot.com.cn · 英文名 Prompt Mall

提示词作品展示 + 云端投稿 + 管理端审核 + 实时推送。前台是静态站点，投稿/审核走一个零依赖 Node 服务。

## 它和 apps/market 是什么关系

| | apps/market（资产中枢） | apps/prompt-mall（提示词商城） |
| --- | --- | --- |
| 定位 | 技能 / 应用 / MCP / 团队模板的**包目录** | 用提示词做出来的**作品展示 + 投稿审核** |
| 形态 | 构建期生成静态 HTML + JSON，Caddy 直出 | 静态前台 + 有状态 API（账号、投稿、审核、SSE） |
| 数据 | 仓库内 JSON，构建时抽取 | 运行时 `server/data/`（db.json + uploads） |
| 账号 | 无（客户端内鉴权拿安装物） | 自带账号，预留 MengBot 账号对接 |
| 域名 | market.mengbot.com.cn | prompt.mengbot.com.cn |

**不合并进 apps/market 的原因**：market 是纯静态中枢，主体是 `scripts/build.mjs` 生成 + Caddy 直出，没有服务端、没有数据库、没有登录态；把投稿审核塞进去会给它引入常驻进程与写入型存储，破坏「纯 JSON + 包文件、可整套重建」的定位。
因此两者是**并列的两个 app**，共用 MengBot 品牌与导航，互不依赖部署。

## 目录

```
apps/prompt-mall/
  web/                前台静态站点根（Caddy / Node 都直出）
    index.html        商城首页（筛选/搜索/详情/登录/投稿/我的投稿）
    data/projects.js  静态回退清单（离线可用）
    demos/<slug>/     自包含可玩 demo + PROMPT.md
    admin/            管理端：审核、上下架、SSE 推送、桌面通知
  server/             零第三方依赖 API（Node >= 18）
    server.mjs        路由 + 静态托管(web/) + 管理员引导
    lib/              auth / db / http / projects / push
    scripts/smoke.mjs 端到端自测（63 项）
    scripts/seed-demo.cjs 内置作品灌库
    deploy/           nginx.conf / prompt-mall.service / Dockerfile
```

## 本地开发

```bash
cd apps/prompt-mall
ADMIN_USER=admin ADMIN_PASSWORD="换成你的密码" node server/server.mjs
# 前台    http://127.0.0.1:8790/
# 管理端  http://127.0.0.1:8790/admin/
# 自测    node server/scripts/smoke.mjs
# 灌数据  ADMIN_PASSWORD=... node server/scripts/seed-demo.cjs
```

## 部署（与 market 并列，互不影响）

```bash
# 1) 进程
sudo useradd -r -s /usr/sbin/nologin mall
sudo cp server/deploy/prompt-mall.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now prompt-mall
```

Caddy 反代（与现有 edge 同机，另起一个站点块）：

```caddyfile
prompt.mengbot.com.cn {
  encode zstd gzip
  handle /api/* {
    reverse_proxy 127.0.0.1:8790
  }
  handle /uploads/* {
    reverse_proxy 127.0.0.1:8790
  }
  handle {
    root * /srv/prompt-mall/web
    file_server
    try_files {path} /index.html
  }
}
```

要点：`/api/admin/events` 是 SSE，Caddy 默认不缓冲，nginx 需 `proxy_buffering off`（`deploy/nginx.conf` 已处理）。

## 账号（已收敛为 MengBot 账号）

2026-11-16 起，商城前台只有一条登录通道：MengBot 账号。

- 浏览器带着 `.mengbot.com.cn` 的 `mengbot_session` 打开商城，前端调 `POST /api/auth/mengbot`，服务端问
  pay 的 `/api/auth/me`，按邮箱找/建本地用户（随机口令，不可本地登录），再用同一套 HMAC token 签本地会话。
- 旧的「用账号密码登录」入口与自助注册已下线：`POST /api/auth/register` 固定 410 `mengbot_only`，
  `POST /api/auth/login` 只留给商城自己的管理员（`/admin/` 登录门），普通账号 403 `mengbot_only`。
- 管理端内置在 pay（admin.mengbot.com.cn →「市场 → 提示词商城」）：两条服务内通道是 60 秒服务票
  （`x-promptmall-service`，HMAC 密钥 `MENGBOT_ADMIN_SECRET` = pay 的 `PAY_ADMIN_SECRET`）与同域
  `pay_admin` 会话；票里带操作人邮箱，商城把它写进 `audit.log`。
- 对外的 `user` 结构、权限判断（`role`）、审核接口保持不变。

## 验收

```bash
node --check web/market.js && node --check server/server.mjs && node --check web/admin/admin.js
node server/scripts/smoke.mjs        # 期望 97 PASS / 0 FAIL（自带 MengBot 账号桩，不依赖线上 pay）
```

本 app 是纯 JS/MJS，不进根 tsconfig 与 oxlint 的扫描范围；仓库级 `pnpm typecheck / lint / test` 不受影响。
