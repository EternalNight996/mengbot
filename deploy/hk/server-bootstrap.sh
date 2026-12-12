#!/usr/bin/env bash
# 在全新 Ubuntu 香港机器上把 MengBot 云端拉起来（幂等，可重复执行）。
#   bash server-bootstrap.sh <domain> <tarball> [engines]
set -euo pipefail
DOMAIN="${1:?需要域名}"; TARBALL="${2:?需要源码包路径}"; ENGINES="${3:-}"
APP_DIR=/opt/mengbot

log(){ printf "\n== %s ==\n" "$*"; }

log "0. 系统与解析检查"
. /etc/os-release; echo "${PRETTY_NAME:-linux} $(uname -m)"
command -v curl >/dev/null 2>&1 || { apt-get update && apt-get install -y curl ca-certificates git tar; }
if ! getent hosts "$DOMAIN" >/dev/null 2>&1; then
  echo "!! $DOMAIN 还没有解析记录。先在 DNS 加 A 记录指向本机公网 IP，再跑一次。" >&2
  exit 1
fi
echo "解析： $(getent hosts "$DOMAIN" | head -1)"

log "1. Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
docker compose version

log "2. 解包到 $APP_DIR"
mkdir -p "$APP_DIR"
rm -rf "$APP_DIR/.tmp-src" && mkdir -p "$APP_DIR/.tmp-src"
tar -xzf "$TARBALL" -C "$APP_DIR/.tmp-src" --strip-components=1
cp -a "$APP_DIR/.tmp-src/." "$APP_DIR/"
rm -rf "$APP_DIR/.tmp-src"

log "3. 写 deploy/.env"
cd "$APP_DIR/deploy"
cat > .env <<EOF
DOMAIN=$DOMAIN
ENGINES=$ENGINES
MB_SIGNIN_EMAILS=
MB_SIGNIN_MEMBER_EMAILS=
EOF
cat .env

log "4. 构建并启动（首次 10-25 分钟，Chrome 层最慢）"
docker compose up -d --build

log "5. 等健康检查"
for i in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1/api/health" >/dev/null 2>&1; then echo "容器内健康 OK"; break; fi
  sleep 5
done
if curl -fsS "https://$DOMAIN/api/health"; then
  echo
  echo "HTTPS OK"
else
  echo
  echo "!! HTTPS 还没通：docker compose logs --tail=80 caddy" >&2
fi

log "6. 备份脚本与每日 cron"
chmod +x hk/backup.sh hk/restore.sh 2>/dev/null || true
mkdir -p /opt/mengbot/backups
CRON_LINE="20 3 * * * /opt/mengbot/deploy/hk/backup.sh >> /var/log/mengbot-backup.log 2>&1"
( crontab -l 2>/dev/null | grep -vF "hk/backup.sh" ; echo "$CRON_LINE" ) | crontab -
crontab -l | grep -F "hk/backup.sh"

log "7. 完成"
echo "配对码： docker compose exec mengbot node dist-server/pair-cli.js"
echo "立刻备份一次： bash hk/backup.sh"
