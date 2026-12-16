#!/bin/sh
# Rebuild and restart the unified API on the Baidu host.
#
# 示例里的 <origin-ip> 是占位符，实际地址见私有运维手册。
#
#   tar -czf /tmp/pay-src.tgz -C <staging> server packages
#   scp /tmp/pay-src.tgz root@<origin-ip>:/tmp/
#   ssh root@<origin-ip> 'sh /opt/mengbot/deploy/pay/deploy.sh'
#
# The container is compose-managed (/opt/mengbot/deploy/pay/compose.yaml): settings in pay.env, the market data mount
# and the port live in the file, so a rebuild can no longer lose one. The old image stays tagged :previous and a failed
# health check rolls back to it.
set -u
SRC=/tmp/pay-src.tgz
BUILD=/opt/mengbot/pay-build
DIR=/opt/mengbot/deploy/pay
IMAGE=mengbot-pay:latest

[ -f "$SRC" ] || { echo "missing $SRC"; exit 1; }
[ -f "$DIR/compose.yaml" ] || { echo "missing $DIR/compose.yaml"; exit 1; }

echo "== source -> $BUILD"
rm -rf "$BUILD"
mkdir -p "$BUILD"
tar -xzf "$SRC" -C "$BUILD" || { echo "SRC_FAILED"; exit 1; }

echo "== keep the running image"
docker tag "$(docker inspect -f '{{.Image}}' mengbot-pay)" mengbot-pay:previous || { echo "TAG_FAILED"; exit 1; }

echo "== build"
cd "$BUILD" || exit 1
docker build -f server/pay/Dockerfile -t "$IMAGE" . > /tmp/pay-build.log 2>&1
RC=$?
tail -3 /tmp/pay-build.log
[ $RC -eq 0 ] || { echo "BUILD_FAILED"; exit 1; }

echo "== recreate"
cd "$DIR" || exit 1
# A container started by hand (no compose labels) blocks the name; drop it so compose owns the service again.
docker rm -f mengbot-pay > /dev/null 2>&1 || true
docker compose up -d --force-recreate 2>&1 | tail -3
sleep 4

echo "== health"
if ! curl -fsS -m 6 http://127.0.0.1:18788/health; then
  echo "UNHEALTHY -> rollback"
  docker tag mengbot-pay:previous "$IMAGE"
  docker compose up -d --force-recreate 2>&1 | tail -2
  sleep 3
  curl -fsS -m 6 http://127.0.0.1:18788/health || echo "ROLLBACK_UNHEALTHY"
  exit 1
fi
echo
echo "== market"
curl -sS -m 8 'http://127.0.0.1:18788/api/v1/market/items?type=all&pageSize=1' | head -c 200
echo
