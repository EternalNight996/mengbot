async function loadApiTokens() {
  const box = document.getElementById('apiTokenList');
  if (!box) return;
  box.textContent = '加载中…';
  const response = await fetch('/api/admin/api-tokens', { credentials: 'same-origin' });
  if (!response.ok) { box.textContent = '读取失败'; return; }
  const data = await response.json();
  if (!data.tokens.length) { box.textContent = '还没有令牌'; return; }
  const rows = data.tokens.map(function (token) {
    const used = token.last_used_at ? new Date(token.last_used_at).toLocaleString() : '从未使用';
    const state = token.revoked ? '已吊销' : '有效';
    return '<tr><td>' + token.name + '</td><td>' + (token.scope === 'admin' ? '管理员' : '客户端') + '</td><td>' + (token.rate_limit || '默认') + '</td><td>' + state + '</td><td>' + used + '</td><td>' +
      (token.revoked ? '' : '<button onclick="revokeApiToken(\'' + token.id + '\')">吊销</button>') + '</td></tr>';
  }).join('');
  box.innerHTML = '<table><thead><tr><th>名称</th><th>权限</th><th>每分钟上限</th><th>状态</th><th>最近使用</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
}
async function createApiToken() {
  const name = document.getElementById('apiTokenName').value.trim();
  const scope = document.getElementById('apiTokenScope').value;
  const rateLimit = Number(document.getElementById('apiTokenRate').value || 0);
  const msg = document.getElementById('apiTokenMsg');
  if (!name) { msg.textContent = '请填写名称'; return; }
  const response = await fetch('/api/admin/api-tokens', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: name, scope: scope, rateLimit: rateLimit }),
  });
  const data = await response.json();
  if (!response.ok) { msg.textContent = data.error || '生成失败'; return; }
  msg.textContent = '令牌（只显示一次）：' + data.token;
  document.getElementById('apiTokenName').value = '';
  loadApiTokens();
}
async function revokeApiToken(id) {
  if (!confirm('确定吊销这个令牌？')) return;
  await fetch('/api/admin/api-tokens?id=' + encodeURIComponent(id), { method: 'DELETE', credentials: 'same-origin' });
  loadApiTokens();
}
// admin.html's buttons call these from inline onclick handlers, which only see window globals.
window.createApiToken = createApiToken;
window.revokeApiToken = revokeApiToken;
document.addEventListener('DOMContentLoaded', loadApiTokens);

async function loadApiLogs() {
  const box = document.getElementById('apiLogList');
  if (!box) return;
  const response = await fetch('/api/admin/api-logs?limit=30', { credentials: 'same-origin' });
  if (!response.ok) { box.textContent = '读取日志失败'; return; }
  const data = await response.json();
  if (!data.logs.length) { box.textContent = '还没有调用记录'; return; }
  const rows = data.logs.map(function (log) {
    const time = new Date(log.created_at).toLocaleString();
    return '<tr><td>' + time + '</td><td>' + log.scope + '</td><td>' + log.method + '</td><td>' + log.path + '</td><td>' + log.status + '</td><td>' + log.ms + 'ms</td></tr>';
  }).join('');
  box.innerHTML = '<table><thead><tr><th>时间</th><th>权限</th><th>方法</th><th>路径</th><th>状态</th><th>耗时</th></tr></thead><tbody>' + rows + '</tbody></table>';
}
document.addEventListener('DOMContentLoaded', loadApiLogs);
