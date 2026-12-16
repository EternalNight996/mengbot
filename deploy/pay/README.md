> 说明：本文中 `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# 统一 API（百度云）发布

主机 `<origin-ip>`；容器 `mengbot-pay`（compose 项目 `mengbot-pay`，`127.0.0.1:18788`）。

```
/opt/mengbot/deploy/pay/
  compose.yaml   容器定义：镜像、端口、pay.env、市场数据挂载
  pay.env        从旧容器导出的环境变量（0600，不入库）
  deploy.sh      构建 + 重建 + 健康检查 + 回滚
  to-compose.sh  一次性迁移脚本（从手工 docker run 迁到 compose，已执行）
```

```sh
# 本地打包源码 → 上传 → 发布
# apps/market/data 与 apps/market/dist/cn/files 必须一起打包：Dockerfile 会把它们复制进镜像
#（缺了会在 COPY 步骤失败）。先跑一次 apps/market 的 build 再打包。
tar -czf /tmp/pay-src.tgz -C <staging> server packages apps/market/data apps/market/dist/cn/files
scp /tmp/pay-src.tgz root@<origin-ip>:/tmp/
ssh root@<origin-ip> 'sh /opt/mengbot/deploy/pay/deploy.sh'
```

`deploy.sh` 的步骤：解压到 `/opt/mengbot/pay-build` → 把当前镜像打成 `mengbot-pay:previous` →
用 `server/pay/Dockerfile` 构建 → `docker compose up -d --force-recreate` → 健康检查，失败把 `:previous`
重新打回 `:latest` 再来一遍。

**为什么用 compose**：之前容器是手工 `docker run` 起的，重建时丢掉 `/opt/mengbot/market-data:/data/market` 挂载，
API 仍返回 200 但目录为空（`total: 0`）。现在挂载写在 `compose.yaml` 里，`deploy/monitor.sh` 也会对这种
"能访问但目录为空"的情况告警。

## 市场数据在镜像里

`server/pay/Dockerfile` 会把 `apps/market/data/*.json` 复制进 `/app/market-data` 并设 `MARKET_DATA_DIR`。
因此即使有人手工 `docker run` 起容器、没挂 `/opt/mengbot/market-data`，目录接口也不会变成空列表
（已验证：无挂载的容器同样返回 `total: 355`）。宿主机挂载仍然优先生效，用于不发版更新数据。

## 官网线索与官网配置（2026-11-15）

pay 服务现在同时是官网的数据后端：`/api/public/site`（客服联系方式/公告）、`/api/public/leads`（咨询线索）、
以及管理端的 `/api/admin/leads`、`/api/admin/site`。容器必须带这三个环境变量，否则线索与配置会落到镜像内的临时路径、重启即丢：

```sh
-e PAY_LEADS_FILE=/data/leads.json      # 无 DATABASE_URL 时的回退文件（有 PG 时线索进 leads 表）
-e PAY_SITE_FILE=/data/site.json        # 官网联系信息与公告
-e MB_SESSION_COOKIE_DOMAIN=.mengbot.com.cn   # 让 app.mengbot.com.cn 能看到 mengbot_session
```

线上更新流程（源站 <origin-ip>，构建上下文 `/opt/mengbot/pay-build`）：

```sh
# 1) 同步 server/pay 下的改动（leads.ts / site.ts / server.ts / permissions.ts / admin.html / site-admin.js）
tar -czf pay-update.tgz server/pay/{leads.ts,site.ts,server.ts,permissions.ts,admin.html,site-admin.js}
scp pay-update.tgz root@<origin-ip>:/tmp/ && ssh root@<origin-ip> 'tar -xzf /tmp/pay-update.tgz -C /opt/mengbot/pay-build'

# 2) 重建镜像并切换（redeploy 里带全部 -e，容器名 mengbot-pay）
ssh root@<origin-ip> 'cd /opt/mengbot/pay-build && docker build -f server/pay/Dockerfile -t mengbot-pay:cloud . && bash /opt/mengbot/redeploy-pay.sh'

# 3) 验收
curl -s https://pay.mengbot.com.cn/api/public/site | head -c 120
curl -s -o /dev/null -w '%{http_code}\n' https://app.mengbot.com.cn/api/admin/session   # 401
```

注意：`admin.html` 依赖同目录的 `site-admin.js`（服务启动时 `readFileSync`），只传其一会让容器起不来。
,## 教训：容器环境变量必须整份 `--env-file`，不能手写 -e 列表（2026-11-15）,,事故：重建 pay 镜像后用旧版 `redeploy-pay.sh`（手写 `-e` 列表）重启容器，那份列表漏了 `OIDC_ADMIN_SECRET`（它在,`/opt/mengbot/deploy/pay/pay.env` 里）。后果链条是：,,```,OIDC_ADMIN_SECRET 缺失 → oidcClientKey() 退回别的值 → 已存库里 oidc_clients.client_secret 解不开,  → 日志出现「[oidc] client secret 解密失败，已跳过: memory-eternal-cloud」,  → 该 client 被跳过 → /auth?client_id=memory-eternal-cloud 返回 400 invalid_client,  → mem.mengbot.com.cn 的云端登录整条断掉（前端只看到 400 错误页）,```,,修复：`redeploy-pay.sh` 改成 **`--env-file /opt/mengbot/deploy/pay/pay.env`**，只额外覆盖四个容器专属量：,,```sh,-e PAY_LEADS_FILE=/data/leads.json,-e PAY_SITE_FILE=/data/site.json,-e MB_SESSION_COOKIE_DOMAIN=.mengbot.com.cn,-e MARKET_DATA_DIR=/app/market-data,```,,仓库里的 `deploy/pay/redeploy-pay.sh` 就是这个版本（从线上拉回来的），以后直接用它，别再手写 -e。,,### 验收（改 pay 环境变量后必须跑）,,```sh,docker exec mengbot-pay printenv | grep -c OIDC        # 期望 ≥2（OIDC_ADMIN_SECRET / OIDC_COOKIE_KEYS）,docker logs --tail 60 mengbot-pay | grep -i '解密失败' # 期望 0 行,curl -sS -o /dev/null -w '%{http_code}\n' \,  'https://accounts.mengbot.com.cn/auth?response_type=code&client_id=memory-eternal-cloud&redirect_uri=https%3A%2F%2Fmem.mengbot.com.cn%2Fmemory-eternal%2Fapi%2Fcloud%2Fauth%2Fcallback&scope=openid+profile+email&state=t',# 期望 303（跳 /interaction/…），400 = client 没加载,```,,注意：用 curl 走 `/interaction/…` 必然 400（缺 interaction cookie），那是**预期**；判断真实可用性要用浏览器打开,`https://mem.mengbot.com.cn/`，应看到「登录 MengBot 云端」表单。

## 控制台登录：只认 MengBot Cloud 账号（2026-11-15）

- 前端：`admin.html` 的登录卡片只剩一个按钮「用 MengBot Cloud 账号登录」→ `/auth/cloud/start`（OIDC 授权码流程，
  回调后 `/auth/cloud/finish` 校验 Cloud 会话、在 `admin_users` 里找角色，然后种下 `pay_admin` 会话）。
  `login()` 现在就是 `location.href='/auth/cloud/start'`；旧的邮箱/口令输入框已移除。
- 服务端：`POST /api/admin/login` 与 `/api/admin/login-account` **默认返回 403**（`password_login_disabled`），
  只有显式设 `PAY_ALLOW_PASSWORD_LOGIN=1` 才作为应急通道存在。

应急时：在 pay.env 里加 `PAY_ALLOW_PASSWORD_LOGIN=1` → 重新部署 → 用 `PAY_ADMIN_PASSWORD`；用完删掉这行。

## 会话签名密钥（必填，2026-11-19）

pay 启动时校验 `PAY_ADMIN_SECRET`：缺失、空白或短于 32 字符会**直接退出**，不再回落到
`PAY_ADMIN_PASSWORD|PAY_ADMIN_TOKEN`。生成：

```sh
openssl rand -base64 48
```

它同时签后台会话、OIDC 交互 Cookie 与 prompt-mall 服务票；轮换后所有后台会话需要重新登录（预期）。
`PAY_ADMIN_TOKEN` / 请求头 `x-admin-token` 的认证路径已删除。

007 只在同时设置 `PAY_007_EMAIL` 与 `PAY_007_PASSWORD`（≥12 位）时引导创建，且首次登录会被强制改密；
仓库里没有默认账号，也没有默认口令。

存量 007 如果仍接受旧默认口令：设置了 `PAY_007_PASSWORD` 会就地改掉并强制改密；没设置则**禁用该账号**
并把 users 表的口令随机化（控制台登不进去，直到按上面方式设置后重启）。这是有意的 fail-closed。

## 运维告警令牌（2026-11-19）

`daily-reconcile.sh` / `restore-verify.sh` 改用 `PAY_ALERT_TOKEN` 打 `POST http://127.0.0.1:18788/api/admin/alert`，
请求头 `x-alert-token`。它只够调这一个路由，不带角色、可单独轮换。

`PAY_ADMIN_TOKEN` / 请求头 `x-admin-token` 的认证路径已删除：它等价于 `super_admin`、不查库、不受
`session_version` 撤销，且所有前置代理都会原样透传。两个脚本在 `PAY_ALERT_TOKEN` 为空时静默跳过告警。

验收：

```sh
curl -s https://admin.mengbot.com.cn/ | grep -o '用 MengBot Cloud 账号登录'      # 有
curl -s https://admin.mengbot.com.cn/ | grep -c 'id="adminEmail"'             # 0
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://admin.mengbot.com.cn/api/admin/login -d '{}' -H 'content-type: application/json'   # 403
curl -s -o /dev/null -w '%{http_code}\n' https://admin.mengbot.com.cn/auth/cloud/start   # 302 → accounts.mengbot.com.cn/auth
```

## 环境变量（地址不入库）

上面 scp / ssh 示例里的 `<origin-ip>` 是占位符，实际地址见私有运维手册。`deploy.sh` 在主机本机执行，不需要额外环境变量。
