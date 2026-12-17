/* ===================== Battery Station (the Fire tablet kiosk) =====================
   The same idea as the Shop iPad's Parts Inventory kiosk, but for the batteries.
   The tablet signs in as its own account: a plain member named exactly "Shop Tablet". That account opens straight into this full-screen
   Battery Station and never signs out for being idle. The hub's side bar and menus appear only after the "Ignore" link and its PIN.

   What it shows:  a big tile for every battery (grouped Competition / Mid / Dead): latest test, who has it, since when.
   Guests:         "Continue as guest" looks around only. Nothing can be changed.
   Logged in:      someone types their OWN username and PIN, then can log a test, move a battery to another group,
                   check it out or return it, add a new battery, and rearrange the tiles. Everything is recorded under that person's name.
                   A minute without a touch logs them out. There is also a big red LOG OUT.

   It uses the same data as the Batteries page (32-batteries.js): batteries, batReadings and batLog, written the same way
   (one database batch = the change + its Log line, then a line on the hub's History). It adds only:
     - on a battery: outBy, outById, outAt (who has it and since when; empty when it is in)
     - batLayout/main: the order of the tiles, so it survives a tablet reset
   Everything is inside one function and the styles are added by this file itself, so nothing else has to be edited to use it. */
const batStation=(()=>{
'use strict';
const isTab=m=>!!m&&m.r=='member'&&m.n=='Shop Tablet';
const CATS=[{k:'comp',name:'Competition',sub:'good batteries'},{k:'mid',name:'Mid',sub:'use for practice'},{k:'dead',name:'Dead',sub:'unusable'}];
const CK=Object.fromEntries(CATS.map(c=>[c.k,c]));
const catOf=b=>CK[b.cat]?b.cat:'mid';
const HCLS={Good:'s-done',Fair:'s-progress',Bad:'s-blocked'};
const HEALTH=Object.keys(HCLS);
const OHM='m\u03A9';
const METRICS=[
  {k:'soc',name:'Charge',unit:'%',dec:0,max:100},
  {k:'ir',name:'Resistance',unit:' '+OHM,dec:1,max:2000},
  {k:'v0',name:'Open voltage',unit:' V',dec:2,max:20},
  {k:'v1',name:'At 1 A',unit:' V',dec:2,max:20},
  {k:'v18',name:'At 18 A',unit:' V',dec:2,max:20}];
const MK=Object.fromEntries(METRICS.map(m=>[m.k,m]));
const IDLE_USER=60000,IDLE_GUEST=90000,KIOSK_BACK=120000;

/* ---------- state ---------- */
let bats=[],reads=[],order=[],started=false,loadErr='';
const ready={b:false,r:false};
const ui={q:'',f:'all',arr:false,stack:[]};
let on=false,kst='welcome',kUser=null,kOff=false,kErr='',kBusy=false,kU='',kLast=Date.now(),kTimer=0,toastT=0,drag=null,lastKst='';

/* ---------- small helpers ---------- */
const $i=id=>document.getElementById(id);
const val=id=>{const e=$i(id);return e?String(e.value||'').trim():''};
const realPerson=()=>byId(real);
const nowMs=()=>Date.now();
const hasNum=v=>typeof v=='number'&&isFinite(v);
const bat=id=>bats.find(b=>b.id==id);
const nameCmp=(a,b)=>String(a.name).localeCompare(String(b.name),undefined,{numeric:true});
const readsOf=id=>reads.filter(r=>r.bid==id).sort((a,b)=>b.t-a.t);
const latestOf=id=>{let best=null;for(const r of reads)if(r.bid==id&&(!best||r.t>best.t))best=r;return best};
const isOut=b=>!!b&&hasNum(b.outAt)&&b.outAt>0&&!!b.outBy;
const pill=(t,c)=>`<span class="b ${c||''}">${esc(t)}</span>`;
const fmt=(m,v)=>m.k=='soc'?(Number.isInteger(v)?String(v):v.toFixed(1)):v.toFixed(m.dec);
const show=(r,k)=>r&&hasNum(r[k])?fmt(MK[k],r[k])+MK[k].unit:'\u2013';
const dayN=ms=>Math.max(0,Math.floor((nowMs()-ms)/864e5));
const sinceTxt=ms=>{const d=dayN(ms);return d<1?'today':d==1?'1 day ago':d+' days ago'};
const clock=ms=>new Date(ms).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const dayTxt=ms=>new Date(ms).toLocaleDateString([],{month:'short',day:'numeric'});
const whenTxt=ms=>new Date(ms).toDateString()==new Date().toDateString()?'today at '+clock(ms):dayTxt(ms)+' at '+clock(ms);
const dateTimeTxt=ms=>new Date(ms).toLocaleString([],{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
/* A test written as one line (the same words the Batteries page uses for its Log). */
function sum(r){
  const p=[];
  if(hasNum(r.soc))p.push('charge '+r.soc+'%');
  if(hasNum(r.v0))p.push('open '+r.v0+' V');
  if(hasNum(r.v1))p.push('1 A '+r.v1+' V');
  if(hasNum(r.v18))p.push('18 A '+r.v18+' V');
  if(hasNum(r.ir))p.push(r.ir+' '+OHM+(r.irAuto?' (calculated)':''));
  if(r.health)p.push(r.health);
  if(r.note)p.push('note: '+r.note);
  return p.join(', ')}
/* Tiles in a group: the saved order first, anything new (not in the saved order yet) after that by name. */
function inCat(c){
  const idx=new Map(order.map((id,i)=>[id,i]));
  return bats.filter(b=>catOf(b)==c).sort((a,b)=>{const x=idx.has(a.id)?idx.get(a.id):1e9,y=idx.has(b.id)?idx.get(b.id):1e9;return x-y||nameCmp(a,b)})}

/* ---------- loading the data ---------- */
function ensure(){
  if(started||!db||screen!='app'||!real||!realPerson())return;
  started=true;loadErr='';
  const e=x=>{console.error(x);loadErr=friendly(x);changed()};
  unsub.push(onSnapshot(collection(db,'batteries'),q=>{bats=q.docs.map(d=>({id:d.id,...d.data()}));ready.b=true;loadErr='';changed()},e));
  unsub.push(onSnapshot(query(collection(db,'batReadings'),orderBy('t','desc'),limit(1500)),q=>{reads=q.docs.map(d=>({id:d.id,...d.data()}));ready.r=true;changed()},e));
  unsub.push(onSnapshot(collection(db,'batLayout'),q=>{const m=q.docs.find(d=>d.id=='main');const o=m&&m.data().order;order=Array.isArray(o)?o.filter(x=>typeof x=='string'):[];changed()},x=>console.error(x)));
  unsub.push(reset)}
/* Runs when the person signs out of the hub: forget everything and leave the Battery Station. */
function reset(){
  started=false;bats=[];reads=[];order=[];loadErr='';ready.b=ready.r=false;
  on=false;kst='welcome';kUser=null;kOff=false;kErr='';kBusy=false;kU='';drag=null;lastKst='';
  Object.assign(ui,{q:'',f:'all',arr:false,stack:[]});clearInterval(kTimer);kTimer=0;
  document.body.classList.remove('bstkiosk','bstsheetopen');
  ['bstroot','bstlayer','bsttoast'].forEach(i=>{const x=$i(i);if(x)x.remove()});
  document.querySelectorAll('.bstghost').forEach(x=>x.remove())}
function changed(){
  if(!on||(drag&&drag.go))return;
  paint(false);drawLayer(true)}

/* ---------- database writes ---------- */
function logObj(o){const A=kUser,R=realPerson();return{t:nowMs(),who:A.n,whoId:A.id,by:R.n,kind:'edit',batteryId:'',batteryName:'',note:'',...o}}
/* The same change, said in one sentence for the hub's History page (the hub's own ev() writes it; syncOut() saves it). */
function describe(l){
  const w=l.who||'Someone',n=l.batteryName||'a battery',note=l.note||'';
  switch(l.kind){
    case'add':return w+' added battery '+n+(note?' ('+note+')':'');
    case'category':return w+' moved battery '+n+' '+note.replace(/^moved /,'');
    case'reading':return w+' logged a test on '+n+': '+note;
    case'checkout':return w+' checked out battery '+n;
    case'return':return w+' returned battery '+n+note.replace(/^returned/,'');
    default:return w+': '+note+' - '+n}}
function hist(l){
  try{if(typeof ev=='function'){ev(('Batteries: '+describe(l)).replace(/[<>]/g,'').slice(0,380),null);syncOut()}}
  catch(e){console.error('History entry failed',e)}}
/* Every change is ONE database batch: the change and its log line are saved together or not at all. */
async function commit(run,line){
  const b=writeBatch(db),l=logObj({...line,note:String(line.note||'').slice(0,300)});
  run(b);b.set(doc(db,'batLog',uidn()),l);
  await b.commit();hist(l)}
const needUser=()=>{if(kst=='user'&&kUser)return true;kHome();return false};
async function saveTest(bid,f){
  const A=kUser,B=bat(bid),now=nowMs();
  if(!B)throw new Error('That battery was removed.');
  const body={bid,t:now,note:f.note};
  METRICS.forEach(m=>{if(hasNum(f[m.k]))body[m.k]=f[m.k]});
  if(f.irAuto&&hasNum(body.ir))body.irAuto=true;
  if(f.health)body.health=f.health;
  Object.assign(body,{who:A.n,whoId:A.id,at:now});
  await commit(b=>b.set(doc(db,'batReadings',uidn()),body),{kind:'reading',batteryId:bid,batteryName:B.name,note:sum(body)})}
async function setCat(b0,cat){
  const b=bat(b0.id);if(!b)throw new Error('That battery was removed.');
  const was=catOf(b);if(was==cat)return;
  await commit(x=>x.update(doc(db,'batteries',b.id),{cat,updatedAt:nowMs()}),{kind:'category',batteryId:b.id,batteryName:b.name,note:'moved from '+CK[was].name+' to '+CK[cat].name})}
async function setOut(b0,out){
  const b=bat(b0.id),A=kUser,now=nowMs();
  if(!b)throw new Error('That battery was removed.');
  if(out){
    if(isOut(b))throw new Error(b.outBy+' already has it.');
    await commit(x=>x.update(doc(db,'batteries',b.id),{outBy:A.n,outById:A.id,outAt:now,updatedAt:now}),{kind:'checkout',batteryId:b.id,batteryName:b.name,note:'checked out'});return}
  if(!isOut(b))return;
  const was=b.outBy;
  await commit(x=>x.update(doc(db,'batteries',b.id),{outBy:'',outById:'',outAt:0,updatedAt:now}),{kind:'return',batteryId:b.id,batteryName:b.name,note:'returned'+(b.outById!=A.id?' (it was with '+was+')':'')})}
async function addBat(f){
  const A=kUser,now=nowMs(),nid=uidn();
  await commit(b=>b.set(doc(db,'batteries',nid),{name:f.name,note:f.note,cat:f.cat,createdAt:now,updatedAt:now}),{kind:'add',batteryId:nid,batteryName:f.name,note:'in '+CK[f.cat].name+(f.note?': '+f.note:'')});
  return nid}
/* The order of the tiles. One small document; rearranging is not a Log event. */
async function saveOrder(cat,ids){
  const R=realPerson(),next=[];
  CATS.forEach(c=>(c.k==cat?ids:inCat(c.k).map(b=>b.id)).forEach(id=>next.push(id)));
  order=next;paint(true);
  try{await setDoc(doc(db,'batLayout','main'),{order:next,at:nowMs(),by:R.n})}catch(e){fail(e)}}
function moveBy(id,d){
  const b=bat(id);if(!b)return;
  const c=catOf(b),ids=inCat(c).map(x=>x.id),i=ids.indexOf(id),j=i+d;
  if(i<0||j<0||j>=ids.length)return;
  ids.splice(j,0,ids.splice(i,1)[0]);saveOrder(c,ids)}

/* ---------- the tablet screen ---------- */
const fsEl=()=>document.fullscreenElement||document.webkitFullscreenElement;
const fsOK=()=>!!(document.fullscreenEnabled||document.webkitFullscreenEnabled);
const logoImg=()=>typeof LOGO!='undefined'?`<img alt="" src="${LOGO}">`:'';
const welcomeHtml=()=>`<div class="bstwelcome"><div class="bstwl"><div class="bstwbrand">${logoImg()}<b>Saints 1899</b>${fsOK()?`<button class="bstfs" data-bst="kfull">${fsEl()?'Exit full screen':'Full screen'}</button>`:''}</div><div class="bstwmid"><h1 class="bstwt">Battery Station</h1><p class="bstws">See every battery, its latest test and who has it.</p><button class="bstguest" data-bst="kbrowse">Continue as guest</button><p class="bstwsm">No username or PIN. Guests can look around but cannot change anything.</p></div><p class="mut bststaff"><button class="lnk" data-bst="kexit">Ignore</button></p></div><div class="bstwr"><div class="bstwcard"><h2 class="bstwh">Log in</h2><p class="mut">To log a test, move a battery or check one out. Use your own username and PIN. What you do is recorded under your name.</p><div class="dbform"><label>Username <input id="bst-ku" value="${esc(kU)}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="40"></label><label>PIN <input id="bst-kpn" class="pin" type="password" autocomplete="off" maxlength="64"></label></div>${kErr?`<p class="sierr" role="alert">${esc(kErr)}</p>`:''}<button class="sel bstbig" data-bst="klogin" ${kBusy?'disabled':''}>${kBusy?'Checking...':'Log in'}</button></div></div></div>`;
const barHtml=()=>kst=='user'
  ?`<div class="bstbar bstkuser"><span>Signed in as <b>${esc(kUser.n)}</b>. Everything you do is recorded under your name.</span><button class="bstlogout" data-bst="klogout">LOG OUT</button></div>`
  :`<div class="bstbar"><span><b>Just browsing.</b> Look around as much as you like. To log a test, move a battery or check one out, log in.</span><button data-bst="kwelcome">Log in</button></div>`;
function toolbarHtml(){
  const user=kst=='user',nOut=bats.filter(isOut).length;
  const chip=(l,x)=>`<button class="bstchip ${ui.f==x?'sel':''}" data-bst="chip" data-bstx="${x}" aria-pressed="${ui.f==x}">${l}</button>`;
  if(ui.arr)return `<div class="bstrow bstarrbar" role="status"><span class="bstnote"><b>Rearranging.</b> Drag a tile to move it, or use its arrows. Tiles stay inside their own group.</span><button class="sel bstbig" data-bst="arrdone">Done</button></div>`;
  return `<div class="bstrow"><input id="bst-q" type="search" class="bstsearch" placeholder="Search by battery name" value="${esc(ui.q)}" autocomplete="off" maxlength="40">${chip('All','all')}${chip('Checked out ('+nOut+')','out')}${user?`<button class="sel bstbig" data-bst="new">Add a battery</button><button class="bstbig" data-bst="arr">Rearrange</button>`:''}</div>`}
function tileHtml(b){
  const r=latestOf(b.id),out=isOut(b),c=catOf(b);
  const ks=r?['soc','ir'].filter(k=>hasNum(r[k])):[];
  if(r&&!ks.length){const k=['v0','v1','v18'].find(k=>hasNum(r[k]));if(k)ks.push(k)}
  const unit={soc:'charge',ir:OHM,v0:'volts, open',v1:'volts at 1 A',v18:'volts at 18 A'};
  const nums=ks.length?`<span class="bstnums">${ks.map(k=>`<span><b>${fmt(MK[k],r[k])}${k=='soc'?'%':''}</b><small>${unit[k]}</small></span>`).join('')}</span>`:'';
  const meta=r?`<span class="bstmeta">${r.health?pill(r.health,HCLS[r.health])+' ':''}tested ${sinceTxt(r.t)}</span>`:`<span class="bstmeta">No test yet</span>`;
  const inner=`<span class="bstname">${esc(b.name)}</span>${nums}${meta}${out?`<span class="bstout">With <b>${esc(b.outBy)}</b><br>since ${esc(whenTxt(b.outAt))}</span>`:''}`;
  return `<div class="bsttile bstg-${c}${out?' isout':''}" data-bstid="${b.id}">${ui.arr
    ?`<div class="bsttb">${inner}</div><div class="bstarr"><button data-bst="left" data-bstid="${b.id}" aria-label="Move ${esc(b.name)} earlier">\u25C0</button><span class="bstgrip">Drag</span><button data-bst="right" data-bstid="${b.id}" aria-label="Move ${esc(b.name)} later">\u25B6</button></div>`
    :`<button type="button" class="bsttb" data-bst="open" data-bstid="${b.id}">${inner}</button>`}</div>`}
function bodyHtml(){
  if(loadErr)return `<p class="dbmsg" role="alert">Could not load the batteries: ${esc(loadErr)}</p>`;
  if(!(ready.b&&ready.r))return '<p class="mut">Loading the batteries...</p>';
  if(!bats.length)return `<p>There are no batteries yet.${kst=='user'?' Press "Add a battery" to add the first one.':' Log in to add one.'}</p>`;
  const q=ui.arr?'':ui.q.trim().toLowerCase(),f=ui.arr?'all':ui.f,filtering=!!q||f=='out';
  const match=b=>(!q||String(b.name).toLowerCase().includes(q))&&(f!='out'||isOut(b));
  let shown=0;
  const secs=CATS.map(c=>{
    const all=inCat(c.k),list=filtering?all.filter(match):all;shown+=list.length;
    if(filtering&&!list.length)return '';
    return `<section class="bstgroup bstg-${c.k}"><h3 class="bsthg"><span class="bstsw"></span>${c.name} <span class="mut">${c.sub} \u00B7 ${all.length}</span></h3>${list.length?`<div class="bstgrid" data-cat="${c.k}">${list.map(tileHtml).join('')}</div>`:'<p class="mut bstnone">None yet.</p>'}</section>`}).join('');
  if(filtering&&!shown)return `<p>${f=='out'&&!q?'Nothing is checked out right now.':'No battery matches that.'}</p>`;
  return secs}
function stationHtml(){
  if(kst=='welcome')return `<div class="bst bstfull bstwel">${welcomeHtml()}</div>`;
  return `<div class="bst bstfull${ui.arr?' bstarrmode':''}">${barHtml()}${toolbarHtml()}<div id="bst-body">${bodyHtml()}</div></div>`}
function rootEl(){let r=$i('bstroot');if(!r){r=document.createElement('div');r.id='bstroot';document.body.appendChild(r)}return r}
function paint(force){
  if(!on)return;
  const r=rootEl(),a=document.activeElement;
  if(!force&&a&&r.contains(a)&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)){
    /* someone is typing: leave the box alone, but keep the tiles up to date when it is the search box */
    if(a.id=='bst-q'&&$i('bst-body'))$i('bst-body').innerHTML=bodyHtml();
    return}
  const old=r.firstElementChild,sc=old&&lastKst==kst?old.scrollTop:0;
  r.innerHTML=stationHtml();lastKst=kst;
  const n=r.firstElementChild;if(n&&sc)n.scrollTop=sc}

/* ---------- pop-up sheets ---------- */
const head=(t,sub)=>`<div class="bsthead"><div><h3>${t}</h3>${sub?`<div class="mut">${sub}</div>`:''}</div><button data-bst="close" aria-label="Close">Close</button></div>`;
const gone=()=>head('Not found')+'<p>That battery was removed.</p>';
function sheetBat(s){
  const b=bat(s.id);if(!b)return gone();
  const c=catOf(b),user=kst=='user'&&kUser,out=isOut(b),rs=readsOf(b.id),r=rs[0];
  const nums=r?`<div class="bsttiles">${METRICS.map(m=>`<div class="bstcell"><b>${esc(show(r,m.k))}</b><small>${m.name}</small></div>`).join('')}</div><p class="bstm">${r.health?pill(r.health,HCLS[r.health])+' ':''}Latest test ${esc(dateTimeTxt(r.t))}${r.who?' by '+esc(r.who):''}${r.note?'. '+esc(r.note):''}</p>`:'<p class="mut">No test has been logged on this battery yet.</p>';
  const hist5=rs.length>1?`<h4>Earlier tests</h4><div class="tw"><table><tr><th>When</th><th>Charge</th><th>${OHM}</th><th>Health</th><th>Who</th></tr>${rs.slice(1,6).map(x=>`<tr><td>${esc(dateTimeTxt(x.t))}</td><td>${esc(show(x,'soc'))}</td><td>${esc(hasNum(x.ir)?fmt(MK.ir,x.ir):'\u2013')}</td><td>${esc(x.health||'\u2013')}</td><td>${esc(x.who||'')}</td></tr>`).join('')}</table></div>`:'';
  const acts=user
    ?`<div class="bstact"><button class="sel bstbig" data-bst="test" data-bstid="${b.id}">Log a test</button>${out?`<button class="bstbig" data-bst="return" data-bstid="${b.id}">Return it</button>`:`<button class="bstbig" data-bst="checkout" data-bstid="${b.id}">Check it out</button>`}</div>
      <h4>Move to another group</h4><div class="bstcat">${CATS.map(g=>`<button class="bstcb bstg-${g.k}${g.k==c?' on':''}" data-bst="move" data-bstid="${b.id}" data-bstx="${g.k}" ${g.k==c?'disabled aria-current="true"':''}><span class="bstsw"></span><b>${g.name}</b><small>${g.sub}</small></button>`).join('')}</div>`
    :`<p class="mut">Log in to log a test, check this battery out or move it.</p><p><button class="sel bstbig" data-bst="kwelcome">Log in</button></p>`;
  return head(esc(b.name),pill(CK[c].name,c=='comp'?'s-done':c=='mid'?'s-progress':'s-blocked'))
    +(out?`<div class="bstoutbox">With <b>${esc(b.outBy)}</b> since ${esc(whenTxt(b.outAt))}.</div>`:'<p class="mut">It is in. Nobody has it checked out.</p>')
    +(b.note?`<p class="mut">${esc(b.note)}</p>`:'')+nums+acts+hist5}
function sheetTest(s){
  const b=bat(s.id);if(!b)return gone();
  const v=s.vals||{};   /* what was typed before a "check the voltages" prompt, so Cancel does not lose it */
  const inp=(id,label,hint,k)=>`<label>${label} <input id="${id}" type="text" inputmode="decimal" autocomplete="off" value="${esc(v[k]||'')}" ${hint?`placeholder="${hint}"`:''}></label>`;
  return head('Log a test',esc(b.name))+`<p class="mut">Type what the Battery Beak shows. Fill in only what you have.</p><div class="dbform bsttform">
  ${inp('bst-t-soc','Charge (%)','0 to 100','soc')}${inp('bst-t-v0','Open voltage (V)','Example: 12.65','v0')}${inp('bst-t-v1','Voltage at 1 A (V)','','v1')}${inp('bst-t-v18','Voltage at 18 A (V)','','v18')}
  ${inp('bst-t-ir','Internal resistance ('+OHM+')','Leave empty to calculate it','ir')}
  <label class="bstwide">Health shown on the Beak <select id="bst-t-h"><option value="">Not shown</option>${HEALTH.map(h=>`<option ${v.h==h?'selected':''}>${h}</option>`).join('')}</select></label>
  <label class="bstwide">Notes (optional) <input id="bst-t-note" maxlength="300" autocomplete="off" value="${esc(v.note||'')}" placeholder="Example: after practice"></label></div>
  <p class="mut">If you leave the resistance empty and give both the 1 A and 18 A voltages, it is worked out as (V at 1 A minus V at 18 A) divided by 17 A.</p>
  <div class="bststick"><button class="sel bstbig" data-bst="tsave" data-bstid="${b.id}" data-bstprimary>Save test</button> <button class="bstbig" data-bst="close">Cancel</button></div>`}
function sheetNew(){
  return head('Add a battery','It starts with no tests. Log one after you add it.')+`<div class="dbform">
  <label>Name <input id="bst-n-name" maxlength="40" autocomplete="off" placeholder="Example: Battery 7"></label>
  <label>Group <select id="bst-n-cat">${CATS.map(c=>`<option value="${c.k}">${c.name} (${c.sub})</option>`).join('')}</select></label>
  <label>Note (optional) <input id="bst-n-note" maxlength="300" autocomplete="off" placeholder="Example: bought 2026"></label></div>
  <div class="bststick"><button class="sel bstbig" data-bst="nsave" data-bstprimary>Add battery</button> <button class="bstbig" data-bst="close">Cancel</button></div>`}
const sheetConfirm=s=>head(esc(s.title))+`<p>${esc(s.text)}</p><p><button class="sel bstbig" data-bst="confirmyes">${esc(s.yes||'Yes')}</button> <button class="bstbig" data-bst="close">Cancel</button></p>`;
const sheetKexit=s=>head('You were told to ignore it.','Turn back now. Only type the PIN if you already know it.')+`<div class="dbform"><label>PIN <input id="bst-kp" class="pin" type="password" autocomplete="off" maxlength="64" autofocus></label></div>${s.err?`<p class="sierr" role="alert">${esc(s.err)}</p>`:''}<p><button class="sel bstbig" data-bst="kexitgo" ${s.busy?'disabled':''}>${s.busy?'Checking...':'Leave kiosk mode'}</button> <button class="bstbig" data-bst="close">Cancel</button></p>`;
const SHEETS={bat:sheetBat,test:sheetTest,new:sheetNew,confirm:sheetConfirm,kexit:sheetKexit};
function drawLayer(soft){
  const top=ui.stack[ui.stack.length-1];let layer=$i('bstlayer');
  if(!top){if(layer)layer.remove();document.body.classList.remove('bstsheetopen');return}
  if(soft&&layer){const a=document.activeElement;if(['kexit','test','new'].includes(top.t)||(layer.contains(a)&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)))return}
  const old=layer&&layer.querySelector('.bstsheet'),sc=old?old.scrollTop:0;
  if(!layer){layer=document.createElement('div');layer.id='bstlayer';document.body.appendChild(layer)}
  layer.innerHTML=`<div class="bstback" data-bstback><div class="bstsheet" role="dialog" aria-modal="true">${SHEETS[top.t](top)}</div></div>`;
  document.body.classList.add('bstsheetopen');
  const sh=layer.querySelector('.bstsheet');if(sh&&soft)sh.scrollTop=sc;
  if(!soft){const f=layer.querySelector('[autofocus]');if(f)f.focus()}}
function push(s){ui.stack.push(s);drawLayer()}
function pop(){ui.stack.pop();drawLayer();paint(true)}
function closeAll(){ui.stack=[];drawLayer();paint(true)}
function toast(t,err){let e=$i('bsttoast');if(!e){e=document.createElement('div');e.id='bsttoast';e.setAttribute('role','status');document.body.appendChild(e)}
  e.textContent=t;e.className=err?'err show':'show';clearTimeout(toastT);toastT=setTimeout(()=>e.classList.remove('show'),err?5000:3000)}
const fail=e=>toast(friendly(e),1);
const confirmThen=(title,text,yes,run)=>push({t:'confirm',title,text,yes,run});

/* ---------- who is at the tablet: the same username and PIN as the hub, checked by Google's sign-in service ---------- */
async function verifyPerson(username,pin){
  const u=slug(username);if(!u||!pin)throw new Error('Type your username and your PIN.');
  app2=app2||initializeApp(cfg,'second');const a2=getAuth(app2);let cred;
  try{try{cred=await signInWithEmailAndPassword(a2,u+DOM,pin)}
    catch(e1){if(['auth/too-many-requests','auth/network-request-failed'].includes(e1.code))throw e1;
      let r='';try{const sn=await getDoc(doc(db,'usernames',u));if(sn.exists()&&typeof sn.data().u=='string')r=sn.data().u}catch(e2){}
      if(!r)throw e1;cred=await signInWithEmailAndPassword(a2,r+DOM,pin)}}
  catch(err){throw new Error(err.code=='auth/too-many-requests'?'Too many tries. Wait a few minutes.':err.code=='auth/network-request-failed'?'No internet connection.':'That username or PIN is not right.')}
  const uid=cred.user.uid;try{await fbSignOut(a2)}catch(e){}
  const p=byId(uid);if(!p)throw new Error('That person is not on the team site.');return p}

/* ---------- reading the test form ---------- */
function numBox(id,name,max){
  const s=val(id).replace(',','.');if(s==='')return{v:null};
  const n=Number(s);
  if(!isFinite(n))return{err:name+' must be a number.'};
  if(n<0||n>max)return{err:name+' must be between 0 and '+max+'.'};
  return{v:n}}
function readForm(){
  const f={},ids={soc:'bst-t-soc',v0:'bst-t-v0',v1:'bst-t-v1',v18:'bst-t-v18',ir:'bst-t-ir'};
  for(const m of METRICS){const r=numBox(ids[m.k],m.name,m.max);if(r.err)return{err:r.err};if(r.v!=null)f[m.k]=r.v}
  if(!METRICS.some(m=>hasNum(f[m.k])))return{err:'Fill in at least one number from the Beak.'};
  if(!hasNum(f.ir)&&hasNum(f.v1)&&hasNum(f.v18)&&f.v1>f.v18){f.ir=Math.round((f.v1-f.v18)/17*1000*10)/10;f.irAuto=true}
  f.health=val('bst-t-h');if(f.health&&!HEALTH.includes(f.health))f.health='';f.note=val('bst-t-note');
  return{f}}

/* ---------- actions ---------- */
function kHome(){kst='welcome';kUser=null;kErr='';kBusy=false;kU='';ui.stack=[];Object.assign(ui,{q:'',f:'all',arr:false});drawLayer();paint(true)}
const ACT={
  open(d){if(!bat(d.bstid)||ui.arr)return;push({t:'bat',id:d.bstid})},
  close(){pop()},
  chip(d){ui.f=d.bstx=='out'?'out':'all';paint(true)},
  /* the person at the tablet */
  async klogin(){const u=val('bst-ku'),pin=val('bst-kpn');kU=u;kErr='';kBusy=true;paint(true);
    try{const p=await verifyPerson(u,pin);if(isTab(p))throw new Error('Log in with your own username, not the tablet account.');kUser=p;kst='user';kU=''}
    catch(e){kErr=e.message||String(e)}
    kBusy=false;kLast=nowMs();paint(true)},
  kbrowse(){kst='browse';kUser=null;kErr='';kLast=nowMs();paint(true)},
  kwelcome(){kHome()},
  klogout(){kHome();toast('Logged out.')},
  kfull(){const d=document,e=d.documentElement;
    try{if(fsEl()){(d.exitFullscreen||d.webkitExitFullscreen).call(d);return}
      const r=e.requestFullscreen||e.webkitRequestFullscreen;if(!r){toast('This browser has no full screen button.',1);return}
      const p=r.call(e);if(p&&p.catch)p.catch(()=>toast('The browser would not go full screen.',1))}
    catch(x){toast('The browser would not go full screen.',1)}},
  kexit(){push({t:'kexit'})},
  async kexitgo(){const s=ui.stack[ui.stack.length-1],pin=val('bst-kp');if(!pin){s.err='Type your PIN.';return drawLayer()}
    s.busy=true;s.err='';drawLayer();
    try{app2=app2||initializeApp(cfg,'second');const a2=getAuth(app2);await signInWithEmailAndPassword(a2,auth.currentUser.email,pin);await fbSignOut(a2)}
    catch(e){s.busy=false;s.err=e.code=='auth/too-many-requests'?'Too many tries. Wait a few minutes.':'That is not your PIN.';return drawLayer()}
    kOff=true;stopStation()},
  confirmyes(){const s=ui.stack.pop();drawLayer();Promise.resolve(s.run()).catch(fail)},
  /* what a logged-in person can do */
  test(d){if(!needUser())return;if(!bat(d.bstid))return;push({t:'test',id:d.bstid})},
  async tsave(d){
    if(!needUser())return;
    const b=bat(d.bstid);if(!b)return toast('That battery was removed.',1);
    const r=readForm();if(r.err)return toast(r.err,1);
    const f=r.f,go=async()=>{try{await saveTest(b.id,f);toast('Test logged on '+b.name+'.');closeAll()}catch(e){fail(e)}};
    const t=ui.stack[ui.stack.length-1];if(t&&t.t=='test')t.vals={soc:val('bst-t-soc'),v0:val('bst-t-v0'),v1:val('bst-t-v1'),v18:val('bst-t-v18'),ir:val('bst-t-ir'),h:val('bst-t-h'),note:val('bst-t-note')};
    if(hasNum(f.v0)&&hasNum(f.v18)&&f.v18>f.v0+.005)return confirmThen('Check the voltages','The voltage at 18 A is higher than the open voltage. A battery normally drops under load, so one of them may be a typo. Save it anyway?','Save anyway',go);
    await go()},
  async checkout(d){if(!needUser())return;const b=bat(d.bstid);if(!b)return;
    try{await setOut(b,true);toast(b.name+' is checked out to '+kUser.n+'.');closeAll()}catch(e){fail(e)}},
  async return(d){if(!needUser())return;const b=bat(d.bstid);if(!b)return;
    try{await setOut(b,false);toast(b.name+' is back in.');closeAll()}catch(e){fail(e)}},
  async move(d){if(!needUser())return;const b=bat(d.bstid);if(!b||!CK[d.bstx])return;
    try{await setCat(b,d.bstx);toast('Moved '+b.name+' to '+CK[d.bstx].name+'.');closeAll()}catch(e){fail(e)}},
  new(){if(!needUser())return;push({t:'new'})},
  async nsave(){
    if(!needUser())return;
    const name=val('bst-n-name'),note=val('bst-n-note'),cat=CK[val('bst-n-cat')]?val('bst-n-cat'):'comp';
    if(!name)return toast('Give the battery a name.',1);
    if(bats.some(b=>String(b.name).trim().toLowerCase()==name.toLowerCase()))return toast('There is already a battery with that name.',1);
    try{await addBat({name,note,cat});toast('Added '+name+'.');closeAll()}catch(e){fail(e)}},
  arr(){if(!needUser())return;ui.arr=true;ui.q='';ui.f='all';paint(true)},
  arrdone(){ui.arr=false;paint(true)},
  left(d){if(needUser())moveBy(d.bstid,-1)},
  right(d){if(needUser())moveBy(d.bstid,1)}};

/* ---------- start, stop, idle ---------- */
function startStation(){
  if(!isTab(realPerson())||cur!=real)return;
  kst='welcome';kUser=null;kErr='';kBusy=false;kU='';ui.stack=[];Object.assign(ui,{q:'',f:'all',arr:false});
  on=true;document.body.classList.add('bstkiosk');ensure();kLast=nowMs();
  clearInterval(kTimer);kTimer=setInterval(kTick,5000);drawLayer();paint(true)}
function stopStation(){
  try{if(fsEl())(document.exitFullscreen||document.webkitExitFullscreen).call(document)}catch(e){}
  on=false;document.body.classList.remove('bstkiosk','bstsheetopen');clearInterval(kTimer);kTimer=0;ui.stack=[];drag=null;
  ['bstroot','bstlayer'].forEach(i=>{const x=$i(i);if(x)x.remove()});
  document.querySelectorAll('.bstghost').forEach(x=>x.remove());
  try{draw(1)}catch(e){}}
function kTick(){
  if(!on)return;
  lastAct=Date.now();            /* this screen is meant to stay on, so the hub's own idle sign-out is held off */
  /* Someone who walks away is logged out after a minute, a browser after a minute and a half, so nobody uses it under another name. */
  if(kst!='welcome'&&Date.now()-kLast>(kst=='user'?IDLE_USER:IDLE_GUEST))kHome()}
/* The tablet account opens straight into the Battery Station, whatever page the hub would normally show first. */
setInterval(()=>{try{
  if(kOff&&Date.now()-kLast>KIOSK_BACK&&isTab(realPerson()))kOff=false;   /* staff walked away from the hub pages: the Station comes back by itself */
  if(screen=='app'&&real&&cur==real&&!on&&!kOff&&isTab(realPerson()))startStation()}catch(e){}},150);
/* The tablet account is meant to stay signed in for good. The hub's idle sign-out asks window.ivKeepOn (the small change in 11-security.js
   from the Shop iPad update). This adds the tablet to whatever the iPad already answers, and waking the tablet up counts as activity. */
const prevKeep=window.ivKeepOn;
window.ivKeepOn=()=>{
  try{if(typeof prevKeep=='function'&&prevKeep())return true}catch(e){}
  try{return screen=='app'&&!!real&&isTab(realPerson())}catch(e){return false}};
const keepAwake=()=>{try{if(window.ivKeepOn())lastAct=Date.now()}catch(e){}};
['visibilitychange','pageshow','focus','online'].forEach(n=>(n=='visibilitychange'?document:window).addEventListener(n,keepAwake,true));
setInterval(keepAwake,1000);
['fullscreenchange','webkitfullscreenchange'].forEach(n=>document.addEventListener(n,()=>{try{if(on&&kst=='welcome')paint(true)}catch(e){}}));
['pointerdown','keydown','input'].forEach(n=>document.addEventListener(n,()=>{kLast=nowMs()},true));

/* ---------- listening to the screen ---------- */
document.addEventListener('click',e=>{
  if(!on)return;
  const bk=e.target.closest&&e.target.closest('[data-bstback]');if(bk&&e.target==bk){const t=ui.stack[ui.stack.length-1];if(t)pop();return}
  const b=e.target.closest&&e.target.closest('[data-bst]');if(!b)return;
  const f=ACT[b.dataset.bst];if(!f)return;e.preventDefault();
  Promise.resolve(f(b.dataset,b,e)).catch(fail)});
document.addEventListener('input',e=>{
  if(!on)return;
  if(e.target.id=='bst-q'){ui.q=e.target.value;const r=$i('bst-body');if(r)r.innerHTML=bodyHtml()}});
document.addEventListener('keydown',e=>{
  if(!on)return;
  const id=e.target&&e.target.id;
  if(e.key=='Escape'&&ui.stack.length){pop();return}
  if(e.key!='Enter')return;
  if(id=='bst-ku'||id=='bst-kpn'){e.preventDefault();ACT.klogin()}
  else if(id=='bst-kp'){e.preventDefault();ACT.kexitgo()}
  else if(e.target&&e.target.tagName=='INPUT'&&/^bst-[tn]-/.test(id||'')){e.preventDefault();const p=document.querySelector('#bstlayer [data-bstprimary]');if(p)p.click()}});

/* ---------- rearranging by dragging (mouse, finger or stylus) ---------- */
document.addEventListener('pointerdown',e=>{
  if(!on||!ui.arr||(e.pointerType=='mouse'&&e.button!==0))return;
  const t=e.target.closest&&e.target.closest('.bsttile');if(!t||e.target.closest('button'))return;
  const grid=t.parentElement;if(!grid||!grid.classList.contains('bstgrid'))return;
  drag={el:t,grid,id:t.dataset.bstid,x:e.clientX,y:e.clientY,pid:e.pointerId,go:false,ghost:null,dx:0,dy:0};
  try{t.setPointerCapture(e.pointerId)}catch(x){}},true);
document.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.pid)return;
  if(!drag.go){
    if(Math.abs(e.clientX-drag.x)+Math.abs(e.clientY-drag.y)<10)return;
    const r=drag.el.getBoundingClientRect(),g=drag.el.cloneNode(true);
    g.classList.add('bstghost');g.style.width=r.width+'px';g.style.height=r.height+'px';
    drag.dx=drag.x-r.left;drag.dy=drag.y-r.top;document.body.appendChild(g);
    drag.ghost=g;drag.go=true;drag.el.classList.add('dragging')}
  e.preventDefault();
  drag.ghost.style.left=(e.clientX-drag.dx)+'px';drag.ghost.style.top=(e.clientY-drag.dy)+'px';
  const under=document.elementFromPoint(e.clientX,e.clientY),tt=under&&under.closest&&under.closest('.bsttile');
  if(tt&&tt!==drag.el&&tt.parentElement===drag.grid){
    const kids=Array.from(drag.grid.children);
    if(kids.indexOf(drag.el)<kids.indexOf(tt))tt.after(drag.el);else tt.before(drag.el)}
  /* near the top or bottom edge of the screen: scroll */
  const sc=document.querySelector('#bstroot .bstfull');
  if(sc){if(e.clientY<80)sc.scrollTop-=14;else if(e.clientY>window.innerHeight-80)sc.scrollTop+=14}},true);
