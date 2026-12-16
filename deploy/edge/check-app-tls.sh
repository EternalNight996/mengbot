#!/usr/bin/env bash
# 边缘机（香港 <hk-edge-ip>）上的一条命令：确认 app 站点块在不在、证书卡在哪、必要时清掉失败缓存重试。
#
#   scp deploy/edge/check-app-tls.sh root@<hk-edge-ip>:/tmp/ && ssh root@<hk-edge-ip> 'bash /tmp/check-app-tls.sh'
# 第 6 段探测源站，需要源站地址：export DEPLOY_HOST=<origin-ip>（实际地址见私有运维手册）。
set -uo pipefail
HOST="${HOST:-app.mengbot.com.cn}"
EDGE="${EDGE:-mengbot-edge-edge-1}"

echo "== 1) Caddyfile 里有没有这个站点"
if docker exec "$EDGE" grep -n "$HOST" /etc/caddy/Caddyfile; then
  echo "   -> 有站点块"
else
  echo "   -> 没有！仓库的 deploy/edge/Caddyfile 没传上来，或没 reload。先 scp + reload-edge.sh"
fi

echo "== 2) Caddy 的 ACME 相关日志（最近 200 行里挑）"
docker logs --tail 400 "$EDGE" 2>&1 | grep -iE "acme|tls|certificate|$HOST" | tail -25 || true

echo "== 3) 证书目录里有没有它"
docker exec "$EDGE" sh -c "ls -la /data/caddy/certificates/acme-v02.api.letsencrypt.org-directory/ 2>/dev/null | grep -i $HOST || echo none"

echo "== 4) 从边缘本机直连（绕过 DNS/CDN）"
docker exec "$EDGE" sh -c "curl -sS -o /dev/null -m 10 -w \"https local: %{http_code}\n\" --resolve $HOST:443:127.0.0.1 https://$HOST/ 2>&1 | tail -2" || true

echo "== 5) 如果是证书反复失败：清缓存 + 重启 Caddy（会重新申请）"
echo "   docker exec $EDGE rm -rf /data/caddy/certificates/acme-v02.api.letsencrypt.org-directory/$HOST"
echo "   docker restart $EDGE && sleep 20 && curl -sI https://$HOST/ | head -1"

echo "== 6) 边缘到源站通不通（SITE_BACKEND）"
docker exec "$EDGE" env | grep -i SITE_BACKEND || echo "   SITE_BACKEND 没设 → 走 Caddyfile 默认（origin-not-set.invalid），先在 deploy/edge/.env 里配好"
docker exec "$EDGE" sh -c "curl -sS -o /dev/null -m 8 -w \"backend: %{http_code}\n\" http://${DEPLOY_HOST:?set DEPLOY_HOST}:3000/ 2>&1 | tail -1" || true
