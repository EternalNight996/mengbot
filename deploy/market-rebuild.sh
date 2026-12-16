#!/bin/sh
# Publish the console's market state on the host that serves market.mengbot.com.cn.
#
# The console (pay/admin API) and the storefront live on different hosts: the API keeps the publish state
# (下架 / 推荐 / 文案) and serves it on /api/market-site/overrides; this host builds the static site from that state
# and reports the result to /api/market-site/site. A systemd timer runs it every 30 seconds and does nothing when
# the state has not changed (fingerprint in .published-overrides.md5).
#
# Installed as /opt/mengbot/deploy/market-rebuild.sh with /opt/mengbot/market-publish-token (0600) and
# /opt/mengbot/market-src (the apps/market sources: scripts, data, assets, packages).
#
# fetch the publish state from the API -> build the static site -> sync pages and client files -> report back.
# 源站地址不在仓库里：systemd 单元里设 Environment=DEPLOY_HOST=<origin-ip>（实际地址见私有运维手册），或直接给 MARKET_SITE_API。
set -u
# The timer and a manual run must not build into the same directories: the second one waits for the first.
exec 9>/var/lock/mengbot-market.lock
flock -n 9 || { echo "a publish is already running"; exit 0; }
API=${MARKET_SITE_API:-https://${DEPLOY_HOST:?set DEPLOY_HOST}:18088}
SRC=/opt/mengbot/market-src
TOKEN_FILE=/opt/mengbot/market-publish-token
STAMP_FILE=$SRC/.published-overrides.md5
TMP=/tmp/market-overrides.json
LOG=/tmp/market-build.log
SITE=/opt/mengbot/market

[ -f "$TOKEN_FILE" ] || { echo "missing $TOKEN_FILE"; exit 1; }
TOKEN=$(cat "$TOKEN_FILE")

if ! curl -k -sS --max-time 30 -H "x-market-site-token: $TOKEN" "$API/api/market-site/overrides" -o "$TMP"; then
  echo "fetch overrides failed"; exit 1
fi
grep -q '"items"' "$TMP" || { echo "overrides answer invalid"; exit 1; }

NEW=$(md5sum "$TMP" | cut -d' ' -f1)
if [ -f "$STAMP_FILE" ] && [ "$(cat "$STAMP_FILE")" = "$NEW" ]; then
  exit 0
fi

mkdir -p "$SRC/data"
cp "$TMP" "$SRC/data/market-overrides.json"
cd "$SRC" || exit 1

report() {
  curl -k -sS --max-time 20 -X POST -H "x-market-site-token: $TOKEN" -H 'content-type: application/json'     -d "$1" "$API/api/market-site/site" > /dev/null 2>&1 || true
}

if docker run --rm -v "$SRC":/w -w /w -e MARKET_OVERRIDES_FILE=/w/data/market-overrides.json     node:24-slim node scripts/build.mjs > "$LOG" 2>&1; then
  rsync -a --delete "$SRC/dist/cn/" "$SITE/cn/"
  rsync -a --delete "$SRC/dist/global/" "$SITE/global/"
  # The domain root still serves the CN build; keep it an alias instead of a stale copy.
  rsync -a "$SRC/dist/cn/" "$SITE/"
  for part in teams skills packages; do
    if [ -d "$SRC/dist/cn/files/$part" ]; then
      rsync -a --delete "$SRC/dist/cn/files/$part/" "$SITE/teams-files/$part/"
    fi
  done
  if [ -f "$SRC/dist/cn/files/catalog.json" ]; then
    cp -a "$SRC/dist/cn/files/catalog.json" "$SITE/teams-files/catalog.json"
  fi
  chmod -R a+rX "$SITE/cn" "$SITE/global" \
    "$SITE/teams-files/catalog.json" "$SITE/teams-files/teams" "$SITE/teams-files/skills" "$SITE/teams-files/packages"
  echo "$NEW" > "$STAMP_FILE"
  SUMMARY=$(tail -2 "$LOG" | tr '\n' ' ' | tr -d '"' | cut -c1-400)
  report "{\"ok\":true,\"output\":\"published $NEW: $SUMMARY\"}"
  echo "published $NEW"
else
  ERR=$(tail -20 "$LOG" | tr '\n' ' ' | tr -d '"' | cut -c1-800)
  report "{\"ok\":false,\"output\":\"build failed: $ERR\"}"
  echo "build failed"
  exit 1
fi