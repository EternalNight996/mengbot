> 说明：本文中 `<hk-edge-ip>` / `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# MengBot 运维手册（发布 / 回滚 / 备份 / 排障）

> 最后更新：2026-11-16。命令默认在**源站** `root@<origin-ip>` 执行；边缘是 `root@<hk-edge-ip>`。

## 1. 拓扑与端口

| 位置 | 组件 | 端口 | 说明 |
| --- | --- | --- | --- |
| 边缘（香港） | Caddy | 443 | 唯一对外入口，按 Host 分流 |
| 源站（百度） | api-proxy（nginx alpine，host 网络） | **18088** TLS | 只允许边缘 IP（<hk-edge-ip>）与本机，其余 403 |
| 源站 | mengbot-pay（容器） | 127.0.0.1:**18788** → 8788 | 只绑回环 |
| 源站 | mengbot-pg（容器） | 0.0.0.0:15432 | iptables 只允许回环（`pg-port-guard.service`） |
| 源站 | nginx（系统） | 80 | 老站点 |

## 2. 发布流程（pay）

```bash
# 1) 本地：改完先自测
pnpm exec tsc -p tsconfig.server.json --noEmit
node node_modules/vitest/vitest.mjs run server/pay

# 2) 上传「只改了的那几个文件」到 /tmp/cd-*.ts(T|html|json)
# 3) 源站：备份 → 覆盖 → 重建 → 重打标签 → 重启
cd /opt/mengbot/pay-build
cp server/pay/server.ts "server/pay/server.ts.bak-<主题>-$(date +%Y%m%d-%H%M%S)"
install -m 666 /tmp/cd-xxx.ts server/pay/server.ts
docker build -f server/pay/Dockerfile -t mengbot-pay:cloud .
docker tag mengbot-pay:latest "mengbot-pay:pre-<主题>-$(date +%Y%m%d-%H%M%S)"
IMAGE=mengbot-pay:latest bash /opt/mengbot/redeploy-pay.sh
curl -fsS http://127.0.0.1:18788/health
```

**铁律**

1. 线上 `server.ts` 与仓库工作区**不是同一份**（线上缺 `admin-roles.ts` 等本地模块）。发布只能做「基线 + 最小补丁」，禁止把本地整份 `server.ts` 传上去——2026-11-16 就因为整份覆盖导致容器崩溃循环。
2. `redeploy-pay.sh` 会执行 `docker tag mengbot-pay:cloud latest`，**回滚必须同时改两个标签**：`docker tag <旧tag> mengbot-pay:cloud` 再 `docker tag <旧tag> mengbot-pay:latest`。
3. 补丁脚本用**断言**：锚点没命中就抛错。CRLF 文件里用 `\n` 锚点会静默失败（踩过三次）。

## 3. 回滚

| 场景 | 动作 |
| --- | --- |
| pay 新版本异常 | `docker tag mengbot-pay:pre-<主题>-xxx mengbot-pay:cloud && docker tag mengbot-pay:pre-<主题>-xxx mengbot-pay:latest && IMAGE=mengbot-pay:latest bash /opt/mengbot/redeploy-pay.sh` |
| 单个页面/文案 | 用 `server/pay/<文件>.bak-<主题>-*` 覆盖回去再重建 |
| 边缘路由 | `/opt/mengbot/deploy/edge/Caddyfile.bak-*` → **就地写回**（`cat 备份 > Caddyfile`，不能 cp/install，会换 inode） → `docker exec mengbot-edge-edge-1 caddy reload` |
| 数据 | `mengbot-backup.timer` 每天 03:30；恢复见第 5 节 |

## 4. 发布检查单

- [ ] `tsc --noEmit` 通过；相关 vitest 通过
- [ ] 补丁脚本每条锚点都命中（无 ASSERT 报错）
- [ ] `docker build` 成功且容器 `Up`（不是 Restarting）
- [ ] `/health` 返回 `{"ok":true}`
- [ ] 用户侧：`/pricing` `/subscribe` `/account` 200
- [ ] 运营侧：`admin.mengbot.com.cn/admin` 200、新面板能加载
- [ ] 打标签 `mengbot-pay:pre-<主题>-<时间>` 作为回滚点

## 5. 备份与恢复

| 项 | 命令 / 位置 |
| --- | --- |
| 每日备份 | `mengbot-backup.timer` 03:30 → `/opt/mengbot/backups/pg/pg-*.dump`（保留 14 天） |
| 异地 | 同步到边缘 `<hk-edge-ip>:/opt/mengbot/backups/pg`（源站公钥已授权） |
| 手工备份 | `/opt/mengbot/ops/pg-backup.sh` |
| 恢复演练 | `mengbot-restore-verify.timer` 每周日 04:30 → 导入临时库比对行数，失败推飞书告警 |
| 真恢复 | `docker exec mengbot-pg sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean /tmp/x.dump'`（先停 pay 写入） |

