'use strict';
let settled=false;
function finish(ok){if(settled)return;settled=true;window.approvalPrompt.respond(ok);}
window.approvalPrompt.onInit((p)=>{
  const label=String(p.label||'高权限模式'); const lead=document.getElementById('lead');
  lead.textContent='允许机器人使用「'; const b=document.createElement('b'); b.textContent=label; lead.appendChild(b); lead.appendChild(document.createTextNode('」？'));
  document.getElementById('detail').textContent=String(p.detail||''); document.getElementById('bot').textContent=String(p.botId||'');
});
document.getElementById('cancel').addEventListener('click',()=>finish(false));document.getElementById('allow').addEventListener('click',()=>finish(true));window.addEventListener('keydown',(e)=>{if(e.key==='Escape')finish(false);if(e.key==='Enter')finish(true);});