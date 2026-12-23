(()=>{

'use strict';
const $=id=>document.getElementById(id);
const L=globalThis.Ledger, shared=document.documentElement.dataset.storage==='shared';
const endpoint=document.documentElement.dataset.api||'/api/ledger';
let pin='';
const localKey='utility.ledger.v2';
let actor,book,revision,calc,selected,editing,busy=false,dirty=false,timer;
const show=(id,message)=>{ $(id).textContent=message||''; $(id).hidden=!message; };
function toast(msg){
  show('toast',msg);
  clearTimeout(timer);
  timer=setTimeout(()=>show('toast'),3100);
}
const yuan=n=>'¥'+L.amount(n);
const dayName=d=>`${Number(d.slice(5,7))} 月 ${Number(d.slice(8))} 日`;
const mode=shared?'双人共享 · 云端同步':'本机版 · 数据仅保存在当前浏览器';
show('storage',mode+'。点击「备份」可下载当前账本。'+(shared?'知道首字母和共用口令的人都能查看和编辑，请妥善保管口令。':'本机版仅 HHW 可恢复备份。'));
if(shared){
  if(location.hash)history.replaceState(null,'',location.pathname);
  show('intro','输入姓名拼音首字母和共用口令。');
  $('pinField').hidden=false;
  $('pin').required=true;
}
show('gateMode',mode);
async function load(op,refresh=false){
  let result;
  if(shared){
    const opts={method:'POST',credentials:'same-origin',redirect:'error',
      headers:{'Content-Type':'text/plain;charset=UTF-8'},
      body:JSON.stringify({actor,pin,...(op?{revision,op}:{})})};
    let res;
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),15000);
    try{
      res=await fetch(endpoint,{...opts,signal:controller.signal});
      result=await res.json();
    }catch{
      if(document.documentElement.dataset.api){
        $('alternate').href=new URL(endpoint).origin+'/';
        $('alternate').hidden=false;
      }
      throw Error(op?'未能确认保存结果，请刷新核对后再试。':'无法连接云端账本，请检查网络后重试。');
    }finally{clearTimeout(timeout);}
    $('alternate').hidden=true;
    if(!res.ok)throw Error(result.error||'读取失败，请重试。');
  }else{
    result=JSON.parse(localStorage.getItem(localKey)||'null')||{book:L.blank(),revision:0,log:[]};
    if(op){
      if(result.revision!==revision)throw Error('其他窗口已更新，请刷新后再记。');
      result.book=L.apply(result.book,op,actor);
      result.revision++;
      result.log.push({by:actor,at:new Date().toISOString(),type:op.type,target:op.date||op.id});
      localStorage.setItem(localKey,JSON.stringify(result));
    }
  }
  show('security',result.warning);
  if(refresh && (result.revision<=revision||dirty||$('chargeDialog').open||busy))return false;
  book=L.validate(result.book);
  revision=result.revision;
  calc=L.calculate(book);
  return refresh?true:result.rolledBack;
}
$('enter').onsubmit=async event=>{
  event.preventDefault();
  if(busy)return;
  actor=L.actor($('initials').value);
  if(!actor)return show('gateError','首字母不正确，请重试。');
  pin=$('pin').value.trim();
  show('gateError');
  $('enter').querySelector('button').textContent='正在打开…';
  busy=true;
  $('enter').inert=true;
  try{
    await load();
    selected=L.today();
    $('exit').textContent=actor.toUpperCase()+' · 退出';
    $('restore').hidden=shared||actor!=='hhw';
    render();
    $('gate').hidden=true;
    $('dashboard').hidden=false;
    $('initials').value='';
  }catch(e){pin='';show('gateError',e.message);}
  finally{busy=false;$('enter').inert=false;$('pin').value='';$('enter').querySelector('button').textContent='进入账本';}
};
function discard(){return !dirty||confirm('当天记录尚未保存，放弃修改吗？');}
$('exit').onclick=()=>{if(discard()){dirty=false;location.reload();}};
window.addEventListener('beforeunload',e=>{
  if(dirty){e.preventDefault();e.returnValue=true;}
});
async function save(op,success){
  if(busy)return;
  busy=true;
  $('dashboard').inert=$('chargeDialog').inert=true;
  const dialog=$('chargeDialog').open;
  const error=dialog?'chargeError':'notice';
  show(error);
  try{
    const rolledBack=await load(op);
    if(dialog)$('chargeDialog').close();
    if(op.type==='restore')selected=L.today();
    render(op.type==='restore'?'current':$('period').value);
    if(rolledBack){$('security').scrollIntoView({block:'center'});toast('已自动回滚，请核对记录');}
    else toast(success);
  }catch(e){
    show(error,e.message);
    if(!dialog)$('notice').scrollIntoView({block:'center'});
  }finally{
    $('dashboard').inert=$('chargeDialog').inert=busy=false;
  }
}
function summary(){
  const v=$('period').value;
  const all=v==='all';
  const p=all?calc.periods.reduce((sum,r)=>{
    for(const key of L.keys)sum.fees[key]+=r.fees[key];
    for(const k of ['count','total','missing'])sum[k]+=r[k];
    return sum;
  },{fees:{both:0,hhw:0,zx:0,empty:0},count:0,total:0,missing:0}):
    calc.periods.find(r=>r.to===v)||calc.periods.at(-1);
  $('periodTitle').textContent=all?'累计电费':p.to?'归档电费':'本期电费';
  $('total').textContent=yuan(p.total);
  $('periodInfo').textContent=`已结算 ${p.count} 天`+(p.missing?` · ${p.missing} 天待核对`:'');
  let offset=0;
  const bars=L.keys.map(k=>{
    const rect=`<rect class="${k}" x="${offset}" y="0" width="${p.fees[k]}" height="1"/>`;
    offset+=p.fees[k];
    return rect;
  });
  $('segments').innerHTML=p.total?`<svg viewBox="0 0 ${p.total} 1" preserveAspectRatio="none">${bars.join('')}</svg>`:'';
  $('breakdown').innerHTML=L.keys.map(k=>`<div class="${k}"><span>${L.labels[k]}</span><strong>${yuan(p.fees[k])}</strong></div>`).join('');
  const notes=[];
  if(!p.to&&calc.pending.length)notes.push('等待归档，请补录 '+calc.pending.join('、')+' 07:30 余额。');
  if(p.missing)notes.push('缺少余额或余额异常的日期暂未计入。');
  show('caution',notes.join(' '));
}
function calendar(){
  const today=L.today(),month=selected.slice(0,7),first=month+'-01';
  $('month').value=month;
  $('month').max=today.slice(0,7);
  $('prev').disabled=month==='2000-01';
  $('next').disabled=month===today.slice(0,7);
  const offset=(new Date(first).getUTCDay()+6)%7;
  let html='<span></span>'.repeat(offset);
  for(let d=first;d.startsWith(month);d=L.shift(d,1)){
    const {balance,cost,group,topup,status}=calc.day(d);
    const blocked=d>today;
    const value=blocked?'':cost!=null?L.amount(cost):status==='increase'?'核对':balance!=null?'待结算':topup?'待补录':'';
    const desc=blocked?d:`${d} ${L.labels[group]} ${topup?'有充值 ':''}${value}${cost!=null?' 元':''}`;
    html+=`<button class="day ${group}" data-date="${d}" aria-label="${desc}" title="${desc}" aria-pressed="${d===selected}" ${d===today?'aria-current="date"':''} ${blocked?'disabled':''}><span class="row">${Number(d.slice(-2))}<em>${topup?'＋':''}</em>${blocked?'':'<i></i>'}</span><small>${value}</small></button>`;
  }
  $('days').innerHTML=html;
}
function editDay(){
  dirty=false;
  const row=L.reading(book,selected);
  const {balance,previous}=row;
  const {cost,topup,status}=calc.day(previous);
  $('selected').textContent=dayName(selected)+(selected===L.today()?' · 今天':'');
  $('balance').value=balance==null?'':L.amount(balance);
  $('presence').textContent=dayName(previous)+' · 前一天谁在家？';
  $('who').innerHTML=L.people.map(p=>`<div class="row"><strong>${p.toUpperCase()}${actor===p?'<small>我</small>':''}</strong><div class="choice" role="group" aria-label="${p.toUpperCase()}">${[true,false].map(h=>`<button type="button" data-person="${p}" data-home="${Number(h)}" aria-pressed="${L.home(row,p)===h}">${h?'在家':'不在家'}</button>`).join('')}</div></div>`).join('');
  const msg=status==='increase'?'余额增加，请核对充值与余额。':status==='missing'?'缺少这天早上的余额。':status==='waiting'?'填好上方余额即可结算。':`电费 ${yuan(cost)}`+(topup?`，已计入充值 ${yuan(topup)}`:'')+'。';
  $('equation').textContent=dayName(previous)+' · '+msg;
}
function jump(d,scroll=false){
  if(!L.validDate(d)||d>L.today()||!discard()){calendar();return;}
  selected=d;
  calendar();editDay();
  if(scroll&&matchMedia('(max-width:760px)').matches)$('dayForm').scrollIntoView({block:'center',behavior:'smooth'});
}
$('days').onclick=e=>{const d=e.target.closest('button')?.dataset.date;if(d)jump(d,true);};
$('month').onchange=()=>jump($('month').value+'-01');
$('prev').onclick=()=>jump(L.shift(selected.slice(0,8)+'01',-1));
$('next').onclick=()=>jump(L.shift(selected.slice(0,8)+'01',32).slice(0,8)+'01');
$('today').onclick=()=>jump(L.today(),true);
$('period').onchange=()=>{
  summary();
  const v=$('period').value;
  jump(v==='current'?L.today():v==='all'?calc.start:calc.periods.find(p=>p.to===v).from);
};
$('balance').oninput=()=>dirty=true;
$('who').onclick=e=>{
  const p=e.target.dataset.person;
  if(!p)return;
  for(const b of e.target.parentElement.children)b.setAttribute('aria-pressed',b===e.target);
  dirty=true;
};
$('dayForm').onsubmit=e=>{
  e.preventDefault();
  const row={};
  try{
    if($('balance').value.trim())row.balance=L.cents($('balance').value);
    else if(book.days[selected]?.balance!=null&&!confirm('清除这天的余额？相关电费将重新计算。'))return;
  }catch(e){toast(e.message);$('balance').focus();return;}
  for(const p of L.people)row[p]=$('who').querySelector(`[data-person="${p}"][aria-pressed="true"]`).dataset.home==='1';
  save({type:'reading',date:selected,row},'已保存，状态记在 '+dayName(L.shift(selected,-1)));
};

