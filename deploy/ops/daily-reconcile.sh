#!/bin/bash
# 每日对账：订单（钱）↔ 点数账本 ↔ 云电脑/席位（货）。异常时推一条告警到 /api/admin/alert（飞书+邮件）。
# 退出码：0 正常；1 有异常。
set -uo pipefail
DB=$(docker exec mengbot-pay printenv DATABASE_URL)
PAY_ENV=/opt/mengbot/deploy/pay/pay.env
PSQL() { docker exec mengbot-pg psql "$DB" -t -A -F'|' -c "$1"; }
DAY="now() - interval '1 day'"
fail=0
REPORT=""

note() { local line="[$(date '+%F %T')] $*"; REPORT="$REPORT$line
"; echo "$line"; }

paid_sub=$(PSQL "select coalesce(count(*),0), coalesce(sum(price_fen),0) from orders where status='paid' and kind='subscription' and paid_at::timestamptz > $DAY")
paid_pack=$(PSQL "select coalesce(count(*),0), coalesce(sum(price_fen),0) from orders where status='paid' and kind='credit' and paid_at::timestamptz > $DAY")
paid_addon=$(PSQL "select coalesce(count(*),0), coalesce(sum(price_fen),0) from orders where status='paid' and kind='addon' and paid_at::timestamptz > $DAY")
paid_seat=$(PSQL "select coalesce(count(*),0), coalesce(sum(price_fen),0) from orders where status='paid' and kind='seat' and paid_at::timestamptz > $DAY")
grant_sub=$(PSQL "select coalesce(count(*),0), coalesce(sum(delta),0) from credit_ledger where reason like 'plan:%' and created_at > $DAY")
grant_pack=$(PSQL "select coalesce(count(*),0), coalesce(sum(delta),0) from credit_ledger where reason='pack' and created_at > $DAY")
desk=$(PSQL "select status||'='||count(*) from cloud_desktops group by status order by status" | paste -sd, -)
seat_sum=$(PSQL "select coalesce(sum(seats),0) from team_seats where status='active' and (expires_at is null or expires_at > now())")
failed_desk=$(PSQL "select coalesce(count(*),0) from cloud_desktops where status='failed'")

note "订阅订单 $paid_sub / 点数包 $paid_pack / 云电脑加购 $paid_addon / 席位订单 $paid_seat"
note "订阅发点 $grant_sub / 点数包入账 $grant_pack"
note "云电脑状态 ${desk:-none} / 在用席位 $seat_sum"

sub_cnt=${paid_sub%%|*}; grant_cnt=${grant_sub%%|*}
pack_cnt=${paid_pack%%|*}; pack_grant=${grant_pack%%|*}
if [ "${sub_cnt:-0}" != "${grant_cnt:-0}" ]; then
  note "异常：订阅订单 ${sub_cnt} 笔，发点 ${grant_cnt} 次（plan 未配置或发点失败）"; fail=1
fi
if [ "${pack_cnt:-0}" != "${pack_grant:-0}" ]; then
  note "异常：点数包订单 ${pack_cnt} 笔，入账 ${pack_grant} 笔"; fail=1
fi
if [ "${failed_desk:-0}" != "0" ]; then
  note "异常：云电脑开通失败 ${failed_desk} 台"; fail=1
fi

if [ "$fail" = "0" ]; then
  note "对账通过"
else
  note "对账发现异常，请到 https://admin.mengbot.com.cn 核对"
  # 告警专用机器令牌（不是后台会话）：只够打 /api/admin/alert，可单独轮换。
  TOKEN=$(grep -E '^PAY_ALERT_TOKEN=' "$PAY_ENV" | cut -d= -f2- | tr -d '"')
  if [ -n "${TOKEN:-}" ]; then
    BODY=$(printf '%s' "$REPORT" | tail -n 14 | sed -e ':a' -e 'N' -e '$!ba' -e 's/"/\\"/g' -e 's/\r//g' | awk 'BEGIN{ORS="\\n"}{print}')
    printf '{"title":"每日对账异常","text":"%s"}' "$BODY" > /tmp/reconcile-alert.json
    curl -s -m 15 -X POST -H "x-alert-token: $TOKEN" -H 'content-type: application/json; charset=utf-8' \
      --data-binary @/tmp/reconcile-alert.json http://127.0.0.1:18788/api/admin/alert >/dev/null || true
    rm -f /tmp/reconcile-alert.json
  fi
fi
# 给管理台「运维」页读的状态文件
printf '{"lastRunAt":"%s","ok":%s,"failures":%s,"lines":%s}' \
  "$(date -Iseconds)" "$([ "$fail" = "0" ] && echo true || echo false)" "$fail" \
  "$(echo "$REPORT" | grep -c '异常' || true)" > /opt/mengbot/pay-data/reconcile-status.json 2>/dev/null || true
printf '%s' "$REPORT" | tail -n 6 | sed ':a;N;$!ba;s/\n/\\n/g;s/"/\\"/g' > /tmp/lines.txt 2>/dev/null || true
LINES=$(cat /tmp/lines.txt 2>/dev/null || echo "")
printf '{"lastRunAt":"%s","ok":%s,"failures":%s,"lines":"%s"}' \
  "$(date -Iseconds)" "$([ "$fail" = "0" ] && echo true || echo false)" "$fail" "$LINES" > /opt/mengbot/pay-data/reconcile-status.json 2>/dev/null || true
rm -f /tmp/lines.txt
exit $fail
