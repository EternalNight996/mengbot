async function loadAdminMeta() {
  const response = await fetch('/api/admin/admins', { credentials: 'same-origin' });
  if (!response.ok) return null;
  const data = await response.json();
  adminResources = data.resources || [];
  adminResourceLabels = data.resourceLabels || {};
  adminRoles = data.roles || [];
  adminRoleLabels = data.labels || {};
  window.adminRoles = adminRoles;
  window.adminRoleLabels = adminRoleLabels;
  window.adminGrantableRoles = Array.isArray(data.roleOptions) ? data.roleOptions : [];
  return data;
}

async function loadUsers(query) {
  const box = document.getElementById('userList');
  if (!box) return;
  box.textContent = '加载中…';
  const response = await fetch('/api/admin/users?q=' + encodeURIComponent(query || ''), { credentials: 'same-origin' });
  if (!response.ok) { box.textContent = '读取失败'; return; }
  const data = await response.json();
  const meta = await loadAdminMeta().catch(function () { return null; });
  if (!data.users.length) { box.textContent = '没有用户'; return; }
  const admins = (meta && meta.admins) || [];
  const labels = (meta && meta.labels) || {};
  const grantable = (window.adminGrantableRoles || []).filter(function (role) { return role !== 'merchant'; });
  const rows = data.users.map(function (user) {
    const created = new Date(user.created_at).toLocaleDateString();
    const last = user.last_login_at ? new Date(user.last_login_at).toLocaleString() : '从未登录';
    const state = user.disabled ? 'disabled' : 'active';
    const admin = admins.filter(function (entry) { return String(entry.email).toLowerCase() === String(user.email).toLowerCase(); })[0];
    const current = admin && !admin.disabled ? admin.role : '';
    const options = [''].concat(grantable);
    if (current && options.indexOf(current) < 0) options.push(current);
    const role = meta
      ? '<select aria-label="角色" onchange="assignUserRole(this,\'' + escapeAttr(user.email) + '\',\'' + escapeAttr(admin ? admin.id : '') + '\')"' + (admin && (admin.isSelf || admin.canChangeRole === false) ? ' disabled title="' + (admin.isSelf ? '不能修改自己的角色' : '不能修改同级或更高级角色') + '"' : '') + '>' +
        options.map(function (value) {
          return '<option value="' + escapeAttr(value) + '"' + (value === current ? ' selected' : '') + '>' + (value ? escapeHtml(labels[value] || value) : '普通用户') + '</option>';
        }).join('') + '</select>'
      : '<span class="sub">无权限</span>';
    const status = '<select aria-label="用户状态" onchange="changeUserStatus(this,\'' + escapeAttr(user.id) + '\',\'' + state + '\')">' +
      '<option value="active"' + (state === 'active' ? ' selected' : '') + '>启动</option>' +
      '<option value="disabled"' + (state === 'disabled' ? ' selected' : '') + '>禁用</option>' +
      '<option value="deleted">注销</option>' +
      '</select>';
    return '<tr><td>' + escapeHtml(user.email) + '</td><td>' + escapeHtml(user.name || '') + '</td><td>' + role + '</td><td>' + escapeHtml(user.orders) + '</td><td>' + escapeHtml(user.devices || 0) + '</td><td>' + escapeHtml(created) + '</td><td>' + escapeHtml(last) + '</td><td>' + status + '</td></tr>';
  }).join('');
  box.innerHTML = '<table><thead><tr><th>邮箱</th><th>昵称</th><th>角色</th><th>订单</th><th>设备</th><th>注册</th><th>最近登录</th><th>状态</th></tr></thead><tbody>' + rows + '</tbody></table>';
  if (typeof loadRoleTemplates === 'function') void loadRoleTemplates();
}

