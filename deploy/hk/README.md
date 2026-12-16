> 说明：本文中 `<hk-edge-ip>` 为地址占位符，实际地址见私有运维手册。

# 香港服务器：现状、发版与排障

> 最后一次更新：2026-11-08。当前生产：`<hk-edge-ip>`（华纳云香港 CN2，2 核 4G / 50G / 5M）。
> 三个站点共用一个 edge Caddy，按 Host 分流；对外只开 22 / 80 / 443。

## 1. 线上是什么

| 域名 | 服务 | 容器 | 内存 |
|---|---|---|---|
| `cloud.mengbot.com.cn` | 云端 home（API、配对、webhook） | `mengbot-edge-cloud-1` | ~330 MB |
| `docs.mengbot.com.cn` | 文档站（Next） | `mengbot-edge-docs-1` | ~65 MB |
| `teams.mengbot.com.cn` | 社区团队库（Next） | `mengbot-edge-teams-1` | ~70 MB |
| — | 边缘 Caddy（80/443、证书） | `mengbot-edge-edge-1` | ~17 MB |
| — | cloud 的 loopback 小 Caddy | `mengbot-edge-cloud-edge-1` | ~12 MB |

未上线：`accounts` / `composio`（Cloudflare Workers，需要把 `mengbot.com.cn` 的 NS 迁到 Cloudflare，
与「备案走百度云」冲突，押后）。

## 2. 目录

```
/opt/mengbot              仓库（源码 + deploy/edge 编排）
/opt/mengbot-teams        mengbot-teams 仓库（edge 的 teams 构建上下文）
/opt/mengbot/backups      每日备份
```

## 3. 发版：本地构建 + 推镜像（不要在生产机构建）

> 这台 2 核 4G 上跑 `docker compose build` 会吃满 CPU 和内存，
> **直接把三个站点和 SSH 一起拖死**（实测：站点 20 秒超时、SSH 握手超时）。

```powershell
# 1) 本地构建（8 核约 6 分钟；USE_DISTRO_CHROMIUM=1 见下）
cd F:\MyApp\eternal\mengbot\mengbot
docker build --build-arg USE_DISTRO_CHROMIUM=1 -t mengbot:new .

# 2) 流式推送（docker save | gzip | ssh | docker load，约 476MB / 5M 带宽 14 分钟）
node tmp/ssh-tools/stream-push.js mengbot:new

# 3) 服务器更新（必须整栈 up，见「排障」）
docker tag mengbot:new mengbot:latest
cd /opt/mengbot/deploy/edge && docker compose up -d
```

## 4. 三个必须知道的坑

1. **只 `up -d cloud` 会让站点 502**：`cloud-edge` 与 `cloud` 共享网络命名空间
   （`network_mode: service:cloud`），只重建 cloud 会让 cloud-edge 的监听失效。
   **永远用 `docker compose up -d` 整栈。**
2. **`npmmirror` 在这台机器上不可用**（实测 94 B/s）。teams / docs 的 Dockerfile 里
   写死了它，构建前要改成 `registry.npmjs.org`（实测 500–800KB/s）。
3. **Chrome for Testing 从 `storage.googleapis.com` 拉不下来**（卡在 5% 后失败 3 次）。
   构建时传 `USE_DISTRO_CHROMIUM=1`，改用 Debian 的 chromium（`/usr/lib/chromium/chromium`）。

## 5. 常用命令

```bash
cd /opt/mengbot/deploy/edge
docker compose ps                 # 状态
docker compose logs -f cloud      # 云端日志
docker compose logs -f edge       # 证书 / 路由
docker compose restart            # 全部重启
docker compose exec cloud node dist-server/pair-cli.js   # 新配对码
```

## 6. 备份与恢复

- 每日 03:20：`/opt/mengbot/deploy/hk/backup.sh`，保留 7 份，落在 `/opt/mengbot/backups/`；
- 原理：`docker compose pause cloud` → 打包 `/data` 卷 → `unpause`（不中断服务，只短暂不可写）；
- 恢复：`bash /opt/mengbot/deploy/hk/restore.sh <备份文件>`；
- **异地**：配 `OSS_BUCKET` + `ossutil` 后会自动传一份到 OSS；只有同机备份不算备份。

## 7. 容量

2 核 4G：三个站点常驻约 500MB，剩 3.4G 给 bot 会话（每个热引擎 250–450MB）。
5M 带宽：日常够用，构建和镜像拉取是瓶颈；大文件（安装包、用户附件）走对象存储，别放这台。

## 8. 待办

- `mengbot.com.cn` / `www`：等备案（百度云接入），通过后官网可上；
- `accounts` / `composio`：需要 Cloudflare zone，暂缓；
- 多租户：需共享 Caddy + 每租户容器 + 泛解析子域，4G 大约再加 5–6 个租户。

## 环境变量（地址不入库）

`deploy/backup.sh` 从源站拉 dump 并回传，源站地址取 `DEPLOY_HOST`：

```sh
export DEPLOY_HOST=<origin-ip>   # 实际地址见私有运维手册
sh /opt/mengbot/deploy/backup.sh
```

反方向的 `deploy/ops/pg-backup.sh`（源站推备份到本机）要 `BACKUP_HOST=<hk-edge-ip>`。
