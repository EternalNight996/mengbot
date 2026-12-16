> 说明：本文中 `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# 密码库：已从服务器撤掉，改为本地搭建（2026-11-15）

原先在百度云 <origin-ip> 上跑的 Vaultwarden（`vault.mengbot.com.cn`）已按用户要求撤除：

- 容器 `vaultwarden` 已删除（数据目录 `/opt/vaultwarden/data` 留在服务器上，未删，需要可回滚）；
- 源站 nginx 的 `/etc/nginx/conf.d/vaultwarden.conf` 已删并 reload（其余 vhost 不受影响）；
- 边缘 Caddyfile 的 `vault.mengbot.com.cn` 段已删、validate + reload（10 台主机回归检查 ALL OK）。

现在跑在**本机 Docker**：`vaultwarden-local`，`http://localhost:8222`，数据在
`F:\MyApp\eternal\vaultwarden\data`。完整说明见那里的 `README.md`。

如果以后要重新上服务器，按这个顺序：镜像从 `docker.1panel.live` 拉（Docker Hub 大陆不可达）→
容器只绑 `127.0.0.1:8222` → 源站 nginx 按 Host 分流 → 边缘加 host 段（照 `prompt.mengbot.com.cn` 的写法）→ 加 DNS A 记录。
