# Umami 自托管与 IP 记录 sidecar

- Umami 本体在 `/opt/mengbot/umami`（Baidu，127.0.0.1:3002）。
- `ip-sidecar.mjs` 接收 `/api/send`，把来源 IP 写入 Umami 库的 `session_ip` 表，再转发给 Umami。
- 部署：构建 `mengbot-umami-ip:latest`，加入 `mengbot-net` 与 `umami_default` 网络，监听 127.0.0.1:3003。
- nginx 仅把 `/api/send`、`/api/batch` 转到 3003，其余到 3002；两个 POST 端点的 **OPTIONS 预检必须转给 3002（Umami）**，
  sidecar 只认 POST，预检落到它身上会 404，浏览器随后丢弃整个上报（表现为市场页面浏览量一直是 0）。
  线上配置见 `deploy/umami/nginx-analytics.conf`。
- `nginx-analytics.conf` 里 `@hk_market` 的上游是占位符 `<hk-edge-ip>`：部署时替换成实际边缘机地址（见私有运维手册），或改成走域名。
- IP 仅用于安全审计/排障，保留 180 天，仅管理员可查。