## 6. 安全配置（已上线）

| 项 | 值 |
| --- | --- |
| PG 端口 | iptables 只允许回环（`pg-port-guard.service`） |
| 源站 TLS | nginx `allow <hk-edge-ip> / 127.0.0.1 / <origin-ip>; deny all;` |
| 接口限速 | 下单 10/min、验证码发送 5/10min、验证码校验 10/10min、后台登录 10/10min、扣点 120/min、告警 30/min |
| 管理台二次验证 | TOTP（`admin_users.totp_secret`），007/超管/管理员强制；逃生开关 `PAY_ADMIN_TOTP=off` |
| 告警 | 配置变更 / 点数调整 / 对账异常 / 恢复演练失败 → 飞书（签名校验）+ 邮件 |
| 对账 | `mengbot-reconcile.timer` 每天 09:10 |

## 7. 排障速查（都在这台机器上踩过）

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 容器 `Restarting`，日志 `ERR_MODULE_NOT_FOUND` | 把本地整份 `server.ts` 传上去了 | 回滚到 `server.ts.bak-*` 重建 |
| 页面 404 但代码里有路由 | 新路由落在兜底 `return json(res,404)` 之后 | 把路由挪到兜底之前 |
| 后台菜单项消失 | `ADMIN_RESOURCES` 没这个资源 → 前端 `can()` 为 false | 四处一起加：RESOURCES / LABELS / Casbin 策略 / `adminPermissionFor` |
| Caddy 改了没生效 | bind-mount 单文件被 `cp` 换了 inode | `cat 新文件 > Caddyfile` 就地写回再 reload |
| 脚本通过 `bash -s` 执行只跑一半 | `docker exec -i` 吃掉了上层 stdin | 去掉 `-i`，或把脚本 scp 成文件再跑 |
| 飞书告警 19022 Ip Not Allowed | 机器人勾了 IP 白名单且源站不在名单里 | 取消 IP 白名单，只留「签名校验」 |
| 告警原因乱码 | 用 PowerShell 拼 JSON（GBK）提交 | 用 UTF-8 文件 `--data-binary @file` 提交 |

## 8. 磁盘

源站 40G，曾到 97%。清理项：`journalctl --vacuum-size=150M`、`/var/log/btmp.*`、`auth.log.*`、`docker image prune`、老的回滚镜像（保留最近 5 个 `mengbot-pay:pre-*`）。


## 9. 运维面板（admin → 运维）

`GET /api/admin/ops-status` 读两个由脚本写下的状态文件（pay 容器把 `/opt/mengbot/pay-data` 挂成 `/data`）：

| 文件 | 写入者 | 内容 |
| --- | --- | --- |
| `/data/backup-status.json` | `pg-backup.sh` | 最后运行时间、成败、文件名、大小、异地是否同步、本地份数 |
| `/data/reconcile-status.json` | `daily-reconcile.sh` | 最后运行时间、是否通过、差异条数、最近几行摘要 |

面板路径：`admin.mengbot.com.cn/admin` → 侧栏「运维」（权限资源 `settings`）。两条定时任务都在第 5 节，脚本在 `mengbot/deploy/ops/`。


## 10. 云电脑履约模式

| 模式 | env | 说明 |
| --- | --- | --- |
| 人工 | `CLOUD_DESKTOP_PROVIDER=manual` | 无影个人版等无 API 的厂商：下单落 `pending_manual`，运营在后台「标记已开通」 |
| 通用 HTTP | `generic` + `CLOUD_DESKTOP_API_BASE/API_TOKEN` | 厂商提供 REST 时用，接口约定见 `docs/pay/cloud-desktop-provider.md` |
| 演示 | `mock`（默认） | 只用于联调，不要在生产给用户看到"已开通" |

切模式只需改 `pay.env` 后 `bash /opt/mengbot/redeploy-pay.sh`，已有实例不受影响。

## 备份与边缘配置要的环境变量（地址不入库）

- `deploy/ops/pg-backup.sh`（源站推异地）：`export BACKUP_HOST=<hk-edge-ip>`；没设会以 `set BACKUP_HOST` 报错退出。
- `deploy/backup.sh`（拉源站 dump）：`export DEPLOY_HOST=<origin-ip>`。
- 边缘 `Caddyfile` 的反代目标用 `{$DEPLOY_HOST}`：`deploy/edge/.env` 里必须有它，否则 `compose` 直接报错。
