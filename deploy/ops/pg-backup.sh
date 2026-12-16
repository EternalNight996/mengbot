#!/bin/bash
# 每日 PG 备份：pg_dump -Fc → 本地保留 14 天 → 同步到香港边缘（异地）。
# 任何一步失败都以非零退出并把原因写到 /var/log/mengbot/backup.log。
# 远端备份机地址不在仓库里：跑之前 export BACKUP_HOST=<hk-edge-ip>（实际地址见私有运维手册）。
set -uo pipefail
BACKUP_HOST="${BACKUP_HOST:?set BACKUP_HOST}"
OFFSITE=false
LOG=/var/log/mengbot/backup.log
mkdir -p /var/log/mengbot /opt/mengbot/backups/pg
say() { echo "[$(date '+%F %T')] $*" | tee -a "$LOG"; }

STAMP=$(date +%Y%m%d-%H%M)
OUT=/opt/mengbot/backups/pg/pg-$STAMP.dump
if ! docker exec mengbot-pg sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$OUT" 2>>"$LOG"; then
  say "备份失败：pg_dump 出错"; rm -f "$OUT"
  printf '{"lastRunAt":"%s","ok":false,"error":"pg_dump failed"}' "$(date -Iseconds)" > /opt/mengbot/pay-data/backup-status.json 2>/dev/null || true
  exit 1
fi
SIZE=$(stat -c %s "$OUT")
if [ "$SIZE" -lt 1000 ]; then
  say "备份失败：文件只有 ${SIZE} 字节"; rm -f "$OUT"; exit 1
fi
sha256sum "$OUT" > "$OUT.sha256"
say "本地备份完成 pg-$STAMP.dump ${SIZE} 字节"

# 异地：香港边缘（origin 的公钥已加到边缘 authorized_keys）
if scp -q -i /root/.ssh/id_ed25519_backup -o BatchMode=yes -o ConnectTimeout=15 "$OUT" "$OUT.sha256" root@"$BACKUP_HOST":/opt/mengbot/backups/pg/ 2>>"$LOG"; then
  say "异地同步完成"; OFFSITE=true
else
  say "异地同步失败（本地备份仍在）"; OFFSITE=false
fi

# 保留 14 天
find /opt/mengbot/backups/pg -name 'pg-*.dump*' -mtime +14 -delete 2>/dev/null || true
ssh -o BatchMode=yes -o ConnectTimeout=15 -i /root/.ssh/id_ed25519_backup root@"$BACKUP_HOST" 'find /opt/mengbot/backups/pg -name "pg-*.dump*" -mtime +14 -delete' >/dev/null 2>&1 || true
COUNT=$(ls -1 /opt/mengbot/backups/pg/pg-*.dump 2>/dev/null | wc -l)
say "本轮结束，本地 $COUNT 份备份"
# 给管理台「运维」页读的状态文件（pay 容器把 /opt/mengbot/pay-data 挂成 /data）
printf '{"lastRunAt":"%s","ok":true,"file":"%s","sizeBytes":%s,"offsite":%s,"count":%s}' \
  "$(date -Iseconds)" "$(basename "$OUT")" "$SIZE" "${OFFSITE:-false}" "$COUNT" > /opt/mengbot/pay-data/backup-status.json 2>/dev/null || true
