#!/usr/bin/env bash
# 从备份恢复 /data（会清空当前数据，先停容器）。
#   bash /opt/mengbot/deploy/hk/restore.sh /opt/mengbot/backups/data-20261107-0320.tgz
set -euo pipefail
SRC="${1:?需要备份文件路径}"
[ -f "$SRC" ] || { echo "备份不存在: $SRC" >&2; exit 1; }
COMPOSE_DIR=/opt/mengbot/deploy
cd "$COMPOSE_DIR"
CID=$(docker compose ps -q mengbot)
VOL=$(docker inspect "$CID" --format "{{range .Mounts}}{{if eq .Destination \"/data\"}}{{.Name}}{{end}}{{end}}")
docker compose stop mengbot >/dev/null
docker run --rm -v "$VOL":/data -v "$(dirname "$SRC")":/backup alpine \
  sh -c "rm -rf /data/* /data/.[!.]* 2>/dev/null; tar xzf /backup/$(basename "$SRC") -C /data"
docker compose start mengbot >/dev/null
echo "已恢复，验证： curl -fsS https://$(grep ^DOMAIN .env | cut -d= -f2)/api/health"
