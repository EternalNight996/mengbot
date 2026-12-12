// Ads and right-rail editor. Built with DOM APIs so no inline quoting is needed.
var adsState = { slots: [], rail: { stats: true, hot: true, ads: true } };

function adInput(value, onChange) {
  var input = document.createElement('input');
  input.value = value || '';
  input.style.margin = '0';
  input.oninput = function(){ onChange(input.value); };
  return input;
}

async function loadAdsEditor(){
  var box = document.getElementById('adsEditor');
  if (!box) return;
  var ads = await (await fetch('/api/admin/market/ads')).json();
  var rail = await (await fetch('/api/admin/market/rail')).json();
  adsState.slots = (ads.slots || []).map(function(slot){
    return Object.assign({ enabled: true, image: '' }, slot);
  });
  adsState.rail = { stats: rail.stats !== false, hot: rail.hot !== false, ads: rail.ads !== false };
  box.innerHTML = '';

  var bar = document.createElement('div');
  bar.className = 'row';
  bar.style.marginBottom = '10px';
  function railToggle(label, key){
    var wrap = document.createElement('label');
    wrap.className = 'check';
    var box2 = document.createElement('input');
    box2.type = 'checkbox';
    box2.checked = adsState.rail[key];
    box2.onchange = function(){ adsState.rail[key] = box2.checked; };
    wrap.appendChild(box2);
    wrap.appendChild(document.createTextNode(' ' + label));
    bar.appendChild(wrap);
  }
  railToggle('站点数据', 'stats');
  railToggle('热门', 'hot');
  railToggle('广告位', 'ads');
  var saveRail = document.createElement('button');
  saveRail.className = 'ghost';
  saveRail.textContent = '保存右栏';
  saveRail.onclick = saveRailState;
  bar.appendChild(saveRail);
  var add = document.createElement('button');
  add.className = 'sun';
  add.textContent = '+ 新增广告';
  add.onclick = addAdV2;
  bar.appendChild(add);
  var save = document.createElement('button');
  save.textContent = '保存广告';
  save.onclick = saveAdsV2;
  bar.appendChild(save);
  box.appendChild(bar);

  var table = document.createElement('table');
  table.innerHTML = '<thead><tr><th>启用</th><th>编码</th><th>位置</th><th>尺寸</th><th>标题</th><th>正文</th><th>按钮</th><th>链接</th><th>插图</th><th>操作</th></tr></thead>';
  var body = document.createElement('tbody');
  adsState.slots.forEach(function(slot){
    var tr = document.createElement('tr');
    var enabled = document.createElement('input');
    enabled.type = 'checkbox';
    enabled.checked = slot.enabled !== false;
    enabled.onchange = function(){ slot.enabled = enabled.checked; };
    var tdEnabled = document.createElement('td'); tdEnabled.appendChild(enabled);

    var idInput = adInput(slot.id, function(){});
    idInput.readOnly = true;
    idInput.style.width = '110px';
    var tdId = document.createElement('td'); tdId.appendChild(idInput);

    var placement = document.createElement('select');
    placement.style.margin = '0';
    placement.innerHTML = '<option value="rail">右侧栏</option><option value="banner">横幅</option>';
    placement.value = slot.placement === 'banner' ? 'banner' : 'rail';
    placement.onchange = function(){ slot.placement = placement.value; };
    var tdPlacement = document.createElement('td'); tdPlacement.appendChild(placement);

    var tdSize = document.createElement('td'); tdSize.appendChild(adInput(slot.size, function(v){ slot.size = v; }));
    var tdTitle = document.createElement('td'); tdTitle.appendChild(adInput(slot.title, function(v){ slot.title = v; }));
    var tdBody = document.createElement('td'); tdBody.appendChild(adInput(slot.body, function(v){ slot.body = v; }));
    var tdCta = document.createElement('td'); tdCta.appendChild(adInput(slot.cta, function(v){ slot.cta = v; }));
    var tdHref = document.createElement('td'); tdHref.appendChild(adInput(slot.href, function(v){ slot.href = v; }));

    var tdImage = document.createElement('td');
    if (slot.image) {
      var img = document.createElement('img');
      img.src = slot.image;
      img.style.cssText = 'width:64px;height:42px;object-fit:cover;border:2px solid #111;border-radius:6px;display:block';
      tdImage.appendChild(img);
    } else {
      var none = document.createElement('span');
      none.className = 'note';
      none.textContent = '无图';
      tdImage.appendChild(none);
    }
    var file = document.createElement('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.style.cssText = 'width:120px;margin-top:4px';
    file.onchange = function(){ uploadAdImage(slot.id, file); };
    tdImage.appendChild(file);

    var tdActions = document.createElement('td');
    var del = document.createElement('button');
    del.className = 'ghost';
    del.textContent = '删除';
    del.onclick = function(){ deleteAdV2(slot.id); };
    tdActions.appendChild(del);

    [tdEnabled, tdId, tdPlacement, tdSize, tdTitle, tdBody, tdCta, tdHref, tdImage, tdActions].forEach(function(td){ tr.appendChild(td); });
    body.appendChild(tr);
  });
  table.appendChild(body);
  var wrap = document.createElement('div');
  wrap.className = 'table-wrap';
  wrap.appendChild(table);
  box.appendChild(wrap);
}

async function saveAdsV2(){
  var slots = adsState.slots.map(function(slot){
    return { id: slot.id, placement: slot.placement, size: slot.size || '', title: slot.title || '', body: slot.body || '', cta: slot.cta || '', href: slot.href || '', image: slot.image || '', enabled: slot.enabled !== false };
  });
  var r = await fetch('/api/admin/market/ads', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slots: slots }) });
  if (typeof showMsg === 'function') showMsg('msgAds', r.ok ? '已保存' : '保存失败', r.ok);
}

async function saveRailState(){
  var r = await fetch('/api/admin/market/rail', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(adsState.rail) });
  if (typeof showMsg === 'function') showMsg('msgAds', r.ok ? '右栏设置已保存' : '保存失败', r.ok);
}

async function addAdV2(){
  var r = await fetch('/api/admin/market/ad-add', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ placement: 'rail' }) });
  if (r.ok) loadAdsEditor(); else alert('新增失败');
}

async function deleteAdV2(id){
  if (!confirm('删除该广告及其图片？')) return;
  var r = await fetch('/api/admin/market/ad?id=' + encodeURIComponent(id), { method: 'DELETE' });
  if (r.ok) loadAdsEditor(); else alert('删除失败');
}

function uploadAdImage(id, input){
  var file = input.files && input.files[0];
  if (!file) return;
  var reader = new FileReader();
  reader.onload = async function(){
    var r = await fetch('/api/admin/market/ad-image', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: id, dataUrl: reader.result }) });
    if (r.ok) loadAdsEditor(); else alert('上传失败');
  };
  reader.readAsDataURL(file);
}
function _formatBytes(size){
  if (!size) return '—';
  if (size < 1024) return size + ' B';
  if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
  return (size / 1024 / 1024).toFixed(2) + ' MB';
}



