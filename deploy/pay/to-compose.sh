#!/bin/sh
# One-time (and repeatable) move of the hand-run pay container onto compose, where its settings and the market data
# mount live in a file instead of a /tmp script.
set -u
DIR=/opt/mengbot/deploy/pay
mkdir -p "$DIR"
echo "== settings from the running container"
docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' mengbot-pay > "$DIR/pay.env" || { echo "NO_CONTAINER"; exit 1; }
chmod 600 "$DIR/pay.env"
echo "keys: $(wc -l < "$DIR/pay.env")"
echo "== validate"
cd "$DIR" || exit 1
docker compose config > /tmp/pay-compose-config.log 2>&1
RC=$?
tail -2 /tmp/pay-compose-config.log
[ $RC -eq 0 ] || { echo "CONFIG_FAILED"; exit 1; }
echo "== recreate under compose"
docker rm -f mengbot-pay > /dev/null
docker compose up -d 2>&1 | tail -3
sleep 5
echo "== health"
if ! curl -fsS -m 6 http://127.0.0.1:18788/health; then
  echo "UNHEALTHY -> manual rollback"
  docker compose logs --tail 15 2>&1 | tail -15
  docker rm -f mengbot-pay > /dev/null
  docker run -d --name mengbot-pay --restart unless-stopped --network mengbot-net -p 127.0.0.1:18788:8788 \
    -v /opt/mengbot/pay/qr-wechat.jpg:/qr/wechat.jpg:ro -v /opt/mengbot/pay/qr-alipay.jpg:/qr/alipay.jpg:ro \
    -v /opt/mengbot/pay/unlock-key.pem:/run/secrets/unlock-key.pem:ro -v /opt/mengbot/pay-data:/data \
    -v /opt/mengbot/market-data:/data/market:ro --env-file "$DIR/pay.env" mengbot-pay:latest > /dev/null
  sleep 3
  curl -fsS -m 6 http://127.0.0.1:18788/health || echo "ROLLBACK_UNHEALTHY"
  exit 1
fi
echo
echo "== mounts"
docker inspect mengbot-pay --format '{{range .Mounts}}{{.Destination}}{{" "}}{{end}}'
echo
echo "== market"
curl -sS -m 8 'http://127.0.0.1:18788/api/v1/market/items?type=all&pageSize=1' | head -c 180
echo
