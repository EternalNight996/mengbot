# 开箱商城 API · 生产镜像
# 构建（上下文是项目根 prompt-mall/）：
#   docker build -f server/deploy/Dockerfile -t mengbot/prompt-mall .
# 运行：
#   docker run -d --name prompt-mall -p 8790:8790 \
#     -e ADMIN_USER=admin -e ADMIN_PASSWORD='换成你的强密码' \
#     -v prompt-mall-data:/data mengbot/prompt-mall

FROM node:20-alpine

ENV NODE_ENV=production \
    PORT=8790 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    STATIC_ROOT=/app/web

RUN addgroup -S mall && adduser -S -G mall -h /app mall

WORKDIR /app

COPY server/ ./server/
COPY web/ ./web/

RUN mkdir -p /data && chown -R mall:mall /app /data

USER mall
EXPOSE 8790
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8790/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/server.mjs"]
