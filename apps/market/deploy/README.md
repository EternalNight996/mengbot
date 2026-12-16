> 说明：本文中 `<hk-edge-ip>` 为地址占位符，实际地址见私有运维手册。

# market 部署（香港 edge）

## 站点

- 域名：`market.mengbot.com.cn` → 香港 <hk-edge-ip>
- 文件：`/opt/mengbot/market/{cn,global}`，intl 复制为 `cn/intl`
- Caddy：`/opt/mengbot/deploy/edge/Caddyfile` 中 `market.mengbot.com.cn` 块
  - `handle /api/*` → `stats:8080`
  - `handle { root * /srv/market/cn; file_server }`
- compose：`/opt/mengbot/deploy/edge/compose.yaml`
  - edge 服务挂载 `/opt/mengbot/market:/srv/market:ro`
  - `stats` 服务：node:20-alpine，挂载 `./stats:/app`，运行 `server.mjs`
- 统计：`/opt/mengbot/deploy/edge/stats/data/stats.json`（今日/累计/点赞/浏览）

## 发版

`npm run publish` 会先同步 `data/client-files/`、从 `mengbot-teams` 重新抽取团队目录，再构建并自检；
所以每次发版得到的 `/files/catalog.json` 都与团队仓当前内容一致，桌面端下一次拉取即可看到新模板。

```bash
cd apps/market
npm run publish
tar -czf /tmp/market.tgz -C dist cn global
scp /tmp/market.tgz root@<hk-edge-ip>:/tmp/
ssh root@<hk-edge-ip> 'sh /opt/mengbot/deploy/edge/publish-market.sh'
```

脚本会备份 `cn`/`global` 与 `teams-files` 的 catalog/packages/skills/teams，重建页面，再刷新 `/files` 镜像；
`/opt/mengbot/market/teams-files/releases/`（桌面端安装包与 `latest.yml`，约 3 GB，自动更新和下载页都指向这里）
**不参与站点构建，发布时必须原地保留**——不要把 `teams-files` 整个删掉重建。

国际版由 Caddy 的 `handle_path /intl/*` 直接指向 `global`，不再往 `cn/intl` 复制一份。

> 静态站没有运行时；这里的「实时」= 每次发布都从源仓重新抽取，而不是把旧快照继续拷来拷去。
> 团队仓更新后必须重新发版，线上与桌面端才会变。

## 模板包

安装链接走 market 自己的域名，路径沿用 `/files/packages/zh/<id>.md`：

```
https://market.mengbot.com.cn/files/packages/zh/<id>.md
```

这些文件由 `build.mjs` 直接产出到 `dist/<region>/files/packages/zh/`（源是 `apps/market/packages/*.md`），随静态站一起发布，不用再往 teams 容器里拷。
`dist/<region>/packages/*.md` 仍保留一份，供直连或旧链接兼容。