async function assignUserRole(select, email, adminId) {
  const role = select.value;
  select.disabled = true;
  if (!adminId && !role) { select.disabled = false; return; }
  try {
    const response = adminId
      ? await fetch('/api/admin/admins', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ id: adminId, disabled: !role }, role ? { role: role } : {})) })
      : await fetch('/api/admin/admins', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: email, role: role || 'support' }) });
    if (!response.ok) {
      const data = await response.json().catch(function () { return {}; });
      alert(data.error || '保存角色失败');
      return;
    }
    loadUsers(document.getElementById('userSearch').value);
  } finally {
    select.disabled = false;
  }
}
async function changeUserStatus(select, id, previous) {
  const next = select.value;
  if (next === previous) return;
  if (next === 'deleted' && !confirm('注销这个用户？账号会从用户列表移除，订单和审计记录保留，所有会话立即失效。')) { select.value = previous; return; }
  select.disabled = true;
  try {
    let response;
    if (next === 'deleted') {
      response = await fetch('/api/admin/users', { method: 'DELETE', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: id }) });
    } else {
      response = await fetch('/api/admin/users', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: id, disabled: next === 'disabled' }) });
    }
    if (!response.ok) {
      const data = await response.json().catch(function () { return {}; });
      alert(data.error || '状态更新失败');
      select.value = previous;
      return;
    }
    loadUsers(document.getElementById('userSearch').value);
  } finally {
    select.disabled = false;
  }
}
window.changeUserStatus = changeUserStatus;
async function importUser() {
  const email = document.getElementById('importEmail').value.trim();
  const role = document.getElementById('importRole').value;
  const msg = document.getElementById('importMsg');
  const response = await fetch('/api/admin/users/import', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: email, role: role || undefined })
  });
  const data = await response.json().catch(function () { return {}; });
  if (!response.ok) { msg.textContent = data.error || '导入失败'; return; }
  msg.textContent = '已导入；对方用 Cloud / OIDC 登录';
  document.getElementById('importEmail').value = '';
  loadUsers(document.getElementById('userSearch').value);
}
async function toggleUser(id, disabled) {
  if (!confirm(disabled ? '禁用这个账号？网页登录和桌面端设备会立即失效。' : '启用这个账号？')) return;
  await fetch('/api/admin/users', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: id, disabled: disabled }) });
  loadUsers(document.getElementById('userSearch').value);
}
document.addEventListener('DOMContentLoaded', function () { loadUsers(''); });

async function loadAudit() {
  const box = document.getElementById('auditList');
  if (!box) return;
  const response = await fetch('/api/admin/audit?limit=20', { credentials: 'same-origin' });
  if (!response.ok) { box.textContent = '读取失败'; return; }
  const data = await response.json();
  if (!data.audit.length) { box.textContent = '还没有操作记录'; return; }
  const rows = data.audit.map(function (entry) {
    const time = new Date(entry.created_at).toLocaleString();
    return '<tr><td>' + escapeHtml(time) + '</td><td>' + escapeHtml(entry.actor || '') + '</td><td>' + escapeHtml(entry.action) + '</td><td>' + escapeHtml(entry.target_type) + ' ' + escapeHtml(entry.target_id || '') + '</td><td>' + escapeHtml(entry.ip || '') + '</td></tr>';
  }).join('');
  box.innerHTML = '<table><thead><tr><th>时间</th><th>管理员</th><th>操作</th><th>对象</th><th>IP</th></tr></thead><tbody>' + rows + '</tbody></table>';
}
document.addEventListener('DOMContentLoaded', function () { loadAudit(); });

// 板块勾选：数据来自 /api/admin/admins 的 resources + resourceLabels，前端不再硬编码一份列表。
var adminResources = [], adminResourceLabels = {};
var adminRoles = [], adminRoleLabels = {}, adminRoleTemplates = [];
window.adminRoles = adminRoles;
window.adminRoleLabels = adminRoleLabels;
window.adminRoleTemplates = adminRoleTemplates;

function renderScopeChecks(containerId, selected) {
  const box = document.getElementById(containerId);
  if (!box) return;
  const picked = selected || [];
  box.innerHTML = adminResources.map(function (value) {
    const label = adminResourceLabels[value] || value;
    return '<label class="check" style="margin:0 12px 6px 0;font-size:12.5px;display:inline-flex">' +
      '<input type="checkbox" data-scope="' + value + '"' + (picked.indexOf(value) >= 0 ? ' checked' : '') + '> ' + label + '</label>';
  }).join('');
}

function readScopeChecks(containerId) {
  const box = document.getElementById(containerId);
  if (!box) return [];
  return Array.prototype.slice.call(box.querySelectorAll('input[data-scope]:checked')).map(function (input) {
    return input.getAttribute('data-scope');
  });
}

