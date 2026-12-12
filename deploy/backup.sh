#!/bin/sh
# Daily PostgreSQL dump; market content and settings on Sundays. Keep 14 days.
set -eu
DEST=/opt/mengbot/backups
DATE=$(date +%F)
mkdir -p "$DEST/pg" "$DEST/market"

ssh -i /opt/mengbot/ssh/baidu.pem -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 root@180.76.144.48 "docker exec mengbot-pg pg_dump -U mengbot -d mengbot" | gzip > "$DEST/pg/mengbot-$DATE.sql.gz"

if [ "$(date +%u)" = "7" ]; then
  tar -czf "$DEST/market/market-$DATE.tar.gz" -C /opt/mengbot \
    market/uploads market/teams-files market/cn market/global 2>/dev/null || true
fi

# Off-site copy: the Baidu host keeps a second copy of the database dumps.
if [ -f /opt/mengbot/ssh/baidu.pem ]; then
  /usr/bin/scp -q -i /opt/mengbot/ssh/baidu.pem -o StrictHostKeyChecking=accept-new "$DEST/pg/mengbot-$DATE.sql.gz" root@180.76.144.48:/opt/mengbot/backups/pg/ || echo "off-site copy failed"
  /usr/bin/ssh -i /opt/mengbot/ssh/baidu.pem -o StrictHostKeyChecking=accept-new root@180.76.144.48 "find /opt/mengbot/backups/pg -type f -mtime +14 -delete" || true
fi

find "$DEST" -type f -mtime +14 -delete
echo "$(date -Is) backup done: $(du -sh "$DEST" | cut -f1)"
