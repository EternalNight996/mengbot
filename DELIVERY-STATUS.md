> 说明：本文中 `<hk-edge-ip>` / `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# MengBot 交付状态（2026-11-09）

## 线上服务

| 站点 | 域名 | 容器 | 说明 |
|---|---|---|---|
| 支付 | pay.mengbot.com.cn | 百度 mengbot-pay | 统一 API + 购买页，直连本地 PostgreSQL |
| 管理 | admin.mengbot.com.cn | 百度 mengbot-pay | 后台页面与接口，同一 API 进程 |
| 百度反向代理 | <origin-ip>:18088 | mengbot-api-proxy | nginx HTTPS 自签，转发到 127.0.0.1:18788 |
| 市场 | market.mengbot.com.cn | Caddy 静态 | cn / intl / uploads / files |
| 文档 | docs.mengbot.com.cn | mengbot-edge-docs-1 | 中英双语 |
| 云 | cloud.mengbot.com.cn | mengbot-edge-cloud-1 | 托管运行时 |
| 团队 | teams.mengbot.com.cn | 301 到 market | 已下线 |

## 数据

- PostgreSQL 16：容器 mengbot-pg，库 mengbot，数据卷 /opt/mengbot/pgdata
- 表：orders（订单）、kv（settings / market_overrides）
- 迁移脚本：server/pay/migrate.ts
- 写库唯一入口：百度 mengbot-pay；数据库只在本机
- 香港只保留 Caddy 入口，pay/admin 容器已停止（compose profile legacy）
- 订单接口在返回前 await flush，成功响应即已落库

## 备份

- systemd timer mengbot-backup.timer：每天 03:30 UTC，通过 SSH 从百度 pg_dump
- pg_dump → /opt/mengbot/backups/pg/mengbot-YYYY-MM-DD.sql.gz
- 每周日打包 market 静态/资源与配置
- 保留 14 天
- 运维机已拉取一份：backups/mengbot-2026-11-08.sql.gz（已验证可解压）

## 监控

- systemd timer mengbot-monitor.timer：每 5 分钟
- 检查 pay/admin/market/docs/cloud 的 HTTPS、PostgreSQL、磁盘使用率（阈值 85%）
- 异常时推送飞书机器人（读取数据库中的 webhook 配置）
- 日志：journalctl -u mengbot-monitor

## 常用运维命令

    docker ps
    docker logs -f mengbot-pay
    docker restart mengbot-pay
    docker exec mengbot-pg psql -U mengbot -d mengbot
    /opt/mengbot/scripts/backup.sh
    /opt/mengbot/scripts/monitor.sh
    cd /opt/mengbot/deploy/edge && docker compose ps

## 凭据位置（不写入仓库）

- 服务器 root：SSH 密钥 `~/.ssh/mengbot_hk`（密码登录已关闭）
- PostgreSQL 密码：运维机 tmp/pg-password.txt
- 管理后台密码：部署环境变量 PAY_ADMIN_PASSWORD
- 解锁私钥：服务器 /opt/mengbot/pay/unlock-key.pem（root 600）
- 飞书/邮箱等通知配置：数据库 kv.settings

## 已下线的组件

- teams 容器：内容并入 market，域名 301
- market 构建：在 pay 容器内执行，产物写 /opt/mengbot/market

## 待办 / 阻塞

- 百度云内测环境：需要服务器 IP、SSH 凭据、安全组端口
- 备案：通过后切子域、申请证书、开启自动支付回调
- 招行聚合支付：骨架已就绪，待商户号与银行文档
- pay 容器尚未纳入 compose（当前 docker run + restart 策略）

## 已知风险

- 单机单点：Caddy/服务器故障会影响全部站点
- 管理端与支付端共享数据库，但只有一个写入者，已避免双写
- 备份在本机 + 一份手工拉取；建议再加对象存储异地备份

## 2026-11-09 架构调整

- 统一 API 与 PostgreSQL 都放在百度云 <origin-ip>
- 百度加 nginx HTTPS 反向代理（18088），API 只监听 127.0.0.1:18788
- 香港 Caddy 回源 https://<origin-ip>:18088，TLS 终止在百度
- 证书自签，systemd timer 每月检查、剩余 30 天自动续期
- 香港 pay/admin 容器停止，compose 中标记 profiles: legacy

## SSH 访问

- 香港 <hk-edge-ip>：仅密钥登录，私钥 `~/.ssh/mengbot_hk`
- 百度 <origin-ip>：密钥 `~/.ssh/baidu.pem`
- 如密钥丢失，用云控制台 VNC 登录恢复
