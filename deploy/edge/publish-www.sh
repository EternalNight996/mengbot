#!/usr/bin/env bash
# Publish the built official site (apps/www/dist) to the edge host's /opt/mengbot/www.
# 示例里的 <hk-edge-ip> 是占位符，实际地址见私有运维手册。
#
#   cd apps/www && node scripts/build.mjs
#   tar -czf /tmp/www.tgz -C apps/www/dist .
#   scp /tmp/www.tgz root@<hk-edge-ip>:/tmp/
#   ssh root@<hk-edge-ip> 'mkdir -p /tmp/www-dist && tar -xzf /tmp/www.tgz -C /tmp/www-dist \
#     && WWW_SRC=/tmp/www-dist bash /opt/mengbot/deploy/edge/publish-www.sh'
#
# No Caddy reload on purpose. The edge mounts this directory read-only (root * /srv/www <- /opt/mengbot/www) and
# file_server reads the files on every request, so the new build is live as soon as the copy finishes. Reloading
# Caddy here would only add a window where a half-written page can be fetched. Only a Caddyfile or compose.yaml
# change needs reload-edge.sh.
#
# The sync removes what the new build no longer contains: a page dropped from the site would otherwise keep
# answering on its old URL, and search engines would keep serving the stale copy.
set -euo pipefail

SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="${WWW_SRC:-$SELF_DIR/../../apps/www/dist}"
DEST="${WWW_DEST:-/opt/mengbot/www}"

case "$DEST" in
    "" | "/" | "/opt" | "/opt/mengbot")
        echo "refusing to sync into WWW_DEST=$DEST"
        exit 1
        ;;
esac

[ -d "$SRC" ] || {
    echo "missing source dir: $SRC"
    echo "build it first (cd apps/www && node scripts/build.mjs) or point WWW_SRC at the unpacked upload"
    exit 1
}
[ -f "$SRC/index.html" ] || {
    echo "NO_INDEX_HTML in $SRC"
    exit 1
}

echo "== sync $SRC -> $DEST"
mkdir -p "$DEST"
if command -v rsync > /dev/null 2>&1; then
    # --delete is the point of using rsync: renames and deletions in the build must land here too.
    rsync -a --delete "$SRC"/ "$DEST"/
else
    # No rsync on this host: empty the directory first, then copy. `cp -a` alone never deletes, so the previous
    # release would stay behind and keep answering on its old paths.
    find "$DEST" -mindepth 1 -delete
    cp -a "$SRC"/. "$DEST"/
fi
# Caddy (inside the image) reads these files as its own user; make sure nothing in the build is mode 600.
chmod -R a+rX "$DEST"

test -f "$DEST/index.html" || {
    echo "NO_INDEX_HTML in $DEST"
    exit 1
}

echo "== check"
files=$(find "$DEST" -type f | wc -l | tr -d ' ')
size=$(du -sh "$DEST" 2> /dev/null | cut -f1 || true)
echo "files: $files"
echo "size:  ${size:-?}"
# Largest file: %s is bytes, so the output sorts numerically. A find without -printf (busybox) falls back to du -ab,
# which counts directories too - still fine for spotting a runaway 40 MB bundle.
largest=$(find "$DEST" -type f -printf '%s %p\n' 2> /dev/null | sort -rn | head -n 1 || true)
if [ -z "${largest:-}" ]; then
    largest=$(du -ab "$DEST" 2> /dev/null | sort -rn | head -n 1 || true)
fi
if [ -n "${largest:-}" ]; then
    echo "largest: $largest"
fi
echo "done - the new build is served on the next request (no reload needed)"
