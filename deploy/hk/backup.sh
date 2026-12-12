#!/usr/bin/env bash
# 备份 MengBot 云端的 /data 卷（引擎登录态 + .mengbot 状态 + 团队数据）。
#   bash /opt/mengbot/deploy/hk/backup.sh
# 由 cron 每日执行；设置 OSS_BUCKET 且装了 ossutil 时会再传一份异地。
#
# 用 pause 而不是 stop：cloud-edge 与 cloud 共享网络命名空间（network_mode: service:cloud），
# stop 会把命名空间拆掉、edge 的监听套接字失效，之后必须整栈重建才能恢复。
set -euo pipefail
COMPOSE_DIR=${COMPOSE_DIR:-/opt/mengbot/deploy/edge}
SERVICE=${SERVICE:-cloud}
BK_DIR=${BK_DIR:-/opt/mengbot/backups}
KEEP=${KEEP:-7}
mkdir -p "$BK_DIR"
STAMP=$(date +%Y%m%d-%H%M)
cd "$COMPOSE_DIR"

CID=$(docker compose ps -q "$SERVICE")
[ -n "$CID" ] || { echo "$SERVICE 容器不存在，先 docker compose up -d" >&2; exit 1; }
VOL=$(docker inspect "$CID" --format "{{range .Mounts}}{{if eq .Destination \"/data\"}}{{.Name}}{{end}}{{end}}")
[ -n "$VOL" ] || { echo "找不到 /data 对应的卷" >&2; exit 1; }

# 冻结写入再打包，避免 DuckDB/SQLite 拷到写了一半的状态；服务不中断（只是短暂不可写）
docker compose pause "$SERVICE" >/dev/null
trap "docker compose unpause $SERVICE >/dev/null 2>&1 || true" EXIT
docker run --rm -v "$VOL":/data -v "$BK_DIR":/backup alpine \
  sh -c "tar czf /backup/data-$STAMP.tgz -C /data ."
docker compose unpause "$SERVICE" >/dev/null
trap - EXIT

ls -1t "$BK_DIR"/data-*.tgz 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f
echo "本地备份: $BK_DIR/data-$STAMP.tgz ($(du -h "$BK_DIR/data-$STAMP.tgz" | cut -f1))"

if [ -n "${OSS_BUCKET:-}" ] && command -v ossutil >/dev/null 2>&1; then
  ossutil cp -f "$BK_DIR/data-$STAMP.tgz" "oss://$OSS_BUCKET/mengbot/" >/dev/null
  echo "已上传 oss://$OSS_BUCKET/mengbot/data-$STAMP.tgz"
fi