function escapeAttr(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function scopeSummary(scopes) {
  if (!scopes || !scopes.length) return '按角色默认';
  return scopes.map(function (value) { return adminResourceLabels[value] || value; }).join(' / ');
}

async function loadAdmins() {
  const box = document.getElementById('adminList');
  if (!box) return;
  box.textContent = '加载中…';
  const response = await fetch('/api/admin/admins', { credentials: 'same-origin' });
  if (!response.ok) { box.textContent = response.status === 403 ? '当前角色不能管理管理员' : '读取失败'; return; }
  const data = await response.json();
  const labels = data.labels || {};
  const roles = data.roles || [];
  adminResources = data.resources || [];
  adminResourceLabels = data.resourceLabels || {};
  adminRoles = data.roles || [];
  adminRoleLabels = data.labels || {};
  window.adminGrantableRoles = Array.isArray(data.roleOptions) ? data.roleOptions : [];
  window.adminRoles = adminRoles;
  window.adminRoleLabels = adminRoleLabels;
  renderScopeChecks('adminNewScopes', []);
  await loadRoleTemplates();
  if (!data.admins.length) { box.textContent = '还没有管理员，先添加一个。'; return; }
  // 能改不能改由服务端判（canChangeRole / canDisable / isSelf），页面不再自己比等级。
  const grantable = Array.isArray(data.roleOptions) && data.roleOptions.length ? data.roleOptions : roles;
  const rows = data.admins.map(function (admin) {
    const created = new Date(admin.created_at).toLocaleDateString();
    const last = admin.last_login_at ? new Date(admin.last_login_at).toLocaleString() : '从未登录';
    // 007 与超管是最高两级：角色下拉固定显示当前角色，不可被改。
    const frozen = admin.role === 'system_007';
    const options = frozen ? [admin.role] : grantable.concat(grantable.indexOf(admin.role) < 0 ? [admin.role] : []);
    const role = '<select ' + (admin.canChangeRole ? 'onchange="updateAdmin(\'' + escapeAttr(admin.id) + '\',{role:this.value})"' : 'disabled title="不能改同级或更高级账号的角色"') + '>' + options.map(function (value) {
      return '<option value="' + escapeAttr(value) + '"' + (value === admin.role ? ' selected' : '') + '>' + escapeHtml(labels[value] || value) + '</option>';
    }).join('') + '</select>';
    const scopes = Array.isArray(admin.scopes) ? admin.scopes : [];
    const scopeCell = '<span title="' + escapeAttr(scopes.join(',')) + '">' + scopeSummary(scopes) + '</span> ' +
      '<button class="ghost" style="padding:2px 6px" onclick="editAdminScopes(\'' + escapeAttr(admin.id) + '\',\'' + escapeAttr(scopes.join(',')) + '\')">改板块</button>';
    const status = admin.isSelf ? '当前账号' : (admin.disabled ? '已禁用' : '正常');
    const disableButton = admin.isSelf || !admin.canDisable
      ? '<button disabled title="' + (admin.isSelf ? '不能禁用自己' : '不能动同级或更高级账号') + '">' + (admin.disabled ? '启用' : '禁用') + '</button>'
      : '<button onclick="updateAdmin(\'' + escapeAttr(admin.id) + '\',{disabled:' + (admin.disabled ? 'false' : 'true') + '})">' + (admin.disabled ? '启用' : '禁用') + '</button>';
    return '<tr><td>' + escapeHtml(admin.email) + '</td><td>' + role + '</td><td>' + escapeHtml(created) + '</td><td>' + escapeHtml(last) + '</td><td>' + escapeHtml(status) + '</td><td>' + scopeCell + '</td><td>' +
      disableButton + '</td></tr>';
  }).join('');
  box.innerHTML = '<table><thead><tr><th>邮箱</th><th>角色</th><th>创建</th><th>最近登录</th><th>状态</th><th>板块</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<p class="hint">改角色或禁用后，该管理员已登录的会话仍有效直到过期（12 小时）；需要立即失效时轮换 PAY_ADMIN_SECRET。</p>';
}
// 邀请管理员：只能从已有 Cloud 账号里选，所以直接在弹窗里列出用户，不再让人手打邮箱。
function openInviteAdmin() {
  const host = document.createElement('div');
  host.id = 'inviteAdminModal';
  host.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:9999';
  host.innerHTML =
    '<div style="background:#fffdf6;color:#241f18;padding:18px 20px;border-radius:12px;width:640px;max-width:94%;max-height:86vh;overflow:auto;box-shadow:0 18px 50px rgba(0,0,0,.35)">' +
      '<h3 style="margin:0 0 4px">任命管理员</h3>' +
      '<p style="margin:0 0 12px;font-size:12.5px;color:#6b6152">只能从已有 Cloud 账号中选择；对方之后用该账号登录管理台。</p>' +
      '<div style="display:flex;gap:8px;margin-bottom:10px">' +
        '<input id="inviteSearch" placeholder="搜索邮箱或昵称" style="flex:1" autocomplete="off">' +
        '<button id="inviteSearchBtn" class="ghost">搜索</button>' +
      '</div>' +
      '<div id="inviteUsers" style="border:1px solid #d8c9a3;border-radius:8px;max-height:240px;overflow:auto;padding:6px 8px">加载中…</div>' +
      '<div style="display:flex;gap:8px;margin-top:12px;align-items:center">' +
        '<span style="font-size:12.5px">角色</span><select id="inviteRole" style="width:auto"></select>' +
      '</div>' +
      '<div id="inviteScopes" style="margin-top:8px"></div>' +
      '<div style="margin-top:8px;display:flex;gap:8px;align-items:center">' +
        '<span style="font-size:12.5px">商户（角色选「商户」时必填）</span>' +
        '<select id="inviteMerchant" style="width:auto"></select>' +
      '</div>' +
      '<div style="margin-top:14px;display:flex;gap:8px;align-items:center">' +
        '<button id="inviteSubmit">任命</button><button class="ghost" id="inviteCancel">取消</button>' +
        '<span id="inviteMsg" style="font-size:12.5px"></span>' +
      '</div>' +
    '</div>';
  document.body.appendChild(host);

  const roleSelect = host.querySelector('#inviteRole');
  function fillRoles() {
    // 只能授予等级严格低于自己的内置角色（服务端 roleOptions 已经算好），007 永不出现在这里。
    const allowed = Array.isArray(window.adminGrantableRoles) && window.adminGrantableRoles.length ? window.adminGrantableRoles : (window.adminRoles || []);
    const builtins = allowed.map(function (value) {
      return '<option value="' + value + '">' + (adminRoleLabels[value] || value) + '</option>';
    }).join('');
    const templates = (window.adminRoleTemplates || []).map(function (tpl) {
      return '<option value="' + tpl.id + '">模板 · ' + escapeAttr(tpl.name) + '</option>';
    }).join('');
    roleSelect.innerHTML = builtins + templates;
  }
  fillRoles();
  renderScopeChecks('inviteScopes', []);
  // 商户下拉：merchant 角色必须绑定一个商户
  fetch('/api/admin/merchants', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : { merchants: [] }; }).then(function (data) {
    var sel = host.querySelector('#inviteMerchant');
    if (!sel) return;
    sel.innerHTML = '<option value="">（不绑定）</option>' + (data.merchants || []).map(function (m) {
      return '<option value="' + escapeAttr(m.id) + '">' + escapeAttr(m.name || m.id) + '</option>';
    }).join('');
  }).catch(function () {});

  async function search(q) {
    const box = host.querySelector('#inviteUsers');
    box.textContent = '加载中…';
    const r = await fetch('/api/admin/users?q=' + encodeURIComponent(q || ''), { credentials: 'same-origin' });
    if (!r.ok) { box.textContent = '读取用户失败'; return; }
    const data = await r.json();
    const list = data.users || [];
    if (!list.length) { box.textContent = '没有匹配的 Cloud 账号'; return; }
    box.innerHTML = list.slice(0, 200).map(function (u) {
      const label = u.email + (u.name ? ' · ' + u.name : '') + (u.disabled ? '（已禁用）' : '');
      return '<label style="display:block;padding:4px 2px;font-size:13px;' + (u.disabled ? 'opacity:.5' : '') + '">' +
        '<input type="radio" name="inviteUser" value="' + escapeAttr(u.email) + '"' + (u.disabled ? ' disabled' : '') + '> ' +
        escapeHtml(label) + '</label>';
    }).join('');
  }
  search('');
  host.querySelector('#inviteSearchBtn').onclick = function () { search(host.querySelector('#inviteSearch').value.trim()); };
  host.querySelector('#inviteSearch').addEventListener('keydown', function (e) { if (e.key === 'Enter') search(this.value.trim()); });
  host.querySelector('#inviteCancel').onclick = function () { host.remove(); };
  host.querySelector('#inviteSubmit').onclick = async function () {
    const picked = host.querySelector('input[name="inviteUser"]:checked');
    const msg = host.querySelector('#inviteMsg');
    if (!picked) { msg.textContent = '先选一个账号'; return; }
    const role = roleSelect.value;
    // 选了模板就用模板自己的 scopes，选内置角色才用勾选框
    const isTemplate = role.indexOf('tpl_') === 0;
    const scopes = isTemplate ? [] : readScopeChecks('inviteScopes');
    const r = await fetch('/api/admin/admins', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: picked.value, role: role, scopes: scopes, merchantId: (host.querySelector('#inviteMerchant') || {}).value || '' })
    });
    const data = await r.json().catch(function () { return {}; });
    if (!r.ok) { msg.textContent = data.error || '任命失败'; return; }
    host.remove();
    loadAdmins();
  };
}