function render(period='current'){
  const periods=calc.periods;
  const options=[new Option('本期 · '+periods.at(-1).from+' 起','current')];
  for(const p of periods.slice(0,-1).reverse()){
    const last=L.shift(p.to,-1);
    const end=last.startsWith(p.from.slice(0,4))?last.slice(5):last;
    options.push(new Option(p.from===last?p.from:p.from+' 至 '+end,p.to));
  }
  options.push(new Option('全部记录','all'));
  $('period').replaceChildren(...options);
  $('period').value=options.some(o=>o.value===period)?period:'current';
  summary();calendar();editDay();
  const items=Object.entries(book.charges).sort((a,b)=>b[1].at.localeCompare(a[1].at)).map(([id,r])=>{
    const label=!r.archive?'不归档':calc.pending.includes(L.shift(L.chargeDay(r.at),1))?'待归档':'已归档';
    return `<button class="payment" data-id="${id}"><span>${r.at.replace('T',' ')}<br>${label} · 编辑</span><b>＋${yuan(r.amount)}</b></button>`;
  });
  $('payments').innerHTML=items.length?items.slice(0,3).join('')+(items.length>3?`<details><summary>更早的 ${items.length-3} 笔</summary>${items.slice(3).join('')}</details>`:''):'<p class="sub">还没有充值记录。</p>';
}
function boundary(){
  const at=$('at').value;
  if(!at)return show('boundary');
  const date=L.chargeDay(at);
  show('boundary',`计入 ${date} 的用电日。`+($('archive').checked?`用 ${L.shift(date,1)} 早上 7:30 的余额结转。`:'这笔充值不触发归档。'));
}
function openCharge(id){
  if(dirty){toast('请先保存当天记录，再编辑充值。');return;}
  editing=id;
  const r=book.charges[id];
  $('chargeTitle').textContent=r?'修改充值':'记录充值';
  $('at').value=r?.at||L.now();
  $('money').value=r?L.amount(r.amount):'';
  $('archive').checked=r?.archive??true;
  $('delete').hidden=!r;
  show('chargeError');boundary();$('chargeDialog').showModal();
}
$('addCharge').onclick=()=>openCharge(null);
$('payments').onclick=e=>{const b=e.target.closest('button');if(b)openCharge(b.dataset.id);};
$('cancel').onclick=()=>$('chargeDialog').close();
$('at').oninput=$('archive').onchange=boundary;
$('chargeForm').onsubmit=e=>{
  e.preventDefault();
  try{
    const op={type:'charge',id:editing||crypto.randomUUID(),at:$('at').value,amount:L.cents($('money').value),archive:$('archive').checked};
    L.apply(book,op,actor);
    save(op,'充值已保存，电费已重算');
  }catch(e){show('chargeError',e.message);}
};
$('delete').onclick=()=>{if(editing&&confirm('删除这笔充值并重算各期？'))save({type:'remove',id:editing},'充值已删除');};
$('backup').onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(book,null,2)],{type:'application/json'}));
  const a=document.createElement('a');
  a.href=url;a.download=`ledger-${L.today()}-v${revision}.json`;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),15000);
};
$('restore').onclick=()=>{if(!shared&&actor==='hhw'&&discard())$('upload').click();};
$('upload').onchange=async()=>{
  const file=$('upload').files[0];
  $('upload').value='';
  if(shared||!file||actor!=='hhw')return;
  try{
    if(file.size>6000000)throw Error('备份文件过大');
    const data=L.validate(JSON.parse(await file.text()));
    if(confirm(`备份含 ${Object.keys(data.days).length} 天记录和 ${Object.keys(data.charges).length} 笔充值。恢复将覆盖当前账本，请确认已备份。`))save({type:'restore',book:data},'已恢复账本');
  }catch(e){toast(e instanceof SyntaxError?'无法读取此 JSON 备份':e.message);}
};

if(shared){
  async function sync(){
    if(document.hidden||busy||$('dashboard').hidden)return;
    try{if(await load(null,true))render($('period').value);}
    catch(e){show('notice',e.message);}
  }
  setInterval(sync,30000);
  document.addEventListener('visibilitychange',sync);
}
})();
