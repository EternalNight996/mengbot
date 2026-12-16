> 说明：本文中 `<hk-edge-ip>` / `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# 单文件边缘部署（edge）

一个 Caddy 在 80/443 上按域名分流三套站点，适合从本地测试平滑迁到真实服务器。

| Host（.env） | 后端 | 内容 |
|---|---|---|
| `TEAMS_HOST` | `teams:8050` | 社区团队库（含 `/files` 仓库接口） |
| `DOCS_HOST` | `docs:3000` | 文档站（apps/docs 的 standalone 构建） |
| `CLOUD_HOST` | `cloud:80` | 自托管 home（其内部 Caddy → 8799/8800） |

`CLOUD_HOST` 上这些前缀同样**不走本机容器**，回源百度云统一 API：

| 路径 | 谁在用 |
|---|---|
| `/account*` | 云端账号页（登录、套餐、设备、下次跳转 `?next=`） |
| `/api/*` | 客户端全部接口：`/api/auth/*`、`/api/cloud/desktop/*`、`/api/public/config`（购买页套餐）、`/api/updates-consent` |
| `/cloud/desktop*` | 桌面端设备授权页（未登录会 302 到 `/account?next=`） |
| `/icon.png` | 账户页/授权页的 MengBot 图标 |

其余路径才落到 `cloud:80` 的静态网页壳（`/` 会 302 到 `/account`）。**不要把这些前缀改回 `cloud:80`**：网页壳对 `/api/*` 回 403 或 HTML，客户端会把“套餐接口 404/403”误报成“无法连接 Cloud”。

另有三个域名不走本机容器，直接回源百度云统一 API（`https://<origin-ip>:18088`，自签 TLS，按私有 CA 校验）：

| Host | 用途 |
|---|---|
| `pay.mengbot.com.cn` | 收款页与下单 API |
| `admin.mengbot.com.cn` | 运营后台（`/admin`） |
| `api.mengbot.com.cn` | 对外 API 主机名（给客户端/脚本用）：只放行 `/api/v1/*` 与 `/health`，其余路径（含 `/`、`/admin`、旧版接口）在边缘直接 404 |

## 本地测试

1. hosts 里把三个域名指到 `127.0.0.1`；
2. 证书目录（本地 CA 的 `server.crt`/`server.key`）挂到 edge 的 `/certs`；
3. `docker compose --env-file .env up -d --build`。

本地可以直接复用 `local-cloud/Caddyfile.certs` 的做法：把 `--env-file` 指向仓库外的 `local-cloud/.env`，或复制一份。

## 真实服务器

1. DNS：三个域名 A 记录指向服务器；
2. 留空证书挂载 / 不设 `EDGE_CERTS`，Caddy 自动申请正式证书；
3. 只暴露 80/443，云服务不需要再对外开端口。

## 说明

- `TEAMS_CONTEXT` 指向社区仓库（默认同级的 `mengbot-teams`）；
- 文档站由 `apps/docs/Dockerfile` 构建（standalone 输出）；
- 云端镜像用仓库根 `Dockerfile`（含 Chrome 的完整镜像）；想省体积可在 `ENGINES` 里留空。

## 发布市场（香港机）

```sh
# 本地：同步 + 构建
cd apps/market && node scripts/sync-client-files.mjs && node scripts/build.mjs
tar -czf /tmp/market.tgz -C dist cn global

# 上传并发布（页面 + 客户端可拉的 /files）
scp /tmp/market.tgz root@<hk-edge-ip>:/tmp/
ssh root@<hk-edge-ip> 'sh /opt/mengbot/deploy/edge/publish-market.sh'
```

页面 HTML 以 `Cache-Control: no-cache` 下发（CSS/JS/图片带版本号，按一年缓存）。不这么设，浏览器会按
`Last-Modified` 自己猜一个新旧窗口，发布后旧页面能在屏幕上停留几个小时。

`/files/*` 由 `/opt/mengbot/market/teams-files` 提供（catalog.json、技能包、团队文件夹，以及 `releases/` 下的
桌面端安装包）。`publish-market.sh` 备份页面与这几个客户端文件后，重建 `cn`/`global` 并刷新 `teams-files`，
**`releases/` 原地保留**——它不参与站点构建，删了会把自动更新和下载页一起打挂。

## 发客户端版本（releases）

安装包不在站点 tarball 里，单独发布；`/files/releases/latest/` 同时是下载页和 electron-updater 的源：

```sh
# 本地：electron-builder 产物在 release/
scp release/MengBot-<ver>-setup.exe release/MengBot-<ver>-setup.exe.blockmap release/latest.yml \
    root@<hk-edge-ip>:/tmp/
ssh root@<hk-edge-ip>
# 线上：版本目录 + latest（MengBot-Setup.exe 用硬链接指向同一个文件，省一半磁盘）
R=/opt/mengbot/market/teams-files/releases
mkdir -p "$R/<ver>" && cp /tmp/MengBot-<ver>-setup.exe* /tmp/latest.yml "$R/<ver>/"
cp /tmp/MengBot-<ver>-setup.exe* /tmp/latest.yml "$R/latest/"
ln -f "$R/latest/MengBot-<ver>-setup.exe" "$R/latest/MengBot-Setup.exe"
ln -f "$R/latest/MengBot-<ver>-setup.exe.blockmap" "$R/latest/MengBot-Setup.exe.blockmap"
# 旧版本移到 releases/archive/（保留回滚），别让 latest.yml 指回旧版本
```

验证：`latest.yml` 的 version 是新版本，`MengBot-Setup.exe` 的 Content-Length 与安装包一致，旧版本 URL 变 404。
百度云镜像由 `/usr/local/bin/mengbot-market-sync.sh` 每 5 分钟 rsync 一次，但**没有 --delete**：线上删掉的旧文件
要在 <origin-ip> 上手动删一次，否则 analytics 主机仍能拉到旧包。macOS 目前没有产物，下载页对应平台显示
「安装包筹备中」，出了安装包再把 mirror 填回 `apps/market/data/downloads.json`。

## 官网（今天挂在 app.mengbot.com.cn，后续切 www）

**现在的 www 是 Next.js 站**（`F:\MyApp\eternal\meng-you\web`），edge 用 `reverse_proxy` 转发到站点的源站
（`DEPLOY_HOST`；改动前用的是 `SITE_BACKEND` 的默认值 `http://<origin-ip>`，见下面「环境变量」一节）。

**当前入口是 `app.mengbot.com.cn`**；`www` 的站点块已经在 Caddyfile 里写好但被注释着，切换当天只有两步：
注掉 `app` 块、放开 `www` 块，然后 reload。apex（`mengbot.com.cn`）的 308 现在指向 `app`，切换时把那一行目标改成
`www` 即可——三处都在同一个文件里，改完 `curl -sI` 就能验收。

> 上一版是静态站 `apps/www/dist`（`file_server` 发 `/opt/mengbot/www`）。那套产物仍留在磁盘上，作为回滚目标；
> 回滚只需要把 Caddyfile 里 `www` 的 `reverse_proxy` 换回 `root * /srv/www` + `file_server`。

路由按前缀分给两个主人，顺序不能改（Caddy 的 `handle` 是按书写顺序匹配的第一条为准）：

| 路径 | 去哪 | 为什么 |
|---|---|---|
| `/api/admin/*` | **站点自己** | 站点的同源网关先向 `api.mengbot.com.cn/api/admin/session` 核对 MengBot 管理员身份，再带服务端 token 转发给它自己的后端。这一段绝不能交给统一 API，否则站点后台直接消失 |
| `/api/auth/*` | 统一 API | 登录态（`/api/auth/me`）与注册/验证码都在这边 |
| `/api/v1/*` | 统一 API | 价格目录 `/api/v1/market/plans` 等 |
| `/api/public/*` | 统一 API | 公告、联系方式、线索 |
| `/api/*`（其余） | 站点自己 | 站点自己的内容接口 |
| `/icon.png` | 统一 API | 控制台与站点用同一枚图标 |
| 其余 | 站点自己 | Next.js 页面与静态资源 |

HTML 以 `Cache-Control: no-cache` 下发，`css/js/png/svg/ico/woff2` 按一年 immutable 缓存；`/api/*` 的响应不套这条
规则，保留各自的 `Cache-Control`。

站点自己需要三个环境变量（写在站点运行时的 env，不是边缘的）：

```sh
MENGBOT_API_BASE=https://api.mengbot.com.cn   # 网关核对身份用
ADMIN_BACKEND=http://127.0.0.1:8080          # 站点自己的后端（Rust）
ADMIN_TOKEN=…                                 # 网关转发时附的 Bearer，只在服务端
```

### DNS 与备案

- `app.mengbot.com.cn`（以及后续的 `www.mengbot.com.cn`）和 apex `mengbot.com.cn` 的 A/AAAA 记录都指到边缘机
  （香港 `<hk-edge-ip>`）；apex 直接给 A 记录，
  不要只留 CNAME，否则 `mengbot.com.cn → www` 的 308 会先被 DNS 层带走；
- 80/443 必须可达：Caddy 用 HTTP-01/TLS-ALPN 自动签证书，套 CDN 时不要关掉这两个端口或强制回源到 80；
- 大陆访问需要 ICP 备案，备案主体、备案号要和首页底部写的一致；备案下来之前别在大陆渠道推广这个域名。

### 环境变量（仓库不再写真实地址）

Caddyfile 的反代目标只写 `{$DEPLOY_HOST}`；真实地址放仓库外的 `deploy/edge/.env`（`.env.example` 里的占位符照填）：

```sh
export DEPLOY_HOST=<origin-ip>     # 源站地址：Caddyfile 反代目标、check-app-tls.sh 第 6 段、market-rebuild.sh 默认 API
export BACKUP_HOST=<hk-edge-ip>    # 异地备份目的机：deploy/ops/pg-backup.sh
```

- `DEPLOY_HOST` 没设时 `compose.yaml` 直接报错（`set DEPLOY_HOST`）；没设时 Caddy 的回源指向保留域名 `origin-not-set.invalid`，解析必然失败，不会打到错误主机。
- `mem.*` 以前用 `SITE_BACKEND`（它的默认值就是源站地址）。compose 从来没把这个变量送进容器，真正生效的只有 Caddyfile 里的默认值；这次默认值并入 `DEPLOY_HOST`，`.env` 里的 `SITE_BACKEND` 不再影响反代。
- `market-rebuild.sh` 由 systemd 定时跑：单元里要加 `Environment=DEPLOY_HOST=<origin-ip>`，或直接设 `MARKET_SITE_API`。
- 备份脚本：`deploy/ops/pg-backup.sh` 要 `BACKUP_HOST`（推给边缘），`deploy/backup.sh` 要 `DEPLOY_HOST`（拉源站 dump）。

### 首次部署

```sh
# 1) 站点源站（<origin-ip>）：拉代码、构建、起服务
cd /srv/meng-you/web && npm ci && npm run build && npm run start   # 或交给它自己的 systemd/pm2

# 2) 边缘：确认 SITE_BACKEND 指向源站，然后重载
grep DEPLOY_HOST deploy/edge/.env
scp deploy/edge/Caddyfile root@<hk-edge-ip>:/tmp/Caddyfile.next
ssh root@<hk-edge-ip> 'sh /opt/mengbot/deploy/edge/reload-edge.sh'
```

`publish-www.sh` 只对旧的静态产物有效，Next.js 站不使用它（`next build` 的产物由站点进程自己读）。

### 验证

```sh
curl -sI https://app.mengbot.com.cn/ | sed -n '1p;/[Cc]ache-[Cc]ontrol/p'   # 期望 200 + Cache-Control: no-cache
curl -s  https://app.mengbot.com.cn/api/public/site                         # 期望 JSON（contacts/notice）
curl -sI https://mengbot.com.cn/ | sed -n '1p;/[Ll]ocation/p'               # 期望 308 + Location: https://app.mengbot.com.cn/
curl -sI https://www.mengbot.com.cn/styles.css | grep -i cache-control      # 期望 max-age=31536000, immutable
```

登录态另看一处：统一 API 上设了 `MB_SESSION_COOKIE_DOMAIN=.mengbot.com.cn` 时，`www` 才能通过 `/api/auth/me` 认出已登录
用户；不设就只有各子域各自的 Cookie，官网显示「未登录」（功能不受影响）。

## 改边缘配置

```sh
scp deploy/edge/Caddyfile root@<hk-edge-ip>:/tmp/Caddyfile.next
ssh root@<hk-edge-ip> 'sh /opt/mengbot/deploy/edge/reload-edge.sh'
```

`reload-edge.sh` 先备份、再用**线上同一套证书与 env** 在临时 Caddy 容器里校验，校验不过自动还原，通过后重启 `edge`。

## 计数与交互

市场网页和客户端都直接调用 `https://api.mengbot.com.cn/api/v1/market/{items,teams,stats,events}`；
边缘不再自带统计服务（旧的 `stats` 服务与 `handle /api/*` 已移除，备份在服务器同目录）。

## 改边缘配置的铁律（2026-11-15 事故后新增）

**线上的 `/opt/mengbot/deploy/edge/Caddyfile` 是唯一真相，仓库里这份只是镜像。**

事故：2026-11-15 把仓库里的副本整体 scp 覆盖到线上，而线上早已手改演进出 `accounts.mengbot.com.cn`、`prompt.mengbot.com.cn`、
`mem.mengbot.com.cn` 三个站点段和 `api` 的 `/files/*`。覆盖后这三个站点立刻 404/断连（`prompt` 与 `accounts` 全部下线），
`app` 也起不来。已用备份 `Caddyfile.bak-1794595187` 恢复，并把 app 段以**追加**方式加回去。

所以：

1. **改之前先拉线上版**：`scp root@<hk-edge-ip>:/opt/mengbot/deploy/edge/Caddyfile deploy/edge/Caddyfile`
2. **只做增量**：在拉下来的文件上追加/修改目标段，别拿仓库旧副本覆盖线上。
3. **推之前先 diff**：`diff <(ssh root@… 'cat /opt/mengbot/deploy/edge/Caddyfile') deploy/edge/Caddyfile` —— 只允许出现你本来要改的那几行。
4. **reload 前必须 validate**：`docker exec mengbot-edge-edge-1 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`，
   输出必须是 `Valid configuration`；不通过就别 reload（Caddy 会拒绝坏配置，但别赌）。
5. **reload 后逐台点名**：
   ```sh
   for h in app prompt accounts mem market pay cloud admin analytics api; do
     printf '%-10s %s\n' "$h" "$(curl -sS -o /dev/null -m 12 -w '%{http_code}' https://$h.mengbot.com.cn/)"
   done
   ```
   期望：app 200 / prompt 200 / accounts 302 / mem 302 / market 200 / pay 302 / cloud 200 / admin 200 / api 404（根路径设计如此）/ analytics 404（umami 根路径）。
   任何一个变 ERR 或 000，立刻回滚到上一份 `.bak-*`。
6. 事故恢复命令（30 秒）：
   ```sh
   cp -a /opt/mengbot/deploy/edge/Caddyfile.bak-<时间戳> /opt/mengbot/deploy/edge/Caddyfile
   docker exec -w /etc/caddy mengbot-edge-edge-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
   ```

