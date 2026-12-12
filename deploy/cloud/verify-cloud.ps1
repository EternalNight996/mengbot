# 云端验收：健康检查 + TLS
$targets = @(
  @{ name = '控制面'; url = 'https://accounts.mengbot.com.cn/health' },
  @{ name = 'Broker'; url = 'https://composio.mengbot.com.cn/health' },
  @{ name = 'Home'; url = 'https://cloud.mengbot.com.cn/api/health' }
)
$fail = 0
foreach ($t in $targets) {
  try {
    $r = Invoke-WebRequest -Uri $t.url -UseBasicParsing -TimeoutSec 20
    "{0,-8} {1}  {2}" -f $t.name, $r.StatusCode, ($r.Content -replace '\s+', ' ').Substring(0, [Math]::Min(100, ($r.Content -replace '\s+', ' ').Length))
  } catch {
    "{0,-8} FAIL  {1}" -f $t.name, $_.Exception.Message
    $fail++
  }
}
if ($fail) { exit 1 }
