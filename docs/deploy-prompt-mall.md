> 说明：本文中 `<hk-edge-ip>` / `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# 提示词商城 · 部署记录（prompt.mengbot.com.cn）

- 状态：**已上线（HTTPS）** · 2026-11-13
- 归属：MengBot 运营 · 域名 `prompt.mengbot.com.cn`

## 线上拓扑

```
用户 → prompt.mengbot.com.cn (<hk-edge-ip>，香港边缘)
        Caddy（自动 HTTPS，容器 mengbot-edge-edge-1）
          → http://<origin-ip>:80（百度云源站，nginx 按 Host 分流）
            → /            /opt/prompt-mall/web（静态前台）
            → /api/* /uploads/* → 127.0.0.1:8790（prompt-mall.service，Node 20）
```

与 `market.mengbot.com.cn` 同一边缘，但后端完全是独立进程与独立目录，互不影响。

## 源站（百度云 <origin-ip>）

| 项 | 值 |
| --- | --- |
| 代码目录 | `/opt/prompt-mall`（`web/` + `server/`） |
| 进程 | `systemctl status prompt-mall`，`User=mall`，监听 `127.0.0.1:8790` |
| 环境变量 | `/opt/prompt-mall/server/.env`（600，含 PORT/ADMIN_USER/ADMIN_PASSWORD/SECRET，以及 `MENGBOT_ADMIN_SECRET` = pay 的 `PAY_ADMIN_SECRET`、`MENGBOT_API_BASE`） |
| 数据 | `/opt/prompt-mall/server/data`（db.json / secret.key / uploads / logs），备份整目录 |
| 管理端口令 | `/opt/prompt-mall/ADMIN.txt`（600，root 可读） |
| nginx | `/etc/nginx/conf.d/prompt-mall.conf`：`server_name prompt.mengbot.com.cn` + `listen 8792`（内网预览） |
| 日志 | `journalctl -u prompt-mall -f`；nginx：`/var/log/nginx/prompt-mall.*.log` |

## 边缘（香港 <hk-edge-ip>）

`/opt/mengbot/deploy/edge/Caddyfile` 追加了：

```caddyfile
prompt.mengbot.com.cn {
	encode zstd gzip
	reverse_proxy http://<origin-ip>:80 {
		header_up Host {http.request.host}
		header_up X-Forwarded-Proto https
		flush_interval -1        # SSE 审核推送必须
	}
}
```

生效：`docker exec mengbot-edge-edge-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile`（证书自动签发）。
改动前的备份：`Caddyfile.bak-prompt-<时间戳>`。

HK 机没有 Node，也不需要：这里只做 TLS 与回源。若后续要把静态资源本地化，可在 compose 里给 edge 容器再加一个 `/opt/mengbot/prompt-mall-web` 挂载，`handle` 分支走 `file_server`，只把 `/api`、`/uploads` 回源。

## 验证记录（2026-11-16 发版：MengBot 登录 + 投稿重投 + 管理端对齐）

商城（源站 <origin-ip>）：

```
09:37  tar（web/ + server/，排除 server/data）→ /tmp/prompt-mall.tar.gz → /opt/prompt-mall
      备份：/opt/prompt-mall/backups/pre-20261116-093703.tgz（2.4 MB）
      systemctl restart prompt-mall → active
GET  /api/health                      200 {published:28, users:2}
POST /api/auth/register               410 mengbot_only
GET  /api/auth/session                200 {"ok":false,"user":null}
GET  /                                  200 含「确认回跳」弹窗，不再有旧账号密码入口
GET  /admin/                          200（新分页 + 最近审核记录）
```

pay 容器（同一台，管理台内置面板）：

```
09:38  只把 server/pay/{server.ts,admin.html} 换成本次版本（其余保持线上原样，
       未把工作区里尚未上线的广告设置等改动一起发出去）
      源备份：/opt/mengbot/pay-build/server/pay/*.bak-promptmall-20261116-093824
      镜像备份：mengbot-pay:pre-promptmall-20261116-093824
      构建：docker build → mengbot-pay:cloud → redeploy-pay.sh（tag 成 latest 并 docker run）
GET  /health                          200 {"ok":true,"mode":"manual","configured":true}
GET  /api/admin/promptmall/overview   200（x-admin-token，真实数据 pending 0 / published 28 / featured 1）
GET  /api/admin/promptmall/items?...  200 {items,total,page,pageSize}
GET  /api/admin/promptmall/audit?..   200（by=mengbot-service，能追到操作人）
无鉴权访问 /api/admin/promptmall/*    403（门禁照旧）
```

服务票通道（pay 容器 172.19.0.3 → nginx 172.19.0.1:8791 → 商场 127.0.0.1:8790）实测：
`/api/admin/stats`、`/api/admin/projects?page=1&pageSize=2`、`/api/admin/audit?limit=2` 全部 200，伪造票 401。

回滚：商城 `tar -xzf /opt/prompt-mall/backups/pre-20261116-093703.tgz -C /opt/prompt-mall && systemctl restart prompt-mall`；
pay `docker tag mengbot-pay:pre-promptmall-20261116-093824 mengbot-pay:latest && bash /opt/mengbot/redeploy-pay.sh`。

## 验证（2026-11-13 实测）

```
https://prompt.mengbot.com.cn/                200  8425 B
https://prompt.mengbot.com.cn/api/health      200  {"ok":true,"name":"mengbot-prompt-mall","counts":{"pending":0,"published":4,"users":1}}
https://prompt.mengbot.com.cn/admin/          200
https://prompt.mengbot.com.cn/demos/ember-run/ 200
http://prompt.mengbot.com.cn/                308 → https
```

## 源码位置（2026-11-16 核对）

- 运行源码：`F:\MyApp\eternal\mengbot\prompt-mall`（独立 git 仓库，线上就是它发上去的：首页 `web/index.html` 与线上逐字节一致）
- monorepo 里的 `mengbot/apps/prompt-mall` 是同一份内容的镜像（`web/`、`server/`、`docs/` 已同步）；改一边要同步另一边，
  否则按本文打包会发出旧代码。校验：两边 `server/scripts/smoke.mjs` 都应跑出 `97 PASS / 0 FAIL`。

## 更新部署（改完代码后）

```bash
# 本地打包（运行源码目录）
cd F:\MyApp\eternal\mengbot\prompt-mall
tar -czf prompt-mall.tar.gz --exclude server/data --exclude .git web server package.json README.md
scp prompt-mall.tar.gz root@<origin-ip>:/tmp/

# 服务器
cd /opt/prompt-mall && tar -xzf /tmp/prompt-mall.tar.gz && chown -R mall:mall /opt/prompt-mall
systemctl restart prompt-mall && systemctl is-active prompt-mall
curl -s -H "Host: prompt.mengbot.com.cn" http://127.0.0.1/api/health
```

## HTTPS（备用路径）

源站已装 certbot 2.9.0 与 `/var/www/certbot` webroot，脚本在 `/opt/prompt-mall/enable-https.sh`。
当前 TLS 由香港 Caddy 终止，源站只需要 HTTP；若哪天要绕开边缘直连源站 HTTPS，把 DNS 指向源站后跑一次该脚本即可。

## 待补（下一阶段）

1. ~~账号：接 MengBot 账号服务~~ —— 已完成：`POST /api/auth/mengbot` 用 `.mengbot.com.cn` 的 `mengbot_session` 换商城会话，
   前台只保留这一条登录通道（本地密码只给商城管理员进 `/admin/`，注册接口固定 410）。
2. 投稿审核：接口、前台与管理端都已具备；驳回后可原地重新投稿。「管理台内置面板」需要
   `MENGBOT_ADMIN_SECRET` = pay 的 `PAY_ADMIN_SECRET`（服务票 HMAC 同源），否则面板只能走本地管理员 token。
3. 运维：`server/data` 每日打包备份（`tar czf backup.tgz server/data`），迁移时 `secret.key` 必须一起走。
4. 部署后核对：`curl -s -H "Host: prompt.mengbot.com.cn" http://127.0.0.1/api/health` 的 counts 正常；
   `POST /api/auth/login` 对普通账号应返回 403 `mengbot_only`；`POST /api/auth/register` 返回 410。

## 与 market 的互链（导航）

- `prompt.mengbot.com.cn` 顶栏「资产中枢 ↗」+ 页脚「MengBot 资产中枢 ↗」→ `https://market.mengbot.com.cn/`（`apps/prompt-mall/web/index.html`，≤760px 隐藏顶栏那条，页脚保留）。
- `market.mengbot.com.cn` 导航「提示词商城」+ 页脚同名链接 → `https://prompt.mengbot.com.cn/`（`apps/market/scripts/build.mjs` 的 `NAV` 与 `footer()`）。

### market 侧发布要注意（踩过的坑）

香港机上有 `market-sync.timer`，**每 30 秒**跑 `market-rebuild.sh`：从百度云 API 拉发布状态，用 `/opt/mengbot/market-src`（apps/market 源码副本）重新构建并覆盖 `/opt/mengbot/market`。
所以手工替换 `/opt/mengbot/market/cn/*.html` 会在半分钟内被覆盖，正确做法是：

```bash
# 1) 改源码，而不是产物
scp apps/market/scripts/build.mjs root@<hk-edge-ip>:/opt/mengbot/market-src/scripts/build.mjs
# 2) 清掉指纹，触发一次重建（否则 overrides 没变会跳过）
ssh root@<hk-edge-ip> "rm -f /opt/mengbot/market-src/.published-overrides.md5 && systemctl start market-sync.service"
# 3) 验证
curl -s https://market.mengbot.com.cn/ | grep -c prompt.mengbot.com.cn
```