function endDrag(e,cancel){
  if(!drag||(e&&e.pointerId!==drag.pid))return;
  const d=drag;drag=null;
  try{d.el.releasePointerCapture(d.pid)}catch(x){}
  if(d.ghost)d.ghost.remove();
  d.el.classList.remove('dragging');
  if(!d.go)return;
  if(cancel){paint(true);return}
  const ids=Array.from(d.grid.children).map(x=>x.dataset.bstid).filter(Boolean),cat=d.grid.dataset.cat;
  const before=inCat(cat).map(b=>b.id);
  if(ids.join()!==before.join())saveOrder(cat,ids);else paint(true)}
document.addEventListener('pointerup',e=>endDrag(e,false),true);
document.addEventListener('pointercancel',e=>endDrag(e,true),true);
/* the browser must not scroll the page or select text while a tile is being dragged */
document.addEventListener('touchmove',e=>{if(drag&&drag.go)e.preventDefault()},{passive:false,capture:true});

/* ---------- the look (added by this file, so no other file has to change) ---------- */
const CSS=`
body.bstkiosk{overflow:hidden}
body.bstkiosk #app{display:none!important}
body.bstsheetopen{overflow:hidden}
#bstroot .bst.bstfull{position:fixed;inset:0;z-index:60;box-sizing:border-box;overflow:auto;-webkit-overflow-scrolling:touch;padding:18px 24px 40px;background:var(--bg);color:var(--ink)}
#bstroot .bst.bstwel{padding:0;overflow:hidden}
#bstroot .bst button{min-height:52px;font-size:18px}
#bstroot .bst input{font-size:18px;min-height:46px}
#bstroot .bstbar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px;padding:10px 16px;border-left:5px solid var(--btn);border-radius:12px;background:color-mix(in srgb,var(--btn) 10%,var(--card))}
#bstroot .bstbar .bstlogout,#bstroot .bstlogout{background:#c62828;color:#fff;border-color:#8e1b1b;min-height:68px;font-size:1.5rem;padding:0 38px;letter-spacing:.06em}
#bstroot .bstlogout:hover{background:#a31f1f;border-color:#fff}
#bstroot .bstrow{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 14px}
#bstroot .bstsearch{flex:1 1 240px;min-width:200px}
#bstroot .bstchip{min-height:46px;padding:4px 18px;border-radius:999px;font-weight:400}
#bstroot .bstchip.sel{font-weight:700}
#bstroot .bstbig{min-height:60px;font-size:1.15rem;padding:0 24px}
#bstroot .bstarrbar{padding:12px 16px;border-left:5px solid #f5a623;border-radius:12px;background:var(--card);justify-content:space-between}
#bstroot .bstnote{flex:1 1 280px}
/* groups and tiles */
.bstg-comp{--gc:var(--ok,#1b7f3b)}
.bstg-mid{--gc:#e0a800}
.bstg-dead{--gc:var(--off,#c62828)}
#bstroot .bstgroup{margin:22px 0 8px}
#bstroot .bsthg{display:flex;align-items:baseline;gap:8px;margin:0 0 10px;font-size:1.35rem}
.bstsw{display:inline-block;width:14px;height:14px;border-radius:50%;background:var(--gc);flex:none;align-self:center}
#bstroot .bstgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px}
#bstroot .bsttile{display:flex;flex-direction:column;box-sizing:border-box;min-height:150px;background:var(--card);color:var(--ink);border:1.5px solid var(--line);border-top:9px solid var(--gc,var(--line));border-radius:14px;overflow:hidden}
#bstroot .bsttb,.bstghost .bsttb{flex:1;display:flex;flex-direction:column;align-items:flex-start;gap:6px;width:100%;box-sizing:border-box;margin:0;padding:14px 16px;text-align:left;font-weight:400;color:var(--ink);background:transparent;border:0;border-radius:0}
#bstroot button.bsttb{cursor:pointer;min-height:140px}
#bstroot button.bsttb:hover,#bstroot button.bsttb:focus-visible{background:color-mix(in srgb,var(--btn) 8%,var(--card))}
#bstroot .bsttile.isout{border-color:#f5a623;box-shadow:0 0 0 1px #f5a623}
.bstname{font-size:1.6rem;font-weight:800;line-height:1.1;overflow-wrap:anywhere}
.bstnums{display:flex;gap:18px}
.bstnums b{display:block;font-size:1.35rem;line-height:1.1}
.bstnums small{color:var(--mut)}
.bstmeta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;color:var(--mut);font-size:.95rem}
.bstout{display:block;margin-top:2px;padding:6px 10px;border-radius:10px;border:1.5px solid #f5a623;background:rgba(245,166,35,.16);color:var(--ink);font-size:.95rem;line-height:1.3}
#bstroot .bstnone{margin:4px 0 0 22px}
/* rearranging */
#bstroot .bstarrmode .bsttile{touch-action:none;-webkit-user-select:none;user-select:none;border-style:dashed;border-top-style:solid;cursor:grab}
#bstroot .bstarr{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 10px 10px}
#bstroot .bstarr button{min-width:64px;min-height:52px;padding:0}
.bstgrip{color:var(--mut);font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-size:.85rem}
#bstroot .bsttile.dragging{opacity:.3}
.bstghost{position:fixed;z-index:120;display:flex;flex-direction:column;box-sizing:border-box;pointer-events:none;opacity:.94;background:var(--card);color:var(--ink);border:1.5px solid var(--edge,var(--line));border-top:9px solid var(--gc,var(--line));border-radius:14px;box-shadow:0 16px 36px rgba(0,0,0,.4);transform:rotate(1.5deg)}
.bstghost .bstarr{display:none}
/* welcome screen: blue side with the guest button, white side with the log in card */
#bstroot .bstwelcome{display:grid;grid-template-columns:1fr 1fr;width:100%;height:100%}
#bstroot .bstwl{box-sizing:border-box;display:flex;flex-direction:column;padding:28px 6%;color:#fff;background:linear-gradient(135deg,#173a63 0%,#2457a6 55%,#2f6bff 100%)}
#bstroot .bstwbrand{display:flex;align-items:center;gap:10px;font-size:1.2rem}
#bstroot .bstwbrand img{width:44px;height:44px;border-radius:8px;background:#fff;padding:3px;object-fit:contain}
#bstroot .bstfs{margin-left:auto;min-height:44px;font-size:1rem;padding:0 18px;font-weight:700;color:#fff;background:rgba(255,255,255,.14);border:1.5px solid rgba(255,255,255,.6);border-radius:999px}
#bstroot .bstfs:hover{background:rgba(255,255,255,.26)}
#bstroot .bstwmid{flex:1;display:flex;flex-direction:column;justify-content:center;align-items:flex-start}
#bstroot .bstwt{margin:0 0 12px;font-size:clamp(2.2rem,5vw,3.6rem);line-height:1.05;font-weight:800;color:#fff}
#bstroot .bstws{margin:0;max-width:30ch;font-size:1.3rem;opacity:.9;color:#fff}
#bstroot .bstguest{margin-top:30px;padding:0 44px;min-height:76px;font-size:1.5rem;font-weight:800;color:#173a63;background:#fff;border:0;border-radius:14px;box-shadow:0 8px 22px rgba(0,0,0,.28)}
#bstroot .bstguest:hover{background:#eaf1ff}
#bstroot .bstwsm{margin:14px 0 0;font-size:1rem;opacity:.85;color:#fff}
#bstroot .bstwl .bststaff{margin:0;text-align:left;color:#fff}
#bstroot .bstwl .lnk{min-height:0;font-size:.9rem;padding:6px 0;color:rgba(255,255,255,.55);background:none;border:0;text-decoration:underline}
#bstroot .bstwr{box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--bg);overflow:auto}
#bstroot .bstwcard{box-sizing:border-box;width:100%;max-width:420px;padding:34px 30px;border-radius:14px;background:var(--card);color:var(--ink);box-shadow:0 12px 34px rgba(0,0,0,.14)}
#bstroot .bstwh{margin:0 0 6px;font-size:1.8rem;text-align:center}
#bstroot .bstwcard .mut{text-align:center;margin:0 0 14px}
#bstroot .bstwcard .dbform{display:block;width:100%;max-width:none;margin:0}
#bstroot .bstwcard .dbform label{display:block;width:100%;max-width:none;margin:0 0 12px}
#bstroot .bstwcard input{width:100%;max-width:none;box-sizing:border-box;min-height:52px;font-size:1.1rem}
#bstroot .bstwcard .bstbig{width:100%;margin-top:6px;min-height:72px;font-size:1.3rem;background:#2563eb;border-color:#1d4fc4;color:#fff}
#bstroot .bstwcard .bstbig:hover{background:#1d4fc4}
@media (max-width:700px){#bstroot .bstwelcome{grid-template-columns:1fr;grid-template-rows:auto auto;height:auto;min-height:100%}#bstroot .bst.bstwel{overflow:auto}#bstroot .bstwl{padding:24px}}
/* pop-up sheets */
#bstlayer .bstback{position:fixed;inset:0;z-index:200;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.5)}
#bstlayer .bstsheet{box-sizing:border-box;width:100%;max-width:680px;max-height:92vh;overflow-y:auto;padding:20px 22px 28px;background:var(--card);color:var(--ink);border-radius:16px 16px 0 0;box-shadow:0 10px 40px rgba(0,0,0,.35)}
@media (min-width:700px){#bstlayer .bstback{align-items:center;padding:16px}#bstlayer .bstsheet{border-radius:14px;max-height:88vh}}
#bstlayer button{min-height:52px;font-size:18px}
#bstlayer .bstbig{min-height:60px;font-size:1.15rem;padding:0 24px}
#bstlayer input,#bstlayer select{font-size:18px;min-height:46px}
#bstlayer .dbform{display:block}
#bstlayer .bsttform{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}
#bstlayer .bsttform .bstwide{grid-column:1/-1}
@media (max-width:560px){#bstlayer .bsttform{display:block}}
#bstlayer .bststick{position:sticky;bottom:-28px;z-index:2;margin:6px -22px -28px;padding:12px 22px 20px;background:var(--card);border-top:1px solid var(--line);display:flex;flex-wrap:wrap;gap:10px}
#bstlayer .dbform label{display:block;width:100%;margin:0 0 12px}
#bstlayer .dbform input,#bstlayer .dbform select{width:100%;max-width:none;box-sizing:border-box}
.bsthead{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px}
.bsthead h3{margin:0;font-size:1.6rem}
.bstoutbox{margin:8px 0 12px;padding:10px 14px;border-radius:12px;border:1.5px solid #f5a623;background:rgba(245,166,35,.16);color:var(--ink);font-size:1.1rem}
.bsttiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:8px;margin:10px 0}
.bstcell{padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:var(--bg)}
.bstcell b{display:block;font-size:1.3rem;line-height:1.15}
.bstcell small{color:var(--mut)}
.bstm{margin:6px 0 12px}
.bstact{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}
.bstact .bstbig{flex:1 1 200px}
.bstcat{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 12px}
#bstlayer .bstcb{flex:1 1 150px;display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-height:78px;padding:10px 14px;text-align:left;font-weight:400;color:var(--ink);background:var(--card);border:2px solid var(--line);border-radius:12px}
#bstlayer .bstcb small{color:var(--mut)}
#bstlayer .bstcb.on{font-weight:700;border-color:var(--gc);box-shadow:0 0 0 1px var(--gc);opacity:1}
#bsttoast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%) translateY(20px);z-index:220;max-width:90vw;padding:12px 18px;border-radius:14px;background:#173a63;color:#fff;font-weight:700;font-size:16px;box-shadow:0 12px 30px rgba(0,0,0,.35);opacity:0;pointer-events:none;transition:opacity .2s,transform .2s}
#bsttoast.err{background:#b3261e}
#bsttoast.show{opacity:1;transform:translateX(-50%)}
`;
if(!document.getElementById('bst-css')){const st=document.createElement('style');st.id='bst-css';st.textContent=CSS;document.head.appendChild(st)}
return{}
})();
