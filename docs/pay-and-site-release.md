# 支付后台与官网的发布清单（pay.mengbot.com.cn / www）

> 2026-11-21 更新：生产 `pay.mengbot.com.cn` / `cloud.mengbot.com.cn/account` 已改为香港主机上的**原生 Node 进程**，
> 发布方式见 [pay-hk-native-deploy.md](./pay-hk-native-deploy.md)。本文件下面的 Docker / compose 流程
> 适用于百度云或自托管部署，不要在 HK 主机上执行。

本轮（广告、确认授权、线索备注、批量弹窗、007 权限）改的都是 **pay 服务**与**官网静态站**，它们**不在桌面包里**。
照下面两步发布即可；桌面包（0.1.258）只负责站内弹窗的客户端侧。

## 零、一条命令（推荐）

```bash
deploy/release-pay.sh            # 构建带日期 tag 的镜像 → 换容器 → 等 /api/public/site → 跑冒烟 → 失败自动回滚
deploy/release-pay.sh --build-only
deploy/release-pay.sh --rollback 20261116-113000   # 回上一个 tag

deploy/release-www.sh            # 构建并同步官网（保留上一版一份）
deploy/release-www.sh --rollback
```

覆盖项（环境变量）：`PAY_CONTAINER` `PAY_IMAGE` `PAY_ENV_FILE` `PAY_DATA_DIR` `PAY_PORT` `PAY_KEEP_TAGS`；
`WWW_TARGET` `WWW_BACKUP`；两个脚本都认 `NODE=/path/to/node`（构建机上 `node` 不在 PATH 时用）。

pay 脚本失败时会自动把上一个 tag 起回来并再验一次健康；官网脚本保留上一版一份，`--rollback` 直接换回。

## 一、发布 pay（mengbot-pay 容器）—— 手工版，脚本做的就是这些

```bash
# 1) 构建（在仓库根目录；上下文要包含 packages/contracts）
docker build -f server/pay/Dockerfile -t mengbot-pay:latest .

# 2) 换容器：数据卷/环境变量沿用现有的（DATABASE_URL 必须指向同一库）
docker stop mengbot-pay && docker rm mengbot-pay
docker run -d --name mengbot-pay --restart unless-stopped \
  -p 127.0.0.1:8788:8788 \
  --env-file /etc/mengbot/pay.env \
  -v /data/pay:/data \
  mengbot-pay:latest

# 3) 看启动日志：应出现表结构补列与 007 种子
docker logs --tail 50 mengbot-pay
```

启动时会自动完成（无需手工迁移）：

| 动作 | 由谁做 |
|---|---|
| `alter table admin_users add column if not exists must_change_password` | `ensureReady()` |
| `create unique index admin_users_single_007` | 同上（007 只能有一个） |
| 种下 007：仅当显式设置 `PAY_007_EMAIL` + `PAY_007_PASSWORD`（≥12 位）时创建，`must_change_password = true`；仓库无默认口令 | 同上 |
| `create table user_inbox` + `(user_id, created_at)` 索引 | `ensureInboxPopupSchema` |
| `alter table leads add column if not exists note_kind default 'note'` | 线索存储 `ready()` |

### 冒烟（容器起来后逐条跑，全绿才算发完）

```bash
B=http://127.0.0.1:8788
curl -s -o /dev/null -w 'health %{http_code}\n' $B/api/public/site            # 200
curl -s $B/api/public/ads | head -c 200; echo                              # {"market":…,"mall":…,"site":…,"surfaces":[…]}
curl -s $B/api/public/ads?surface=site | head -c 120; echo                 # {"surface":"site","ad":{…}}
curl -s -o /dev/null -w 'admin/session %{http_code}\n' $B/api/admin/ads     # 403（没会话）
curl -s -o /dev/null -w 'admin/inbox %{http_code}\n' $B/api/auth/inbox      # 401（没身份）
curl -s -o /dev/null -w 'confirm %{http_code}\n' "$B/confirm?to=https://www.mengbot.com.cn/"      # 200
curl -s -o /dev/null -w 'confirm-bad %{http_code}\n' "$B/confirm?to=https://evil.example.com/"      # 400
# 007 只可能有一个；下面应为 1
docker exec -i <postgres容器或客户端> psql "$DATABASE_URL" -tc "select count(*) from admin_users where role='system_007'"
```

首次登录 007 会被要求改密（`/api/admin/session` 回 `mustChangePassword: true`），改密接口 `POST /api/admin/password`
在权限豁免名单里——被强制改密的账号也进得来。

## 二、发布官网（www）

```bash
cd apps/www && node scripts/build.mjs          # 产出 dist/（构建脚本会自检本地资源引用与价格档位）
# 把 dist/ 同步到官网根目录（按现有做法，例如 rsync 到 Caddy 的站点目录）
rsync -a --delete dist/ /srv/www/www.mengbot.com.cn/
```

发布后官网应出现两枚右下角组件：**弹窗广告**（后台开了才有）与**机器人客服浮窗**（常驻，点开读 `/api/public/site`）。

## 三、桌面端

装 [MengBot-0.1.258](release/MengBot-0.1.258-setup.exe)。它会：

- 主进程带 Cloud 令牌问 pay 的 `/api/auth/inbox`（令牌不离开主进程）；
- 弹后台「通知用户」发的消息，关闭即回写已读。

前提：这台机器已登录 MengBot Cloud（`cloudAccount` 有令牌）。

## 四、回滚

- pay：`docker run` 上一层镜像 tag（建议构建时就打 `mengbot-pay:<日期>`，留下上一个 tag）。
- www：保留上一版 `dist/`（rsync 前先 `cp -a` 一份）。
- 数据都是**加列/加表**，回滚旧镜像不会报错；`note_kind`、`must_change_password`、`user_inbox` 留着不影响旧代码。
