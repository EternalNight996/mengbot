# Rust API 原型

用 Rust 验证现有 Node 服务端的关键能力，已编译运行。

## 已验证

| 功能 | 实现 | 结果 |
|---|---|---|
| HTTP 路由 | axum 0.8 | /health 200 |
| Ed25519 解锁码 | ed25519-dalek | 生成 MBU1 码，Node crypto 验签通过 |
| 二维码 PNG | qrcode + image | 200 image/png，PNG 头正确 |
| 飞书签名 | hmac + sha2 + base64 | 生成 timestamp/sign |
| PostgreSQL | tokio-postgres | 编译通过，配置 DATABASE_URL 即可查询 |
| 邮件 | lettre | 编译通过（需 SMTP 配置发送） |

## 运行

    cargo run --release

端口 18888：

    GET  /health
    GET  /api/unlock/pubkey
    POST /api/unlock/sign  {"sku":"extend-v1","id":"TEST123"}
    GET  /qr?text=...
    POST /api/notify/feishu
    GET  /api/db/ping

## 说明

- 签名私钥用的是固定测试种子，生产应加载与 Node 相同的 PKCS#8 PEM
- 这是能力验证，不是生产服务；没有鉴权、订单状态机、市场构建等