async function createAdmin() { openInviteAdmin(); }
async function loadRoleTemplates() {
  const box = document.getElementById('roleTemplates');
  if (!box) return;
  const r = await fetch('/api/admin/role-templates', { credentials: 'same-origin' });
  if (!r.ok) { box.textContent = r.status === 403 ? '当前账号不能管理角色模板' : '读取模板失败'; return; }
  const data = await r.json();
  adminRoleTemplates = data.templates || [];
  window.adminRoleTemplates = adminRoleTemplates;
  if (!adminRoleTemplates.length) { box.textContent = '还没有模板。模板 = 一组「可查看 / 可操作」板块，可分配给管理员。'; return; }
  const rows = adminRoleTemplates.map(function (tpl) {
    const read = (tpl.scopes || []).map(function (v) { return adminResourceLabels[v] || v; }).join(' / ') || '—';
    const write = (tpl.write_scopes || []).map(function (v) { return adminResourceLabels[v] || v; }).join(' / ') || '（只读）';
    return '<div style="padding:6px 0;border-bottom:1px dashed #e2d6bd">' +
      '<b>' + escapeHtml(tpl.name) + '</b> <span style="opacity:.6;font-size:11.5px">' + escapeHtml(tpl.id) + '</span><br>' +
      '<span style="font-size:12px">查看：' + read + '</span><br>' +
      '<span style="font-size:12px">操作：' + write + '</span> ' +
      '<button class="ghost" style="padding:2px 6px" onclick="deleteRoleTemplate(\'' + escapeAttr(tpl.id) + '\')">删除</button>' +
      '</div>';
  }).join('');
  box.innerHTML = rows;
}

