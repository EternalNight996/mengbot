<#
  一条命令把本地 MengBot 源码传到香港服务器，在服务器上构建并起 compose。

  用法：
    pwsh deploy/hk/upload-and-deploy.ps1 -Server 1.2.3.4 -Domain mengbot.app
  可选：
    -User root -Port 22 -Engines "@anthropic-ai/claude-code"

  前置：域名 A 记录已指向这台服务器（Caddy 首次签证书要用 80 端口做 http-01）。
  本机已具备 ssh / scp / git（Windows 自带 OpenSSH 即可）。
#>
param(
  [Parameter(Mandatory = $true)][string]$Server,
  [Parameter(Mandatory = $true)][string]$Domain,
  [string]$User = "root",
  [int]$Port = 22,
  [string]$Engines = "",
  [string]$RepoPath = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
)
$ErrorActionPreference = "Stop"

$tar = Join-Path $env:TEMP "mengbot-src.tar.gz"
Write-Host "== 1/4 打包源码（git archive HEAD，不含 node_modules/dist/release）==" -ForegroundColor Cyan
if (Test-Path $tar) { Remove-Item $tar -Force }
& git -C $RepoPath archive --format=tar.gz -o $tar HEAD
if ($LASTEXITCODE -ne 0) { throw "git archive 失败：确认 $RepoPath 是 git 仓库、工作区已提交" }
Write-Host ("{0:N1} MB" -f ((Get-Item $tar).Length / 1MB))

Write-Host "== 2/4 上传 ==" -ForegroundColor Cyan
& scp -P $Port $tar "$User@${Server}:/tmp/mengbot-src.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "scp 源码包失败" }
& scp -P $Port (Join-Path $PSScriptRoot "server-bootstrap.sh") "$User@${Server}:/tmp/server-bootstrap.sh"
if ($LASTEXITCODE -ne 0) { throw "scp 脚本失败" }

Write-Host "== 3/4 服务器初始化 + 构建（首次 10-25 分钟）==" -ForegroundColor Cyan
$remote = "bash /tmp/server-bootstrap.sh '$Domain' /tmp/mengbot-src.tar.gz '$Engines'"
& ssh -p $Port "$User@$Server" $remote
if ($LASTEXITCODE -ne 0) { throw "远程构建失败，看上面的输出" }

Write-Host "== 4/4 验收 ==" -ForegroundColor Cyan
try {
  $r = Invoke-WebRequest "https://$Domain/api/health" -TimeoutSec 25 -UseBasicParsing
  Write-Host "HTTPS OK: $($r.Content)" -ForegroundColor Green
} catch {
  Write-Host ("HTTPS 未通：" + $_.Exception.Message) -ForegroundColor Yellow
  Write-Host "在服务器上执行： cd /opt/mengbot/deploy && docker compose logs --tail=80 caddy"
}

Write-Host ""
Write-Host "下一步：配对码 ->  ssh $User@$Server "cd /opt/mengbot/deploy && docker compose exec mengbot node dist-server/pair-cli.js"" -ForegroundColor Cyan
