#!/bin/sh
# Validate and reload the edge: copy the repo's Caddyfile over the deployed one, prove it parses with the same
# certificates and environment, then restart only the edge container.
#
# 示例里的 <hk-edge-ip> 是占位符，实际地址见私有运维手册。
#
#   scp deploy/edge/Caddyfile root@<hk-edge-ip>:/tmp/Caddyfile.next
#   ssh root@<hk-edge-ip> 'sh /opt/mengbot/deploy/edge/reload-edge.sh'
set -u
DIR=/opt/mengbot/deploy/edge
NEXT=/tmp/Caddyfile.next
[ -f "$NEXT" ] || { echo "missing $NEXT"; exit 1; }

ts=$(date +%Y%m%d-%H%M%S)
cp "$DIR/Caddyfile" "$DIR/Caddyfile.bak-$ts" || exit 1
cp "$NEXT" "$DIR/Caddyfile"

echo "== validate (with the deployed certs and env)"
ENVFLAG=""
[ -f "$DIR/.env" ] && ENVFLAG="--env-file $DIR/.env"
docker run --rm $ENVFLAG \
  -v "$DIR/Caddyfile:/etc/caddy/Caddyfile:ro" \
  -v /opt/mengbot/certs:/etc/caddy/certs:ro \
  docker.m.daocloud.io/library/caddy:2 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile > /tmp/caddy-validate.log 2>&1
RC=$?
tail -3 /tmp/caddy-validate.log
if [ $RC -ne 0 ]; then
  echo "INVALID -> restore backup"
  cp "$DIR/Caddyfile.bak-$ts" "$DIR/Caddyfile"
  exit 1
fi

echo "== reload"
docker compose -f "$DIR/compose.yaml" --env-file "$DIR/.env" up -d --remove-orphans 2>&1 | tail -4
docker restart mengbot-edge-edge-1 > /dev/null
sleep 4
for u in \
  https://market.mengbot.com.cn/ \
  https://app.mengbot.com.cn/ \
  https://app.mengbot.com.cn/admin \
  https://app.mengbot.com.cn/api/public/site \
  https://mengbot.com.cn/ \
  https://api.mengbot.com.cn/health \
  https://pay.mengbot.com.cn/health \
  https://admin.mengbot.com.cn/ \
  https://cloud.mengbot.com.cn/; do
  code=$(curl -sS -o /dev/null -m 15 -w '%{http_code}' "$u")
  echo "$u => $code"
done
