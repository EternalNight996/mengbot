# MengBot Pay API

独立 Node.js 服务：支付页、管理后台、订单 API、市场管理。共享契约在 `packages/contracts`。

## 本地运行

    npm install
    node --experimental-strip-types server.ts

默认端口 8788，数据库通过 DATABASE_URL 连接；无数据库时回退 JSON 文件。

## 构建（在仓库根目录）

    docker build -f server/pay/Dockerfile -t mengbot-pay:latest .

构建上下文需要仓库根目录，以便同时复制 `packages/contracts`。

## 测试

    npm run typecheck
