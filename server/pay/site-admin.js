// 管理台「官网」页：客服联系信息 + 官网咨询线索。
// 线索是客服的日常：看得见新留言、改状态、写备注、认领到自己名下、导出给业务同事。
// 这里只做界面与请求，鉴权在服务端（角色 leads / site 的读写），任何一条请求被拒都直接显示服务端的中文原因。
(function () {
  var leadStatus = 'all';
  var leadInterest = 'all';
  var leadQuery = '';
  var leadPage = 1;
  var leadPageSize = 20;
  var siteCache = null;
  var adminEmail = '';

  var STATUS_LABELS = { new: '新线索', contacted: '已联系', qualified: '有意向', won: '已成交', closed: '已关闭' };
  var STATUS_TONE = { new: 's-new', contacted: 's-review', qualified: 's-review', won: 's-paid', closed: 's-expired' };
  var INTEREST_LABELS = { personal: '个人使用', team: '团队协作', enterprise: '企业版/私有化', api: 'API 与插件', partner: '渠道合作', other: '其他' };
  var CONTACT_LABELS = { account: '登录账号', phone: '电话', email: '邮箱', wechat: '微信', qq: 'QQ', other: '其他' };
  // 备注的类别：与 server/pay/leads.ts 的 LEAD_NOTE_KIND_LABELS 一一对应。
  var NOTE_KIND_LABELS = { note: '备注', call: '电话回访', chat: '微信/QQ 沟通', email: '邮件跟进', meeting: '面谈/会议', other: '其他' };

  function text(value) {
    return String(value === undefined || value === null ? '' : value);
  }

  function el(id) {
    return document.getElementById(id);
  }

  function setMsg(message, ok) {
    var box = el('siteMsg');
    if (!box) return;
    box.textContent = message || '';
    box.className = ok ? 'sub' : 'sub';
    box.style.color = ok ? '#0b7a4b' : '#b23b3b';
  }

  async function loadSiteSettings() {
    try {
      var response = await fetch('/api/admin/site', { credentials: 'same-origin' });
      var data = await response.json();
      if (!response.ok) { setMsg(data.error || '官网设置读取失败', false); return; }
      siteCache = data;
      var c = data.contacts || {};
      if (el('siteEmail')) el('siteEmail').value = text(c.email);
      if (el('sitePhone')) el('sitePhone').value = text(c.phone);
      if (el('siteWechat')) el('siteWechat').value = text(c.wechat);
      if (el('siteQq')) el('siteQq').value = text(c.qq);
      if (el('siteHours')) el('siteHours').value = text(c.hours);
      if (el('siteAddress')) el('siteAddress').value = text(c.address);
      if (el('siteNotice')) el('siteNotice').value = text(data.notice);
      setMsg('', true);
    } catch {
      setMsg('官网设置读取失败（网络）', false);
    }
  }

  async function saveSiteSettings() {
    var payload = {
      contacts: {
        email: el('siteEmail').value.trim(),
        phone: el('sitePhone').value.trim(),
        wechat: el('siteWechat').value.trim(),
        qq: el('siteQq').value.trim(),
        hours: el('siteHours').value.trim(),
        address: el('siteAddress').value.trim()
      },
      notice: el('siteNotice').value.trim()
    };
    var button = el('siteSave');
    if (button) button.disabled = true;
    try {
      var response = await fetch('/api/admin/site', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      });
      var data = await response.json().catch(function () { return {}; });
      if (!response.ok) { setMsg(data.error || '保存失败', false); return; }
      siteCache = data.site || siteCache;
      setMsg('已保存，官网刷新即是新内容', true);
    } catch {
      setMsg('保存失败（网络）', false);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function leadStatusChip(status) {
    var tone = STATUS_TONE[status] || 's-new';
    return '<span class="status ' + tone + '">' + escapeHtml(STATUS_LABELS[status] || status) + '</span>';
  }

  function shortTime(value) {
    if (!value) return '—';
    try {
      var date = new Date(value);
      var pad = function (n) { return String(n).padStart(2, '0'); };
      return pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
    } catch {
      return String(value);
    }
  }

  function renderLeads(data) {
    var counts = data.counts || {};
    var stats = el('leadStats');
    if (stats) {
      var order = [['new', '新线索'], ['contacted', '已联系'], ['qualified', '有意向'], ['won', '已成交'], ['closed', '已关闭'], ['all', '全部']];
      stats.innerHTML = order.map(function (pair) {
        return '<div class="stat" style="cursor:pointer" onclick="leadFilterStatus(\'' + pair[0] + '\')"><span>' + pair[1] + '</span><b>' + (counts[pair[0]] || 0) + '</b></div>';
      }).join('');
    }
    var box = el('leadList');
    if (!box) return;
    var items = data.items || [];
    if (!items.length) {
      box.innerHTML = '<p class="note">还没有线索。有人在官网「联系我们」留言后会立刻出现在这里。</p>';
      return;
    }
    box.innerHTML = '<div class="table-wrap"><table><thead><tr>'
      + '<th>时间</th><th>姓名</th><th>联系方式</th><th>意向</th><th>账号</th><th>来源</th><th>状态</th><th>跟进人</th><th>操作</th>'
      + '</tr></thead><tbody>'
      + items.map(function (lead) {
          var contact = escapeHtml(text(lead.contact));
          var type = CONTACT_LABELS[lead.contactType] || '其他';
          var account = lead.userEmail
            ? '<span class="pill sub" style="cursor:pointer" title="点开账号页查这个人的订单与订阅" onclick="leadOpenAccount(\'' + escapeHtml(lead.userEmail) + '\')">' + escapeHtml(lead.userEmail) + '</span>'
            : '<span class="sub">未登录</span>';
          var source = escapeHtml(text(lead.source) || text(lead.page) || '—');
          return '<tr>'
            + '<td class="mono">' + escapeHtml(shortTime(lead.createdAt)) + '</td>'
            + '<td><b>' + (escapeHtml(text(lead.name)) || '未留名') + '</b></td>'
            + '<td><span class="pill">' + type + '</span> ' + contact + (lead.contactType === 'account' ? ' <span class="sub">（登录即账号）</span>' : '') + '</td>'
            + '<td>' + escapeHtml(INTEREST_LABELS[lead.interest] || lead.interest) + '</td>'
            + '<td>' + account + '</td>'
            + '<td class="sub" style="max-width:150px;overflow:hidden;text-overflow:ellipsis">' + source + '</td>'
            + '<td>' + leadStatusChip(lead.status) + '</td>'
            + '<td>' + (escapeHtml(text(lead.owner)) || '<span class="sub">未分配</span>') + '</td>'
            + '<td><div class="ops">'
            + '<span class="op" onclick="leadDetail(\'' + lead.id + '\')">详情</span>'
            + '<span class="op" onclick="leadNote(\'' + lead.id + '\')">备注</span>'
            + '<span class="op" onclick="leadClaim(\'' + lead.id + '\')">认领</span>'
            + '<span class="op danger" onclick="leadDelete(\'' + lead.id + '\')">删除</span>'
            + '</div></td></tr>'
            + '<tr id="lead-detail-' + lead.id + '" style="display:none"><td colspan="9" style="background:#fffdf0">'
            + '<div class="note" style="margin:0 0 6px"><b>留言：</b>' + (escapeHtml(text(lead.message)) || '（没写）') + '</div>'
            + '<div class="note" style="margin:0 0 6px"><b>备注</b> <span class="pill">' + escapeHtml(NOTE_KIND_LABELS[lead.noteKind] || '备注') + '</span>'
            + '：' + (escapeHtml(text(lead.note)) || '（没写）') + '</div>'
            + '<div class="note" style="margin:0"><b>页面：</b>' + (escapeHtml(text(lead.page)) || '—')
            + ' · <b>公司/职位：</b>' + (escapeHtml(text(lead.company)) || '—') + ' / ' + (escapeHtml(text(lead.role)) || '—')
            + ' · <b>UTM：</b>' + (escapeHtml(JSON.stringify(lead.utm || {}))) + '</div>'
            + '<div class="row" style="margin-top:8px">'
            + ['new', 'contacted', 'qualified', 'won', 'closed'].map(function (status) {
                return '<button class="ghost" onclick="leadSetStatus(\'' + lead.id + '\',\'' + status + '\')">标记' + STATUS_LABELS[status] + '</button>';
              }).join('')
            + '</div></td></tr>';
        }).join('')
      + '</tbody></table></div>';
  }

  function renderPager(data) {
    var box = el('leadPager');
    if (!box) return;
    var pages = Math.max(1, Math.ceil((data.total || 0) / (data.pageSize || leadPageSize)));
    box.innerHTML = '<span class="sub">共 ' + (data.total || 0) + ' 条 · 第 ' + (data.page || 1) + ' / ' + pages + ' 页</span>'
      + '<button class="ghost" ' + (data.page <= 1 ? 'disabled' : '') + ' onclick="leadGoPage(-1)">上一页</button>'
      + '<button class="ghost" ' + (data.page >= pages ? 'disabled' : '') + ' onclick="leadGoPage(1)">下一页</button>';
  }

  async function loadLeads() {
    var box = el('leadList');
    if (box) box.innerHTML = '<p class="note">加载中…</p>';
    try {
      var params = new URLSearchParams();
      params.set('status', leadStatus);
      params.set('interest', leadInterest);
      params.set('q', leadQuery);
      params.set('page', String(leadPage));
      params.set('pageSize', String(leadPageSize));
      var response = await fetch('/api/admin/leads?' + params.toString(), { credentials: 'same-origin' });
      var data = await response.json();
      if (!response.ok) {
        if (box) box.innerHTML = '<p class="note" style="color:#b23b3b">' + escapeHtml(data.error || '线索读取失败') + '</p>';
        return;
      }
      renderLeads(data);
      renderPager(data);
    } catch {
      if (box) box.innerHTML = '<p class="note" style="color:#b23b3b">线索读取失败（网络）</p>';
    }
  }

  async function patchLead(id, patch) {
    try {
      var response = await fetch('/api/admin/leads/' + encodeURIComponent(id), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch)
      });
      var data = await response.json().catch(function () { return {}; });
      if (!response.ok) { alert(data.error || '操作失败'); return; }
      await loadLeads();
    } catch {
      alert('操作失败（网络）');
    }
  }

  window.leadFilterStatus = function (status) {
    leadStatus = status;
    leadPage = 1;
    document.querySelectorAll('#leadTabs button').forEach(function (button) {
      button.classList.toggle('on', button.getAttribute('data-status') === status);
    });
    loadLeads();
  };
  window.leadFilterInterest = function (value) {
    leadInterest = value;
    leadPage = 1;
    loadLeads();
  };
  window.leadSearch = function () {
    leadQuery = el('leadSearch').value.trim();
    leadPage = 1;
    loadLeads();
  };
  window.leadGoPage = function (delta) {
    leadPage = Math.max(1, leadPage + delta);
    loadLeads();
  };
  window.leadSetStatus = function (id, status) {
    patchLead(id, { status: status });
  };
  window.leadNote = function (id) {
    var kinds = ['note', 'call', 'chat', 'email', 'meeting', 'other'];
    var ask = '备注类别：\n' + kinds.map(function (kind, index) {
      return (index + 1) + '. ' + NOTE_KIND_LABELS[kind];
    }).join('\n') + '\n\n输入 1-' + kinds.length + '（直接回车＝备注）';
    var picked = prompt(ask, '1');
    if (picked === null) return;
    var kind = kinds[Math.max(0, Math.min(kinds.length - 1, (Number(picked) || 1) - 1))];
    var note = prompt('跟进备注（会存到这条线索上，导出时一起带走）', '');
    if (note === null) return;
    patchLead(id, { note: note, noteKind: kind });
  };
  window.leadClaim = function (id) {
    var owner = adminEmail || prompt('跟进人（默认填自己）', '');
    if (owner === null) return;
    patchLead(id, { owner: owner || adminEmail });
  };
  window.leadDelete = function (id) {
    if (!confirm('删除这条线索？删除后不能恢复。')) return;
    fetch('/api/admin/leads/' + encodeURIComponent(id), { method: 'DELETE', credentials: 'same-origin' })
      .then(function (response) { return response.json().then(function (data) { return { ok: response.ok, data: data }; }); })
      .then(function (result) {
        if (!result.ok) { alert(result.data.error || '删除失败'); return; }
        loadLeads();
      })
      .catch(function () { alert('删除失败（网络）'); });
  };
  // 线索上的账号是可点进去的：客服从「这个人留言了」一步到「他买过什么」。
  window.leadOpenAccount = function (email) {
    var input = document.getElementById('userSearch');
    if (input) input.value = email;
    if (typeof go === 'function') {
      go('users');
      return;
    }
    if (typeof loadUsers === 'function') loadUsers(email);
  };
  window.leadDetail = function (id) {
    var row = el('lead-detail-' + id);
    if (row) row.style.display = row.style.display === 'none' ? '' : 'none';
  };
  window.leadExport = function () {
    var params = new URLSearchParams();
    if (leadStatus && leadStatus !== 'all') params.set('status', leadStatus);
    location.href = '/api/admin/leads/export.csv' + (params.toString() ? '?' + params.toString() : '');
  };
  window.saveSiteSettings = saveSiteSettings;
  // 「刷新」按钮在 HTML 里 onclick="loadLeads()"，必须挂到 window 上（IIFE 内的函数名不进全局）。
  window.loadLeads = loadLeads;

  // 打开「官网」页：先认一次自己是谁（认领用），再并行取设置与线索。
  window.loadSite = async function () {
    if (!adminEmail) {
      try {
        var me = await (await fetch('/api/admin/session', { credentials: 'same-origin' })).json();
        adminEmail = text(me.email || '');
      } catch {
        adminEmail = '';
      }
    }
    await Promise.all([loadSiteSettings(), loadLeads()]);
  };
})();