#!/usr/bin/env bash
# 给 gpt-load 加一个上游渠道（组）。用法：
#   ./add-channel.sh <名称> <渠道id> <base_url> <上游Key> <模型1,模型2,...> [别名1=模型,别名2=模型]
# 例（接官方 DeepSeek）：
#   ./add-channel.sh deepseek openai_compatible https://api.deepseek.com/v1 sk-xxxx \
#     "deepseek-chat,deepseek-reasoner" "mengbot-deepseek-flash=deepseek-chat"
#
# 需要环境变量 GPTLOAD_ADMIN（默认 http://127.0.0.1:3001）与 GPTLOAD_AUTH（/app/data/auth.key）。
set -euo pipefail

ADMIN="${GPTLOAD_ADMIN:-http://127.0.0.1:3001}"
AUTH="${GPTLOAD_AUTH:?需要 GPTLOAD_AUTH（gpt-load 管理密钥）}"
NAME="${1:?名称}"; CHANNEL="${2:-openai_compatible}"; BASE_URL="${3:?base_url}"; KEY="${4:?上游 Key}"; MODELS="${5:?模型列表}"; ALIASES="${6:-}"

python3 - "$NAME" "$CHANNEL" "$BASE_URL" "$KEY" "$MODELS" "$ALIASES" <<'PY' > /tmp/group.json
import json, sys
name, channel, base_url, key, models, aliases = sys.argv[1:7]
alias = {}
for pair in [p for p in aliases.split(",") if p.strip()]:
    a, m = pair.split("=", 1)
    alias[m.strip()] = a.strip()
items = [{"id": m.strip(), "alias": alias.get(m.strip(), ""), "alias_enabled": m.strip() in alias} for m in models.split(",") if m.strip()]
print(json.dumps({
    "name": name, "channel_id": channel, "connection_type": "api_key",
    "params": {"base_url": base_url}, "credentials": key,
    "models": items, "priority": 0, "confirm_same_target": True,
}))
PY

curl -sS -m 30 -X POST "$ADMIN/api/groups" \
  -H "Authorization: Bearer $AUTH" \
  -H "Idempotency-Key: $(python3 -c 'import uuid;print(uuid.uuid4())')" \
  -H 'content-type: application/json' --data-binary @/tmp/group.json
echo
