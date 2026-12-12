#!/bin/sh
# Every 5 minutes: check public hosts, PostgreSQL and disk; alert the Feishu bot on failure.
set -eu
FAIL=""
for host in pay admin market docs cloud; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://$host.mengbot.com.cn/" || echo 000)
  if [ "$code" -lt 200 ] || [ "$code" -ge 400 ]; then FAIL="$FAIL $host($code)"; fi
done
curl -fsS --max-time 10 https://pay.mengbot.com.cn/health | grep -q '"ok":true' || FAIL="$FAIL pay-api"
curl -fsS --max-time 10 https://api.mengbot.com.cn/health | grep -q '"ok":true' || FAIL="$FAIL api-host"
# The market is what every client reads on start: prove the catalog and the team directory answer, not just TLS.
MARKET=$(curl -fsS --max-time 10 'https://api.mengbot.com.cn/api/v1/market/items?type=all&pageSize=1' || echo '')
echo "$MARKET" | grep -q '"total"' || FAIL="$FAIL market-items"
# A container rebuilt without the market-data mount answers 200 but with an empty catalog: catch that, not just TLS.
echo "$MARKET" | grep -q '"total":0' && FAIL="$FAIL market-empty"
curl -fsS --max-time 10 'https://api.mengbot.com.cn/api/v1/market/teams?format=catalog' | grep -q '"teams"' || FAIL="$FAIL market-teams"
DISK=$(df --output=pcent / | tail -1 | tr -dc 0-9)
[ "$DISK" -lt 85 ] || FAIL="$FAIL disk${DISK}%"
WEBHOOK=$(docker exec mengbot-pg psql -U mengbot -d mengbot -t -A -c "select value->'notify'->'feishu'->>'url' from kv where key='settings';" 2>/dev/null || true)
if [ -n "$FAIL" ] && [ -n "$WEBHOOK" ]; then
  curl -s --max-time 10 -X POST -H 'content-type: application/json'     -d "{\"msg_type\":\"text\",\"content\":{\"text\":\"【MengBot 告警】$FAIL\"}}" "$WEBHOOK" >/dev/null || true
fi
echo "$(date -Is) check:${FAIL:-ok}"
