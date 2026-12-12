#!/usr/bin/env bash
# 重建并重启 pay 容器。
#
# 环境变量一律从 /opt/mengbot/deploy/pay/pay.env 读（那里有 OIDC_ADMIN_SECRET、OIDC_COOKIE_KEYS、UMAMI_*、
# MEMORY_* 这些「不写进命令行」的东西）。只在这里补容器专属的四个覆盖项。
#
# 教训（2026-11-15）：上一版脚本手写 -e 列表，漏了 OIDC_ADMIN_SECRET，导致 oidc-client 的 client_secret
# 解不开、memory-eternal-cloud 这个 OIDC 客户端被跳过，最终 memory-eternal 云端登录 400。别再手写列表。
set -euo pipefail
ENV_FILE="${ENV_FILE:-/opt/mengbot/deploy/pay/pay.env}"
IMAGE="${IMAGE:-mengbot-pay:latest}"

[ -f "$ENV_FILE" ] || { echo "missing $ENV_FILE"; exit 1; }

docker tag mengbot-pay:cloud "$IMAGE"
docker rm -f mengbot-pay >/dev/null 2>&1 || true
docker run -d --name mengbot-pay --network mengbot-net --restart unless-stopped \
  -p 127.0.0.1:18788:8788 \
  --env-file "$ENV_FILE" \
  -e PAY_LEADS_FILE=/data/leads.json \
  -e PAY_SITE_FILE=/data/site.json \
  -e MB_SESSION_COOKIE_DOMAIN=.mengbot.com.cn \
  -e MARKET_DATA_DIR=/app/market-data \
  -v /opt/mengbot/pay/qr-alipay.jpg:/qr/alipay.jpg:ro \
  -v /opt/mengbot/pay/qr-wechat.jpg:/qr/wechat.jpg:ro \
  -v /opt/mengbot/pay/unlock-key.pem:/run/secrets/unlock-key.pem:ro \
  -v /opt/mengbot/pay-data:/data:rw \
  -v /opt/mengbot/market-data:/data/market:ro \
  "$IMAGE"

sleep 4
docker ps --filter name=mengbot-pay --format '{{.Status}} {{.Image}}'
echo "oidc env count: $(docker exec mengbot-pay printenv | grep -c OIDC || true)"
