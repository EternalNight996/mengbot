# 部署 Composio Broker Worker（composio.mengbot.com.cn）
# 前置：CLOUDFLARE_API_TOKEN、CLOUDFLARE_ACCOUNT_ID、COMPOSIO_API_KEY
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root
$cfg = 'cloudflare/composio-broker/wrangler.jsonc'

if (-not $env:CLOUDFLARE_API_TOKEN) { throw '缺少 CLOUDFLARE_API_TOKEN' }
if (-not $env:COMPOSIO_API_KEY) { throw '缺少 COMPOSIO_API_KEY' }

Write-Host '== 1/5 创建 D1（已存在则跳过）=='
pnpm exec wrangler d1 create mengbot-composio 2>&1 | Select-Object -Last 5

Write-Host '== 2/5 读取 database_id =='
$list = pnpm exec wrangler d1 list --json 2>$null | Out-String
$db = ($list | ConvertFrom-Json) | Where-Object { $_.name -eq 'mengbot-composio' } | Select-Object -First 1
if (-not $db) { throw '找不到 mengbot-composio 数据库' }
Write-Host "database_id = $($db.uuid)"
$content = Get-Content -LiteralPath $cfg -Raw
$content = $content -replace '"database_id":\s*"[^"]*"', ('"database_id": "' + $db.uuid + '"')
Set-Content -LiteralPath $cfg -Value $content -NoNewline

Write-Host '== 3/5 应用迁移 =='
pnpm exec wrangler d1 migrations apply mengbot-composio --remote --config $cfg

Write-Host '== 4/5 写入 secret + 部署 =='
$env:COMPOSIO_API_KEY | pnpm exec wrangler secret put COMPOSIO_API_KEY --config $cfg
pnpm exec wrangler deploy --config $cfg

Write-Host '== 5/5 验证 =='
try {
  $r = Invoke-WebRequest -Uri 'https://composio.mengbot.com.cn/health' -UseBasicParsing -TimeoutSec 20
  Write-Host "health $($r.StatusCode): $($r.Content.Substring(0, [Math]::Min(160, $r.Content.Length)))"
} catch { Write-Warning "health 检查失败：$($_.Exception.Message)" }
