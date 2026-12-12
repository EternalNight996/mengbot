#!/bin/bash
# MengBot —— 站点域名一键切换。
#
#   ./switch-domain.sh status            # 看当前用的域名
#   ./switch-domain.sh mengbot.com.cn    # 切到官方域名
#   ./switch-domain.sh mengbot.com.cn       # 切回备用域名
#
# 切的是同一棵树上的四个地方，任何一个漏了都会让某个入口指向死域名：
#   1. edge 的 .env（Caddy 的 host + pay 的公网地址）
#   2. edge 的 compose（cloud 服务派生出来的各站地址）
#   3. 商城的 .env（OIDC issuer + API 地址）
#   4. 商城的前端常量（账号页地址）
set -euo pipefail

DOMAIN="${1:-}"
EDGE=/opt/mengbot/deploy/edge
MALL=/opt/prompt-mall-new/server

if [ "$DOMAIN" = "status" ] || [ -z "$DOMAIN" ]; then
  echo "当前域名："
  grep -h "^MB_SITE_DOMAIN=" "$EDGE/.env" "$MALL/.env" 2>/dev/null | sort -u | sed "s/^/  /"
  HOST=$(grep -h "^MB_SITE_DOMAIN=" "$EDGE/.env" 2>/dev/null | cut -d= -f2)
  echo "线上应答（$HOST）："
  for sub in "" "cloud." "pay." "prompt." "market."; do
    code=$(curl -s -o /dev/null -w "%{http_code}" -m 8 "https://${sub}${HOST}" 2>/dev/null || echo 000)
    echo "  ${sub}${HOST} -> $code"
  done
  exit 0
fi

case "$DOMAIN" in
  mengbot.com.cn|mengbot.com.cn) ;;
  *) echo "只接受 mengbot.com.cn 或 mengbot.com.cn" >&2; exit 1 ;;
esac

STAMP=$(date +%Y%m%d-%H%M)
echo "切到 $DOMAIN（备份后缀 .bak-domain-$STAMP）"
for f in "$EDGE/.env" "$EDGE/compose.yaml" "$MALL/.env"; do
  [ -f "$f" ] && cp "$f" "$f.bak-domain-$STAMP"
done

# 1) 两个 .env 的域名：原有的 mengbot.<tld> 全部换成新域名
for f in "$EDGE/.env" "$MALL/.env"; do
  [ -f "$f" ] || continue
  sed -i -E "s/mengbot\.(vip|com\.cn)/$DOMAIN/g" "$f"
  grep -q "^MB_SITE_DOMAIN=" "$f" || echo "MB_SITE_DOMAIN=$DOMAIN" >> "$f"
  sed -i -E "s|^MB_SITE_DOMAIN=.*|MB_SITE_DOMAIN=$DOMAIN|" "$f"
done

# 2) compose 里的默认值
if [ -f "$EDGE/compose.yaml" ]; then
  sed -i -E "s/mengbot\.(vip|com\.cn)/$DOMAIN/g" "$EDGE/compose.yaml"
fi

# 3) 重建容器
cd "$EDGE" && docker compose up -d >/dev/null 2>&1 && echo "  cloud 容器已重建"
sleep 15
docker ps --format '{{.Names}} {{.Status}}' | grep -i cloud | sed 's/^/  /'

# 4) 重启商城
OLD=$(ss -tlnp 2>/dev/null | grep ':8790' | grep -oP 'pid=\K[0-9]+' | head -1)
if [ -n "$OLD" ]; then kill "$OLD"; sleep 2; fi
( cd "$MALL" && nohup node server.mjs --port 8790 >> /opt/prompt-mall-new/mall.log 2>&1 & )
sleep 4
ss -tlnp 2>/dev/null | grep ':8790' | sed 's/^/  商城 /'

echo "完成。客户端侧还有两步："
echo "  1. 设置 → 实验功能 → 站点域名 → 点对应的那个（已装客户端立即生效）"
echo "  2. 商城数据的 installUrl 仍是构建时的域名 —— 旧域名只要还在线，链接就还能用"
