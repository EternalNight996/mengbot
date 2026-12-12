# 部署控制面 Worker（accounts.mengbot.com.cn）
# 前置：环境变量 CLOUDFLARE_API_TOKEN、CLOUDFLARE_ACCOUNT_ID、BETTER_AUTH_SECRET
#       （CLOUDFLARE_API_TOKEN_FOR_WORKER 可选，默认复用同一把 token 给 Worker 建隧道）
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root
$cfg = 'cloudflare/control-plane/wrangler.jsonc'

if (-not $env:CLOUDFLARE_API_TOKEN) { throw '缺少 CLOUDFLARE_API_TOKEN' }
if (-not $env:CLOUDFLARE_ACCOUNT_ID) { throw '缺少 CLOUDFLARE_ACCOUNT_ID' }
if (-not $env:BETTER_AUTH_SECRET) { throw '缺少 BETTER_AUTH_SECRET（≥32 字节随机串）' }
$workerToken = if ($env:CLOUDFLARE_API_TOKEN_FOR_WORKER) { $env:CLOUDFLARE_API_TOKEN_FOR_WORKER } else { $env:CLOUDFLARE_API_TOKEN }

Write-Host '== 1/6 创建 D1（已存在则跳过）=='
pnpm exec wrangler d1 create mengbot-control-plane 2>&1 | Tee-Object -Variable createOut | Out-Null
$createOut | ForEach-Object { $_ }

Write-Host '== 2/6 读取 database_id =='
$list = pnpm exec wrangler d1 list --json 2>$null | Out-String
$db = ($list | ConvertFrom-Json) | Where-Object { $_.name -eq 'mengbot-control-plane' } | Select-Object -First 1
if (-not $db) { throw '找不到 mengbot-control-plane 数据库，请检查上面 create 的输出' }
Write-Host "database_id = $($db.uuid)"
$content = Get-Content -LiteralPath $cfg -Raw
$content = $content -replace '"database_id":\s*"[^"]*"', ('"database_id": "' + $db.uuid + '"')
Set-Content -LiteralPath $cfg -Value $content -NoNewline

Write-Host '== 3/6 应用迁移 =='
pnpm exec wrangler d1 migrations apply mengbot-control-plane --remote --config $cfg

Write-Host '== 4/6 写入 secrets =='
$env:BETTER_AUTH_SECRET | pnpm exec wrangler secret put BETTER_AUTH_SECRET --config $cfg
$workerToken | pnpm exec wrangler secret put CLOUDFLARE_API_TOKEN --config $cfg

Write-Host '== 5/6 部署 =='
pnpm exec wrangler deploy --config $cfg

Write-Host '== 6/6 验证 =='
try {
  $r = Invoke-WebRequest -Uri 'https://accounts.mengbot.com.cn/health' -UseBasicParsing -TimeoutSec 20
  Write-Host "health $($r.StatusCode): $($r.Content.Substring(0, [Math]::Min(160, $r.Content.Length)))"
} catch { Write-Warning "health 检查失败：$($_.Exception.Message)" }
