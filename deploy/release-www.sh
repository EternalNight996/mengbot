#!/bin/sh
# Publish the official site (apps/www) from this checkout.
#
#   deploy/release-www.sh                       # build dist/ and sync it to $WWW_TARGET
#   deploy/release-www.sh --build-only          # build only
#   deploy/release-www.sh --rollback            # put the previous copy back
#
# A publish keeps exactly one previous copy: the site is static, so a rollback is a directory swap.
set -eu

HERE=$(cd "$(dirname "$0")/.." && pwd)
SRC=$HERE/apps/www
TARGET=${WWW_TARGET:-/srv/www/www.mengbot.com.cn}
BACKUP=${WWW_BACKUP:-$TARGET.prev}

say() { printf '%s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

NODE=${NODE:-node}
# NODE= can point at a build node when the shell's PATH has none (git-bash on Windows, for instance — give it a
# POSIX path such as /c/Program\ Files/nodejs/node.exe). Either form is accepted.
have_node() {
  command -v "$NODE" >/dev/null 2>&1 && return 0
  [ -f "$NODE" ] && return 0
  return 1
}
build() {
  cd "$SRC"
  have_node || die "node not found — set NODE=/path/to/node"
  "$NODE" scripts/build.mjs
}

case "${1:-release}" in
  --build-only) build; say "built $SRC/dist (not published)"; exit 0 ;;
  --rollback)
    [ -d "$BACKUP" ] || die "no previous copy at $BACKUP"
    [ -d "$TARGET" ] && rm -rf "$TARGET.broken"
    [ -d "$TARGET" ] && mv "$TARGET" "$TARGET.broken"
    mv "$BACKUP" "$TARGET"
    say "rolled back — the copy that was live is now $TARGET.broken"
    exit 0
    ;;
esac

build
[ -f "$SRC/dist/index.html" ] || die "dist/index.html is missing after the build"

mkdir -p "$TARGET"
# Keep one previous copy, then mirror: rsync --delete makes the target exactly this build.
[ -d "$TARGET" ] && rm -rf "$BACKUP" && cp -a "$TARGET" "$BACKUP"
rsync -a --delete "$SRC/dist/" "$TARGET/"
say "published to $TARGET (previous copy kept at $BACKUP)"
say "check: curl -fsS https://www.mengbot.com.cn/ | grep -c 'mb-help-button'   # 客服浮窗的样式应至少命中 1"
