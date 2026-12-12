# 开箱商城 · Prompt Mall

用提示词做出来的东西，都放这里：每条作品给出**原封不动的提示词**、**作者与来源署名**、**做出它的原生模型**，以及一个**能直接开玩的 demo**。带云端账号、用户投稿、管理端审核与实时推送。

由 **MengBot** 运营。站内作品来自不同作者：MengBot 自制的 demo、外部作者授权的作品（例如 *盐线 SALTLINE*，作者 Felix Rieseberg）——**站点归属 MengBot，作品归属各自作者**。

## 命名约定

| 层 | 名称 | 说明 |
| --- | --- | --- |
| 母品牌 | **MengBot** | 所有产品共用 |
| 产品中文名 | **开箱商城** | 对外展示、页头、README；「提示词作品集」作品类副标题 |
| 产品英文名 | **Prompt Mall**（Unbox Mall 备选） | 不叫 Prompt Market，避免与 MengBot 插件市场 market.mengbot.com.cn 混淆 |
| 域名 | prompt.mengbot.com.cn | 独立子域；插件市场仍是 market.mengbot.com.cn |
| 可执行标识 | mengbot-prompt-mall | 服务名、systemd 单元、镜像名 |
| 目录 / 包名 | prompt-mall | 本项目根目录 |
| 作品条目 | PM-01 … | 页面上的编号 |
| API | 同域 /api | 前缀固定，前端零配置 |

> 游戏仓库 saltline-fable-5.2 只是**一件作品**的来源，不是本项目的名字；商城侧只引用它的提示词与试玩入口。

## 目录

```
prompt-mall/
  web/                 前台（静态站点根）
    index.html         商城首页：筛选/搜索/详情抽屉/登录/投稿/我的投稿
    market.css market.js
    data/projects.js   静态回退清单（4 条内置作品，提示词中英双版 + 署名）
    assets/covers/     封面（SVG 海报 + 实机截图 WebP）
    demos/<slug>/      自包含可玩 demo + PROMPT.md（中英提示词）
    admin/             管理端：审核队列、上下架、实时推送、浏览器通知
  server/              API（零第三方依赖，Node >= 18）
    server.mjs         入口：路由 + 静态托管(web/) + 管理员引导
    lib/               auth / db / http / projects / push
    scripts/smoke.mjs  端到端自测
    deploy/            nginx.conf / prompt-mall.service / Dockerfile
    README.md          接口、环境变量、备份、FAQ
```

## 本地跑

```bash
cd F:/MyApp/eternal/mengbot/prompt-mall
ADMIN_USER=admin ADMIN_PASSWORD="换成你的密码" node server/server.mjs
# 商城      http://127.0.0.1:8790/
# 管理端    http://127.0.0.1:8790/admin/
```

纯静态预览（无后端，自动回退 data/projects.js）：

```bash
python -m http.server 8731 --directory web
# http://127.0.0.1:8731/
```

## 上线（国内服务器）

```bash
git clone <仓库> /srv/prompt-mall && cd /srv/prompt-mall
cp server/.env.example server/.env       # PORT / ADMIN_USER / ADMIN_PASSWORD / SECRET / WEBHOOK_URL
sudo useradd -r -s /usr/sbin/nologin mall
sudo cp server/deploy/prompt-mall.service /etc/systemd/system/
sudo cp server/deploy/nginx.conf /etc/nginx/conf.d/prompt-mall.conf   # 改 server_name 与 root
sudo systemctl daemon-reload && sudo systemctl enable --now prompt-mall
sudo nginx -t && sudo systemctl reload nginx
```

要点：同域部署（/api 反代到 127.0.0.1:8790，其余静态直出）；location = /api/admin/events 必须关 proxy_buffering；国内公网域名需 ICP 备案；数据只落 server/data/（db.json / secret.key / uploads/），备份整目录，secret.key 迁移时必须一起带走。

## 账号、投稿、审核

1. **登录只有一条通道：MengBot 账号**（cloud.mengbot.com.cn，Cookie 域 .mengbot.com.cn）。点右上角「登录」→
   「用 MengBot 账号登录」→ 小窗或整页跳账号页 → 回来马上换发商城会话，并弹一次「确认回跳」：
   写明是哪个账号登录了，确认后回到刚才的位置（投稿 / 我的投稿）。
   旧的「用旧账号密码登录」入口与自助注册已下线；本地密码只留给商城自己的管理员进 /admin/。
2. 点「投稿」：标题、一句话、模型、提示词（中文必填，英文可选）、单文件 index.html（≤3MB）、封面（≤1.5MB，带本地预览）。
   提交进入 pending；未登录会先走登录，登录回来确认回跳后直接落到投稿表单。
3. 管理端 /admin/：待审队列实时弹出（SSE），可预览 demo、读完整提示词，然后「通过并上架」或「驳回（写原因）」；
   已上架的可以「下架 / 推荐位 / 改版本号」，已下架的可以「重新上架」。形态与「应用商城」管理台对齐。
4. 通过后立即出现在首页与搜索；「下架」即时从公开列表消失。作者在「我的投稿」看到状态与驳回原因，
   被驳回或已下架的作品可以原地「重新投稿」（留空的字段沿用原值，不带文件就沿用原文件），改完重新排队。
5. 推送：管理端开启桌面通知后新投稿/上架会弹系统通知；服务端写 server/data/logs/audit.log，配 webhook.url 后还会推企业微信/钉钉/Server酱。

> 管理动作也可以只在一个地方完成：admin.mengbot.com.cn →「市场 → 提示词商城」（pay 每次请求现签 60 秒服务票，
> 商城侧按 `MENGBOT_ADMIN_SECRET` 验签并记审计）。

## 署名规则

- 平台：MengBot 运营，页脚标注。
- 作品：卡片与详情展示**作者名 + 来源链接**；投稿表单署名默认取账号名，可改。
- 外部作品：保留原作者与原始链接，商城只做收录与试玩入口，不改变作品授权。

## 许可

web/ 与 server/ 为本项目自有代码；收录的作品与提示词版权归各自作者。
