#!/bin/sh
# Release the pay service (pay.mengbot.com.cn) from this checkout.
#
#   deploy/release-pay.sh                 # build a dated image, swap the container, smoke, roll back if smoke fails
#   deploy/release-pay.sh --build-only    # build only, keep the running container alone
#   deploy/release-pay.sh --rollback TAG  # put a previous image back
#
# Why a script: the container is a plain docker run (no compose project on that host), so a swap must be
# explicit — stop, remove, run the new tag, wait for /api/public/site, and put the old tag back if it does not
# answer. Two tags are kept so a rollback never needs a rebuild.
#
# Host facts this assumes (PAYMENTS.md): container name mengbot-pay, 127.0.0.1:8788, env file /etc/mengbot/pay.env,
# data volume /data/pay. Override any of them with the PAY_* variables below.
set -eu

HERE=$(cd "$(dirname "$0")/.." && pwd)
NAME=${PAY_CONTAINER:-mengbot-pay}
IMAGE=${PAY_IMAGE:-mengbot-pay}
ENV_FILE=${PAY_ENV_FILE:-/etc/mengbot/pay.env}
DATA_DIR=${PAY_DATA_DIR:-/data/pay}
PORT=${PAY_PORT:-8788}
KEEP=${PAY_KEEP_TAGS:-3}
TAG=$(date +%Y%m%d-%H%M%S)
MODE=${1:-release}

say() { printf '%s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

current_tag() {
  docker inspect --format '{{.Config.Image}}' "$NAME" 2>/dev/null | sed 's/.*://' || true
}

rollback() {
  tag=$1
  [ -n "$tag" ] || die "no previous tag to roll back to"
  say "rolling back to $IMAGE:$tag"
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  run_container "$tag"
}

run_container() {
  tag=$1
  docker run -d --name "$NAME" --restart unless-stopped \
    -p "127.0.0.1:$PORT:8788" \
    --env-file "$ENV_FILE" \
    -v "$DATA_DIR:/data" \
    "$IMAGE:$tag" >/dev/null
}

wait_healthy() {
  i=0
  while [ $i -lt 60 ]; do
    if curl -fsS --max-time 3 "http://127.0.0.1:$PORT/api/public/site" >/dev/null 2>&1; then return 0; fi
    i=$((i + 1))
    sleep 1
  done
  return 1
}

case "$MODE" in
  --rollback)
    rollback "${2:-}"
    wait_healthy || die "rolled-back container is not answering either"
    say "rolled back and answering"
    exit 0
    ;;
  --build-only) BUILD_ONLY=1 ;;
  *) BUILD_ONLY=0 ;;
esac

PREVIOUS=$(current_tag)
say "previous tag: ${PREVIOUS:-none}"

say "building $IMAGE:$TAG from $HERE"
docker build -f "$HERE/server/pay/Dockerfile" -t "$IMAGE:$TAG" -t "$IMAGE:latest" "$HERE" || die "build failed"
[ "$BUILD_ONLY" -eq 1 ] && { say "built $IMAGE:$TAG (container untouched)"; exit 0; }

say "swapping $NAME"
docker rm -f "$NAME" >/dev/null 2>&1 || true
run_container "$TAG"

if ! wait_healthy; then
  say "the new container never answered /api/public/site"
  docker logs --tail 60 "$NAME" 2>&1 || true
  rollback "$PREVIOUS"
  wait_healthy || die "rollback also failed — the service is down, look at docker logs $NAME"
  say "rolled back to ${PREVIOUS:-previous image}"
  exit 1
fi
say "answering on http://127.0.0.1:$PORT"

NODE=${NODE:-node}
have_node() { command -v "$NODE" >/dev/null 2>&1 && return 0; [ -f "$NODE" ] && return 0; return 1; }
if [ -f "$HERE/scripts/pay-smoke.mjs" ] && have_node; then
  if ! "$NODE" "$HERE/scripts/pay-smoke.mjs" "http://127.0.0.1:$PORT"; then
    say "smoke failed on the new tag"
    rollback "$PREVIOUS"
    wait_healthy || die "rollback also failed"
    die "smoke failed — rolled back to ${PREVIOUS:-previous image}"
  fi
else
  say "node not found: smoke skipped (run: node scripts/pay-smoke.mjs http://127.0.0.1:$PORT)"
fi

# Keep the last few tags so a rollback never needs a rebuild.
docker images --format '{{.Tag}} {{.CreatedAt}}' "$IMAGE" \
  | grep -E '^[0-9]{8}-[0-9]{6} ' | sort -k2 -r | awk -v keep="$KEEP" 'NR > keep { print $1 }' \
  | while read -r old; do
      docker rmi "$IMAGE:$old" >/dev/null 2>&1 && say "removed old tag $old" || true
    done

say "released $IMAGE:$TAG"
