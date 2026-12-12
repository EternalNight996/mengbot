#!/bin/bash
# 每周恢复演练：把最新备份导入临时库，比对关键表行数，然后删库。
set -uo pipefail
LOG=/var/log/mengbot/restore-verify.log
say() { echo "[$(date '+%F %T')] $*" | tee -a "$LOG"; }
mkdir -p /var/log/mengbot
LATEST=$(ls -1t /opt/mengbot/backups/pg/pg-*.dump 2>/dev/null | head -1)
[ -n "$LATEST" ] || { say "没有备份可验证"; exit 1; }
TMPDB=mengbot_restore_verify
docker cp "$LATEST" mengbot-pg:/tmp/verify.dump >/dev/null 2>&1 || { say "拷入容器失败"; exit 1; }

Q() { docker exec mengbot-pg sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -t -A -c \"$1\""; }
QPOST() { docker exec mengbot-pg sh -c "psql -U \"\$POSTGRES_USER\" -d postgres -t -A -c \"$1\""; }

QPOST "drop database if exists $TMPDB" >/dev/null 2>&1
QPOST "create database $TMPDB" >/dev/null 2>&1 || { say "建临时库失败"; exit 1; }
docker exec mengbot-pg sh -c "pg_restore -U \"\$POSTGRES_USER\" -d $TMPDB --no-owner /tmp/verify.dump" >/dev/null 2>&1 || say "pg_restore 有告警（继续比对）"

fail=0
for table in users orders credit_ledger cloud_desktops team_seats admin_users; do
  a=$(Q "select count(*) from $table" 2>/dev/null)
  b=$(docker exec mengbot-pg sh -c "psql -U \"\$POSTGRES_USER\" -d $TMPDB -t -A -c \"select count(*) from $table\"" 2>/dev/null)
  if [ "${a:-x}" != "${b:-y}" ]; then
    say "不一致：$table 现网=${a:-?} 恢复=${b:-?}"; fail=1
  else
    say "一致：$table=$a"
  fi
done
QPOST "drop database if exists $TMPDB" >/dev/null 2>&1
docker exec mengbot-pg rm -f /tmp/verify.dump >/dev/null 2>&1 || true

if [ "$fail" = "0" ]; then
  say "恢复演练通过（$LATEST）"
else
  say "恢复演练失败（$LATEST）"
  # 告警专用机器令牌（不是后台会话）：只够打 /api/admin/alert，可单独轮换。
  TOKEN=$(grep -E '^PAY_ALERT_TOKEN=' /opt/mengbot/deploy/pay/pay.env | cut -d= -f2- | tr -d '"')
  [ -n "${TOKEN:-}" ] && curl -s -m 10 -X POST -H "x-alert-token: $TOKEN" -H 'content-type: application/json' \
    -d '{"title":"备份恢复演练失败","text":"最新备份导入后与现网行数不一致，请检查 /var/log/mengbot/restore-verify.log"}' \
    http://127.0.0.1:18788/api/admin/alert >/dev/null || true
fi
exit $fail