function openRoleTemplate() {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:9999';
  host.innerHTML = '<div style="background:#fffdf6;color:#241f18;padding:18px 20px;border-radius:12px;width:620px;max-width:94%;max-height:86vh;overflow:auto;box-shadow:0 18px 50px rgba(0,0,0,.35)">' +
    '<h3 style="margin:0 0 10px">新建角色模板</h3>' +
    '<input id="tplName" placeholder="模板名称，如：市场运营" style="width:100%;margin-bottom:12px" autocomplete="off">' +
    '<div style="font-size:13px;margin-bottom:4px">可查看的板块</div><div id="tplRead" style="margin-bottom:12px"></div>' +
    '<div style="font-size:13px;margin-bottom:4px">可操作的板块（只能是上面已勾选的）</div><div id="tplWrite" style="margin-bottom:14px"></div>' +
    '<div style="display:flex;gap:8px;align-items:center"><button id="tplSave">保存模板</button><button class="ghost" id="tplCancel">取消</button><span id="tplMsg" style="font-size:12.5px"></span></div>' +
    '</div>';
  document.body.appendChild(host);
  renderScopeChecks('tplRead', []);
  renderScopeChecks('tplWrite', []);
  host.querySelector('#tplCancel').onclick = function () { host.remove(); };
  host.querySelector('#tplSave').onclick = async function () {
    const name = host.querySelector('#tplName').value.trim();
    const scopes = readScopeChecks('tplRead');
    const writeScopes = readScopeChecks('tplWrite');
    const msg = host.querySelector('#tplMsg');
    if (!name) { msg.textContent = '填个名称'; return; }
    if (!scopes.length) { msg.textContent = '至少勾一个可查看板块'; return; }
    const r = await fetch('/api/admin/role-templates', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: name, scopes: scopes, writeScopes: writeScopes })
    });
    const data = await r.json().catch(function () { return {}; });
    if (!r.ok) { msg.textContent = data.error || '保存失败'; return; }
    host.remove();
    loadRoleTemplates();
  };
}

