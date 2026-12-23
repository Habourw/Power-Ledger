(()=>{

'use strict';
const people=['hhw','zx'];
const labels={both:'共同在家',hhw:'HHW 独自',zx:'ZX 独自',empty:'无人在家'};
const keys=Object.keys(labels);
const blank=()=>({version:2,days:{},charges:{}});
const own=(o,k)=>Object.hasOwn(o,k);
const plain=x=>x!==null && typeof x==='object' && !Array.isArray(x) && Object.getPrototypeOf(x)===Object.prototype;
const pad=n=>String(n).padStart(2,'0');
const now=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,16);
const today=()=>now().slice(0,10);
const shift=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
const validDate=d=>typeof d==='string'&&/^(20\d{2})-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&shift(d,0)===d;
const home=(row,p)=>row?.[p]??(p==='zx');
function category(row){
  return home(row,'hhw')?(home(row,'zx')?'both':'hhw'):(home(row,'zx')?'zx':'empty');
}
function actor(input) {
  const id=String(input).trim().toLowerCase();
  return people.includes(id)?id:null;
}
function cents(text){
  const m=/^(-?)(\d{1,8})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if(!m) throw Error('请输入人民币金额，最多保留两位小数');
  return Number(m[1]+m[2]+(m[3]||'').padEnd(2,'0'));
}
const amount=v=>v==null?'—':(v/100).toFixed(2);
const isAmount=v=>Number.isSafeInteger(v)&&Math.abs(v)<10000000000;
function check(value,message='数据格式不正确'){
  if(!value) throw Error(message);
}
function chargeDay(at){
  const date=at.slice(0,10);
  return at.slice(11)<'07:30'?shift(date,-1):date;
}
function validate(input){
  check(plain(input)&&input.version===2&&plain(input.days)&&plain(input.charges),'不是双人电费簿备份');
  const out=blank(), limit=now();
  for(const [d,raw] of Object.entries(input.days)){
    check(validDate(d)&&d<=limit.slice(0,10)&&plain(raw),'日期无效或晚于今天');
    const row={};
    for(const [k,v] of Object.entries(raw)){
      check((k==='balance'&&isAmount(v))||(people.includes(k)&&typeof v==='boolean'),'余额或在家状态无效');
      row[k]=v;
    }
    if(Object.keys(row).length)out.days[d]=row;
  }
  check(Object.keys(input.charges).length<=10000,'充值记录过多');
  for(const [id,r] of Object.entries(input.charges)){
    check(/^[a-f0-9-]{8,48}$/.test(id)&&plain(r),'充值记录编号无效');
    const {at,amount,archive,by}=r;
    check(typeof at==='string'&&/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(at)&&validDate(at.slice(0,10))&&at<=limit&&validDate(chargeDay(at)),'请输入有效的到账时间，不能晚于现在');
    check(isAmount(amount)&&amount>0,'充值金额必须大于 0');
    check(typeof archive==='boolean'&&people.includes(by),'充值记录无效');
    out.charges[id]={at,amount,archive,by};
  }
  return out;
}

// A period starts on a balance date. Its ending date is the next opening, exclusive.
function calculate(book,limit=today()){
  const added={},cutoffs=new Set();
  for(const r of Object.values(book.charges)){
    const d=chargeDay(r.at);
    added[d]=(added[d]||0)+r.amount;
    if(r.archive)cutoffs.add(shift(d,1));
  }
  const ds=[...new Set([...Object.keys(book.days),...Object.keys(added)])].sort();
  const dated=ds.filter(d=>book.days[d]?.balance!=null);
  const start=[dated[0],...Object.keys(added)].filter(Boolean).sort()[0]||limit;
  const boundaries=[...cutoffs].sort();
  const pending=boundaries.filter(d=>book.days[d]?.balance==null);
  const closed=boundaries.filter(d=>book.days[d]?.balance!=null);
  const periods=[];
  function period(from,to=null) {
    return {from,to,fees:{both:0,hhw:0,zx:0,empty:0},total:0,count:0,missing:0};
  }
  periods.push(period(start));
  for(const d of closed){
    if(d<=periods.at(-1).from) continue;
    periods.at(-1).to=d;
    periods.push(period(d));
  }
  function day(d){
    const balance=book.days[d]?.balance, next=book.days[shift(d,1)]?.balance;
    const topup=added[d]||0;
    const delta=balance==null||next==null?null:balance+topup-next;
    const status=delta<0?'increase':delta!=null?'done':balance==null?'missing':'waiting';
    return {balance,topup,status,cost:status==='done'?delta:null,group:category(book.days[d])};
  }
  for(const p of periods){
    const end=p.to||limit;
    p.missing=Math.max(0,(Date.parse(end)-Date.parse(p.from))/86400000);
  }
  let i=0;
  for(const d of dated){
    while(periods[i].to&&d>=periods[i].to) i++;
    const {cost,group}=day(d);
    if(cost!=null){
      const p=periods[i];
      p.total+=cost;p.count++;p.missing--;p.fees[group]+=cost;
    }
  }
  return {periods,pending,day,start};
}
function reading(book,date){
  const previous=shift(date,-1);
  const row=book.days[previous];
  return {previous,balance:book.days[date]?.balance,hhw:home(row,'hhw'),zx:home(row,'zx')};
}
function apply(book,op,by){
  check(people.includes(by),'请先输入有效的姓名首字母');
  check(plain(op),'操作无效');
  if(op.type==='restore'){
    check(by==='hhw','只有 HHW 可恢复备份');
    return validate(op.book);
  }
  const next={version:2,days:{...book.days},charges:{...book.charges}};
  if(op.type==='reading'){
    check(validDate(op.date)&&op.date<=today()&&plain(op.row),'日期或记录错误');
    const {balance,hhw,zx}=op.row;
    check(typeof hhw==='boolean'&&typeof zx==='boolean','缺少前一天的在家状态');
    const previous=shift(op.date,-1);
    const todayRow={...book.days[op.date]};
    if(balance===undefined)delete todayRow.balance;
    else todayRow.balance=balance;
    next.days[op.date]=todayRow;
    if(validDate(previous))next.days[previous]={...book.days[previous],hhw,zx};
  }else if(op.type==='day'){
    throw Error('记账规则已更新，请刷新网页后按前一天填写在家状态。');
  }else if(op.type==='charge'){
    check(/^[a-f0-9-]{8,48}$/.test(op.id),'充值编号错误');
    next.charges[op.id]={amount:op.amount,at:op.at,archive:op.archive,by:book.charges[op.id]?.by||by};
  }else if(op.type==='remove'){
    check(own(next.charges,op.id),'找不到充值记录');
    delete next.charges[op.id];
  }else throw Error('不支持的操作');
  return validate(next);
}
const Ledger={blank,labels,keys,actor,people,home,category,now,today,shift,validDate,cents,amount,chargeDay,validate,calculate,apply,pad,reading};
globalThis.Ledger=Ledger;
if(typeof module!=='undefined'&&module.exports)module.exports=Ledger;

})();
