#!/bin/sh
# Daily PostgreSQL dump; market content and settings on Sundays. Keep 14 days.
# 源站地址不在仓库里：跑之前 export DEPLOY_HOST=<origin-ip>（实际地址见私有运维手册）。
set -eu
DEPLOY_HOST="${DEPLOY_HOST:?set DEPLOY_HOST}"
DEST=/opt/mengbot/backups
DATE=$(date +%F)
mkdir -p "$DEST/pg" "$DEST/market"

ssh -i /opt/mengbot/ssh/baidu.pem -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 root@"$DEPLOY_HOST" "docker exec mengbot-pg pg_dump -U mengbot -d mengbot" | gzip > "$DEST/pg/mengbot-$DATE.sql.gz"

if [ "$(date +%u)" = "7" ]; then
  tar -czf "$DEST/market/market-$DATE.tar.gz" -C /opt/mengbot \
    market/uploads market/teams-files market/cn market/global 2>/dev/null || true
fi

# Off-site copy: the Baidu host keeps a second copy of the database dumps.
if [ -f /opt/mengbot/ssh/baidu.pem ]; then
  /usr/bin/scp -q -i /opt/mengbot/ssh/baidu.pem -o StrictHostKeyChecking=accept-new "$DEST/pg/mengbot-$DATE.sql.gz" root@"$DEPLOY_HOST":/opt/mengbot/backups/pg/ || echo "off-site copy failed"
  /usr/bin/ssh -i /opt/mengbot/ssh/baidu.pem -o StrictHostKeyChecking=accept-new root@"$DEPLOY_HOST" "find /opt/mengbot/backups/pg -type f -mtime +14 -delete" || true
fi

find "$DEST" -type f -mtime +14 -delete
echo "$(date -Is) backup done: $(du -sh "$DEST" | cut -f1)"