async function deleteRoleTemplate(id) {
  if (!confirm('删除这个模板？正在使用它的管理员会先被拦下。')) return;
  const r = await fetch('/api/admin/role-templates?id=' + encodeURIComponent(id), { method: 'DELETE', credentials: 'same-origin' });
  if (!r.ok) { const d = await r.json().catch(function () { return {}; }); alert(d.error || '删除失败'); return; }
  loadRoleTemplates();
}

// 改板块：弹出勾选面板，确认后 PATCH 到后端（只允许列出的板块名）。
function editAdminScopes(id, currentCsv) {
  const current = String(currentCsv || '').split(',').filter(Boolean);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:9999';
  host.innerHTML = '<div style="background:#fffdf6;color:#241f18;padding:18px 20px;border-radius:12px;max-width:520px;width:92%;box-shadow:0 18px 50px rgba(0,0,0,.35)">' +
    '<h3 style="margin:0 0 6px">板块范围</h3>' +
    '<p style="margin:0 0 12px;font-size:12.5px;color:#6b6152">不勾 = 按角色默认；超级管理员始终全量。</p>' +
    '<div id="scopePickerBody" style="display:flex;flex-wrap:wrap"></div>' +
    '<div style="margin-top:14px;display:flex;gap:8px"><button id="scopePickSave">保存</button><button class="ghost" id="scopePickCancel">取消</button></div>' +
    '</div>';
  document.body.appendChild(host);
  renderScopeChecks('scopePickerBody', current);
  host.querySelector('#scopePickCancel').onclick = function () { host.remove(); };
  host.querySelector('#scopePickSave').onclick = function () {
    const scopes = readScopeChecks('scopePickerBody');
    host.remove();
    updateAdmin(id, { scopes: scopes });
  };
}

async function resetAdminPassword(id) {
  const password = prompt('输入新密码（至少 8 位）');
  if (!password) return;
  if (password.length < 8) { alert('密码至少 8 位'); return; }
  const response = await fetch('/api/admin/admins', {
    method: 'PUT', credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: id, password: password })
  });
  const data = await response.json().catch(function () { return {}; });
  alert(response.ok ? '密码已重置；对方下次登录使用新密码' : (data.error || '重置失败'));
}

async function updateAdmin(id, patch) {
  const response = await fetch('/api/admin/admins', {
    method: 'PUT', credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(Object.assign({ id: id }, patch))
  });
  if (response.ok) { loadAdmins(); return; }
  const detail = await response.json().catch(function () { return {}; });
  alert(detail.error || '保存失败');
}
async function loadRoleMatrix() {
  const box = document.getElementById('roleMatrix');
  if (!box) return;
  const response = await fetch('/api/admin/roles', { credentials: 'same-origin' });
  if (!response.ok) { box.textContent = '仅超级管理员可查看角色矩阵'; return; }
  const data = await response.json();
  const resources = data.resources || [];
  const roles = data.roles || [];
  const labels = data.labels || {};
  const cell = function (role, resource) {
    const matches = (data.policies || []).filter(function (policy) {
      return policy.role === role && (policy.resource === '*' || policy.resource === resource);
    });
    if (!matches.length) return '—';
    if (matches.some(function (policy) { return policy.action === '*'; })) return '读 + 写';
    const actions = matches.map(function (policy) { return policy.action === 'read' ? '读' : '写'; });
    return actions.join(' + ');
  };
  const head = '<tr><th>角色</th>' + resources.map(function (resource) { return '<th>' + resource + '</th>'; }).join('') + '</tr>';
  const body = roles.map(function (role) {
    return '<tr><td>' + (labels[role] || role) + '</td>' + resources.map(function (resource) {
      return '<td>' + cell(role, resource) + '</td>';
    }).join('') + '</tr>';
  }).join('');
  box.innerHTML = '<table><thead>' + head + '</thead><tbody>' + body + '</tbody></table>';
}

// Inline onclick handlers in admin.html call these by name.
window.importUser = importUser;
window.toggleUser = toggleUser;
window.assignUserRole = assignUserRole;
window.createAdmin = createAdmin;
window.updateAdmin = updateAdmin;
window.resetAdminPassword = resetAdminPassword;
window.loadRoleMatrix = loadRoleMatrix;
window.openRoleTemplate = openRoleTemplate;
window.deleteRoleTemplate = deleteRoleTemplate;
window.editAdminScopes = editAdminScopes;
