> 说明：本文中 `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# 百度云内测环境（IP 直连）

服务器：<origin-ip>（Ubuntu 24.04，3.3G 内存，40G 磁盘，Docker 29.1.3）
用途：备案期间的内测环境，不绑定域名，通过 IP + 高位端口访问。

## 已部署

| 组件 | 容器 | 端口 | 说明 |
|---|---|---|---|
| PostgreSQL | mengbot-pg | 仅容器网络 | 库 mengbot，数据卷 /opt/mengbot/pgdata |
| 支付 | mengbot-pay | 18088 -> 8788 | 已导入 37 笔订单与配置 |
| 管理 | mengbot-admin | 18089 -> 8788 | BFF，代理到 http://mengbot-pay:8788 |
| 代码 | /opt/mengbot/pay-build | - | server/pay 源码 + Dockerfile |
| 资源 | /opt/mengbot/pay | - | 收款码两张、解锁私钥 |

## 访问

    http://<origin-ip>:18088/health
    http://<origin-ip>:18088/      支付页
    http://<origin-ip>:18089/      管理后台

管理密码与线上一致：PAY_ADMIN_PASSWORD。

## 当前阻塞

百度云 BCC 安全组尚未放行 18088/18089，公网访问超时；
宿主机 ufw 未启用、端口已监听，只需在安全组入方向放行 TCP 18088/18089。

## 复现步骤

1. 打包本仓库 server/pay，上传并 docker build
2. 运行 postgres:16-alpine，建 orders / kv 表
3. 从生产 pg_dump 恢复
4. 运行 pay（DATABASE_URL 指向 mengbot-pg）与 admin（ROLE=admin, PAY_INTERNAL_URL）

## 后续

- 安全组放行后，把管理端指向百度云做联调
- 备案通过后切换域名与 HTTPS，百度云转正式入口

## 环境变量（地址不入库）

`renew-cert.sh` 签发证书时 CN 与 IP SAN 取环境变量，仓库里不再写死地址：

```sh
export DEPLOY_HOST=<origin-ip>   # 本机公网地址，实际地址见私有运维手册
sh /opt/mengbot/deploy/baidu/renew-cert.sh
```

没设时脚本以 `set DEPLOY_HOST` 报错退出（不会签出写错 IP 的证书）。
