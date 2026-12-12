#!/usr/bin/env bash
# 边缘所有主机点名。改完 Caddyfile 必须跑这个：任何一行不是期望值就回滚。
#   bash deploy/edge/check-hosts.sh
set -uo pipefail
HOSTS="${HOSTS:-app prompt accounts mem market pay cloud admin analytics api}"
EXPECT_APP=200; EXPECT_PROMPT=200; EXPECT_ACCOUNTS=302; EXPECT_MEM=302; EXPECT_MARKET=200
EXPECT_PAY=302; EXPECT_CLOUD=200; EXPECT_ADMIN=200; EXPECT_ANALYTICS=404; EXPECT_API=404
fail=0
for h in $HOSTS; do
  code=$(curl -sS -o /dev/null -m 12 -w "%{http_code}" "https://$h.mengbot.com.cn/" 2>/dev/null || echo 000)
  printf "%-10s %s\n" "$h" "$code"
  case "$h" in
    app) [ "$code" = "$EXPECT_APP" ] || fail=1 ;;
    prompt) [ "$code" = "$EXPECT_PROMPT" ] || fail=1 ;;
    accounts) [ "$code" = "$EXPECT_ACCOUNTS" ] || fail=1 ;;
    mem) [ "$code" = "$EXPECT_MEM" ] || fail=1 ;;
    market) [ "$code" = "$EXPECT_MARKET" ] || fail=1 ;;
    pay) [ "$code" = "$EXPECT_PAY" ] || fail=1 ;;
    cloud) [ "$code" = "$EXPECT_CLOUD" ] || fail=1 ;;
    admin) [ "$code" = "$EXPECT_ADMIN" ] || fail=1 ;;
    analytics) [ "$code" = "$EXPECT_ANALYTICS" ] || fail=1 ;;
    api) [ "$code" = "$EXPECT_API" ] || fail=1 ;;
  esac
done
if [ "$fail" = "0" ]; then echo "ALL OK"; else echo "SOMETHING IS DOWN - roll back the last Caddyfile change"; exit 1; fi
