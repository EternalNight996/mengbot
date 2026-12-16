#!/bin/sh
# Publish a built storefront on the Hong Kong edge host.
#
# 示例里的 <hk-edge-ip> 是占位符，实际地址见私有运维手册。
#
#   tar -czf /tmp/market.tgz -C apps/market/dist cn global
#   scp /tmp/market.tgz root@<hk-edge-ip>:/tmp/
#   ssh root@<hk-edge-ip> 'sh /opt/mengbot/deploy/edge/publish-market.sh'
#
# /files/* is served from teams-files, not from cn/global: the client pulls catalog.json, packages and team folders
# from there, so those are refreshed from the tarball. `releases/` (the desktop installers and latest.yml that the
# updater and the download page point at, ~3 GB) is NOT part of a site build and must survive a publish: wiping
# teams-files as a whole used to take every installer down with it.
set -u
TGZ=/tmp/market.tgz
ROOT=/opt/mengbot/market
FILES="$ROOT/teams-files"
[ -f "$TGZ" ] || { echo "missing $TGZ"; exit 1; }

ts=$(date +%Y%m%d-%H%M%S)
echo "== backup"
# Pages plus the client files we are about to replace; releases are left in place, so they need no backup here.
tar -czf "/opt/mengbot/market-pages-backup-$ts.tgz" -C "$ROOT" cn global || { echo "BACKUP_FAILED"; exit 1; }
tar -czf "/opt/mengbot/market-filesmeta-backup-$ts.tgz" -C "$FILES" catalog.json packages skills teams || { echo "BACKUP_FAILED"; exit 1; }

echo "== pages"
rm -rf "$ROOT/cn" "$ROOT/global"
tar -xzf "$TGZ" -C "$ROOT" || { echo "EXTRACT_FAILED"; exit 1; }
test -f "$ROOT/cn/index.html" || { echo "NO_CN_INDEX"; exit 1; }

echo "== /files (client-pullable; releases kept)"
rm -rf "$FILES/packages" "$FILES/skills" "$FILES/teams"
cp -a "$ROOT/cn/files/catalog.json" "$FILES/catalog.json"
cp -a "$ROOT/cn/files/packages" "$FILES/packages"
cp -a "$ROOT/cn/files/skills" "$FILES/skills"
cp -a "$ROOT/cn/files/teams" "$FILES/teams"
chmod -R a+rX "$ROOT/cn" "$ROOT/global" "$FILES"

echo "== check"
wc -c "$FILES/catalog.json"
ls "$FILES/releases" 2>/dev/null | head -3
curl -sS -o /dev/null -m 15 -w 'market / => %{http_code}\n' https://market.mengbot.com.cn/
curl -sS -o /dev/null -m 15 -w 'market /intl/ => %{http_code}\n' https://market.mengbot.com.cn/intl/
curl -sS -o /dev/null -m 15 -w 'catalog => %{http_code}\n' https://market.mengbot.com.cn/files/catalog.json
curl -sS -o /dev/null -m 20 -w 'release => %{http_code}\n' https://market.mengbot.com.cn/files/releases/latest/latest.yml
