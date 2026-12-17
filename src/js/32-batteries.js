/* ===================== Batteries =====================
   One page ("Batteries") with every team battery and the tests people have logged on it by hand.
   The list shows each battery's latest numbers. Press a battery to see its stats and a graph over time.

   It is built the same way as the Parts Inventory page (29-parts-inventory.js), so it reads the same:
     1. data and helpers        4. the page
     2. database writes         5. pop-up sheets (one battery, the forms, the graph)
     3. the graph               6. event handling

   The page opens read-only. Nothing can be changed until someone presses Edit (or Log a test), on the page or on a battery.
   Every battery is in one of three groups: Competition (good batteries), Mid (use for practice) or Dead (unusable).
   Data (Firestore): batteries (one document per battery), batReadings (one document per logged test), batLog (add only).
   The battery names live ONLY in the database. Nothing in this file contains a name.
   Everyone who is signed in can add, edit and remove. Every change writes a line to batLog and to the hub's History.
   Everything is inside one function, so none of these names can clash with the rest of the hub. */
const batteries=(()=>{
'use strict';
const HCLS={Good:'s-done',Fair:'s-progress',Bad:'s-blocked'};
const HEALTH=Object.keys(HCLS);
/* The three groups. The colors are the hub's own status colors: green, yellow, red. The name is always written out, so color is never the only clue. */
const CATS=[{k:'comp',name:'Competition',sub:'good batteries',cls:'s-done'},{k:'mid',name:'Mid',sub:'use for practice',cls:'s-progress'},{k:'dead',name:'Dead',sub:'unusable',cls:'s-blocked'}];
const CK=Object.fromEntries(CATS.map(c=>[c.k,c]));
const catOf=b=>CK[b.cat]?b.cat:'mid';
/* What a test can record. These match what the CTR Battery Beak shows: open voltage, voltage at 1 A and 18 A, resistance, charge, and Good/Fair/Bad. */
const OHM='m\u03A9';
const METRICS=[
  {k:'soc',name:'Charge',unit:'%',dec:0,max:100},
  {k:'ir',name:'Internal resistance',unit:' '+OHM,dec:1,max:2000},
  {k:'v0',name:'Open voltage',unit:' V',dec:2,max:20},
  {k:'v1',name:'Voltage at 1 A',unit:' V',dec:2,max:20},
  {k:'v18',name:'Voltage at 18 A',unit:' V',dec:2,max:20}];
const MK=Object.fromEntries(METRICS.map(m=>[m.k,m]));
const FUTURE_MS=10*60*1000;
const MAX_READS_ON_DELETE=450;      /* one database batch holds at most 500 changes */

/* ---------- who may do what (the database rules check the same thing) ---------- */
/* Everyone who is signed in can do everything on this page, and every change is written to the Log and to the hub's History.
   To limit something later, change this line and the matching rules in firebase/battery-rules-block.txt. */
const edt=m=>!!m;

/* ---------- state ---------- */
let bats=[],reads=[],logs=[],started=false,loadErr='';
const ready={b:false,r:false};
const ui={sec:'list',q:'',sort:'name',metric:'',edit:false,stack:[]};
let toastT=0,chart=null;

/* ---------- small helpers ---------- */
const $i=id=>document.getElementById(id);
const val=id=>{const e=$i(id);return e?String(e.value||'').trim():''};
const realPerson=()=>byId(real);
const nowMs=()=>Date.now();
const bat=id=>bats.find(b=>b.id==id);
const readsOf=id=>reads.filter(r=>r.bid==id).sort((a,b)=>a.t-b.t);
const lastOf=id=>{const l=readsOf(id);return l[l.length-1]};
const pill=(t,c)=>`<span class="b ${c||''}">${esc(t)}</span>`;
const healthPill=h=>h?pill(h,HCLS[h]):'';
const hasNum=v=>typeof v=='number'&&isFinite(v);
const fmt=(m,v)=>m.k=='soc'?(Number.isInteger(v)?String(v):v.toFixed(1)):v.toFixed(m.dec);
const show=(r,k)=>r&&hasNum(r[k])?fmt(MK[k],r[k])+MK[k].unit:'\u2013';
const dayN=ms=>Math.max(0,Math.floor((nowMs()-ms)/864e5));
const sinceTxt=ms=>{const d=dayN(ms);return d<1?'today':d==1?'1 day ago':d+' days ago'};
const dateTxt=ms=>new Date(ms).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'});
const dateTimeTxt=ms=>new Date(ms).toLocaleString([],{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
/* <input type="datetime-local"> wants local time written as 2026-12-16T13:05 */
const pad=n=>String(n).padStart(2,'0');
const toLocalInput=ms=>{const d=new Date(ms);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes())};
const fromLocalInput=s=>{const t=new Date(s).getTime();return isFinite(t)?t:NaN};
/* A test written as one line, for the log */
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
const loaded=()=>ready.b&&ready.r;

/* ---------- loading the data ---------- */
function ensure(){
  if(started||!db||screen!='app'||!real||!realPerson())return;
  started=true;loadErr='';
  const e=x=>{console.error(x);loadErr=friendly(x);changed()};
  unsub.push(onSnapshot(collection(db,'batteries'),q=>{bats=q.docs.map(d=>({id:d.id,...d.data()}));ready.b=true;loadErr='';changed()},e));
  unsub.push(onSnapshot(query(collection(db,'batReadings'),orderBy('t','desc'),limit(3000)),q=>{reads=q.docs.map(d=>({id:d.id,...d.data()}));ready.r=true;changed()},e));
  unsub.push(onSnapshot(query(collection(db,'batLog'),orderBy('t','desc'),limit(300)),q=>{logs=q.docs.map(d=>({id:d.id,...d.data()}));changed()},e));
  unsub.push(reset)}
/* Runs when the person signs out: forget everything. */
function reset(){started=false;bats=[];reads=[];logs=[];loadErr='';ready.b=ready.r=false;chart=null;Object.assign(ui,{sec:'list',q:'',sort:'name',metric:'',edit:false,stack:[]});
  const l=$i('batlayer');if(l)l.remove();document.body.classList.remove('batsheetopen')}
/* Something changed in the database: redraw what is on screen without wiping what someone is typing. */
function changed(){
  if(tab=='Batteries')draw();
  drawLayer(true)}

/* ---------- database writes ---------- */
function logObj(o){const A=me(),R=realPerson();return{t:nowMs(),who:A.n,whoId:A.id,by:R.n,kind:'edit',batteryId:'',batteryName:'',note:'',...o}}
/* The same change, said in one sentence for the hub's History page (the hub's own ev() writes it; syncOut() saves it). */
function describe(l){
  const w=l.who||'Someone',n=l.batteryName||'a battery',note=l.note||'';
  switch(l.kind){
    case'add':return w+' added battery '+n+(note?' ('+note+')':'');
    case'edit':return w+' edited battery '+n+(note?' ('+note+')':'');
    case'category':return w+' moved battery '+n+' '+note.replace(/^moved /,'');
    case'delete':return w+' deleted battery '+n+(note?' ('+note+')':'');
    case'reading':return w+' logged a test on '+n+': '+note;
    case'reading-edit':return w+' fixed a test on '+n+': '+note;
    case'reading-delete':return w+' removed a test from '+n+': '+note;
    default:return w+': '+note+' - '+n}}
function hist(l){
  try{if(typeof ev=='function'){ev(('Batteries: '+describe(l)).replace(/[<>]/g,'').slice(0,380),null);syncOut()}}
  catch(e){console.error('History entry failed',e)}}
/* Every change is ONE database batch: the change and its log line are saved together or not at all. */
async function commit(run,line){
  const b=writeBatch(db),l=logObj({...line,note:String(line.note||'').slice(0,300)});
  run(b);b.set(doc(db,'batLog',uidn()),l);
  await b.commit();hist(l)}
async function saveBat(id,f){
  const now=nowMs();
  if(id){
    const old=bat(id);if(!old)throw new Error('That battery was removed.');
    const was=catOf(old),ch=[];
    if(old.name!=f.name)ch.push('renamed from '+old.name);
    if((old.note||'')!=f.note)ch.push('changed the note');
    if(was!=f.cat)ch.push('moved from '+CK[was].name+' to '+CK[f.cat].name);
    if(!ch.length)return id;
    await commit(b=>b.update(doc(db,'batteries',id),{name:f.name,note:f.note,cat:f.cat,updatedAt:now}),{kind:ch.length==1&&was!=f.cat?'category':'edit',batteryId:id,batteryName:f.name,note:ch.join('; ')});
    return id}
  const nid=uidn();
  await commit(b=>b.set(doc(db,'batteries',nid),{name:f.name,note:f.note,cat:f.cat,createdAt:now,updatedAt:now}),{kind:'add',batteryId:nid,batteryName:f.name,note:'in '+CK[f.cat].name+(f.note?': '+f.note:'')});
  return nid}
async function delBat(b0){
  const rs=readsOf(b0.id);
  if(rs.length>MAX_READS_ON_DELETE)throw new Error('This battery has too many tests to delete in one go. Ask an owner.');
  await commit(b=>{rs.forEach(r=>b.delete(doc(db,'batReadings',r.id)));b.delete(doc(db,'batteries',b0.id))},{kind:'delete',batteryId:b0.id,batteryName:b0.name,note:rs.length+' logged test'+(rs.length==1?'':'s')+' went with it'})}
async function saveRead(id,bid,f){
  const A=me(),B=bat(bid),now=nowMs();
  if(!B)throw new Error('That battery was removed.');
  const body={bid,t:f.t,note:f.note};
  METRICS.forEach(m=>{if(hasNum(f[m.k]))body[m.k]=f[m.k]});
  if(f.irAuto&&hasNum(body.ir))body.irAuto=true;
  if(f.health)body.health=f.health;
  if(id){
    const old=reads.find(r=>r.id==id);if(!old)throw new Error('That test was removed.');
    Object.assign(body,{who:old.who,whoId:old.whoId,at:old.at,eby:A.n,eat:now});
    await commit(b=>b.set(doc(db,'batReadings',id),body),{kind:'reading-edit',batteryId:bid,batteryName:B.name,note:'Was: '+sum(old)+' | Now: '+sum(body)});
    return id}
  const nid=uidn();Object.assign(body,{who:A.n,whoId:A.id,at:now});
  await commit(b=>b.set(doc(db,'batReadings',nid),body),{kind:'reading',batteryId:bid,batteryName:B.name,note:sum(body)});
  return nid}
async function delRead(r){
  const B=bat(r.bid);
  await commit(b=>b.delete(doc(db,'batReadings',r.id)),{kind:'reading-delete',batteryId:r.bid,batteryName:B?B.name:'',note:dateTxt(r.t)+': '+sum(r)})}

/* ---------- the graph ---------- */
/* Round the range to tidy axis numbers. */
function niceScale(lo,hi,n,clamp){
  if(hi-lo<1e-9){const p=Math.max(Math.abs(hi)*.05,.5);lo-=p;hi+=p}
  const raw=(hi-lo)/n,mag=Math.pow(10,Math.floor(Math.log10(raw))),f=raw/mag,step=(f<=1?1:f<=2?2:f<=5?5:10)*mag;
  let a=Math.floor(lo/step+1e-9)*step,z=Math.ceil(hi/step-1e-9)*step;
  if(clamp){a=Math.max(a,clamp[0]);z=Math.min(z,clamp[1])}
  if(z-a<1e-9)z=a+step;
  const ticks=[];for(let v=a;v<=z+step/2;v+=step)ticks.push(+v.toFixed(10));
  return{lo:a,hi:z,ticks}}
/* One line, one color, drawn in the hub's own colors so light and dark mode both work. The table under it holds every number the graph shows. */
function chartHtml(b,m,rs){
  const pts=rs.filter(r=>hasNum(r[m.k])).map(r=>({t:r.t,v:r[m.k],r}));
  chart=null;
  if(!pts.length)return `<p class="mut">No ${esc(m.name.toLowerCase())} has been logged for this battery yet.</p>`;
  const W=Math.max(280,Math.min(600,(window.innerWidth||600)-76)),H=220,L=48,R=28,T=22,B=32,PW=W-L-R,PH=H-T-B;
  const t0=pts[0].t,t1=pts[pts.length-1].t;
  const sc=niceScale(Math.min(...pts.map(p=>p.v)),Math.max(...pts.map(p=>p.v)),4,m.k=='soc'?[0,100]:null);
  const X=t=>t1>t0?L+(t-t0)/(t1-t0)*PW:L+PW/2,Y=v=>T+(1-(v-sc.lo)/(sc.hi-sc.lo))*PH;
  const stp=sc.ticks.length>1?sc.ticks[1]-sc.ticks[0]:1,dec=Math.max(0,-Math.floor(Math.log10(stp)+1e-9));
  const span=t1-t0,tickTxt=t=>span<864e5?new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):new Date(t).toLocaleDateString([],span>300*864e5?{month:'short',year:'2-digit'}:{month:'short',day:'numeric'});
  const nx=t1>t0?Math.min(W<380?2:4,Math.max(1,pts.length-1)):0,xt=[];
  for(let i=0;i<=nx;i++){const t=nx?t0+span*i/nx:t0,s=tickTxt(t);if(!xt.length||xt[xt.length-1].s!=s)xt.push({x:X(t),s})}
  const grid=sc.ticks.map(v=>`<line x1="${L}" x2="${W-R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="batgrid"/><text x="${L-8}" y="${(Y(v)+4).toFixed(1)}" text-anchor="end" class="batax">${esc(v.toFixed(dec))}</text>`).join('');
  const xl=xt.map(x=>`<text x="${x.x.toFixed(1)}" y="${H-10}" text-anchor="middle" class="batax">${esc(x.s)}</text>`).join('');
  const line=pts.length>1?`<path d="${pts.map((p,i)=>(i?'L':'M')+X(p.t).toFixed(1)+' '+Y(p.v).toFixed(1)).join('')}" class="batline"/>`:'';
  const last=pts[pts.length-1],lx=X(last.t),ly=Y(last.v);
  chart={W,H,pts:pts.map(p=>({x:X(p.t),y:Y(p.v),val:fmt(m,p.v)+m.unit,when:dateTimeTxt(p.t),who:p.r.who||'',health:p.r.health||''}))};
  const dots=pts.map((p,i)=>`<circle cx="${X(p.t).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="4" class="batdot"/><circle cx="${X(p.t).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="16" class="bathit" tabindex="0" data-i="${i}" role="img" aria-label="${esc(dateTxt(p.t)+': '+fmt(m,p.v)+m.unit)}"/>`).join('');
  const end=`<text x="${lx.toFixed(1)}" y="${(ly<T+10?ly+20:ly-10).toFixed(1)}" text-anchor="${pts.length>1?'end':'middle'}" class="batend">${esc(fmt(m,last.v)+m.unit)}</text>`;
  const label=`Line graph of ${m.name.toLowerCase()} for ${b.name}: ${pts.length} test${pts.length==1?'':'s'}, latest ${fmt(m,last.v)+m.unit} on ${dateTxt(last.t)}. The same numbers are in the table below.`;
  return `<div class="batchart"><svg class="batsvg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="${esc(label)}">${grid}${xl}${line}<line class="batxh" x1="0" x2="0" y1="${T}" y2="${H-B}" style="display:none"/><circle class="bathd" r="7" style="display:none"/>${dots}${end}</svg><div class="battip" role="status" hidden></div></div>`}
/* The pointer readout. Built with textContent, because names and notes are typed by people. */
function tipAt(i){
  const box=document.querySelector('.batchart');if(!box||!chart||!chart.pts[i])return;
  const p=chart.pts[i],svg=box.querySelector('svg'),tip=box.querySelector('.battip'),k=svg.getBoundingClientRect().width/chart.W;
  const xh=svg.querySelector('.batxh'),hd=svg.querySelector('.bathd');
  xh.setAttribute('x1',p.x);xh.setAttribute('x2',p.x);xh.style.display='';hd.setAttribute('cx',p.x);hd.setAttribute('cy',p.y);hd.style.display='';
  tip.textContent='';
  const v=document.createElement('b');v.textContent=p.val+(p.health?' \u00B7 '+p.health:'');
  const s=document.createElement('span');s.textContent=p.when+(p.who?' \u00B7 '+p.who:'');
  tip.append(v,document.createElement('br'),s);tip.hidden=false;
  const w=tip.offsetWidth,left=Math.min(Math.max(p.x*k-w/2,0),Math.max(0,svg.getBoundingClientRect().width-w));
  tip.style.left=left+'px';tip.style.top=Math.max(0,p.y*k-tip.offsetHeight-14)+'px'}
function tipOff(){
  const box=document.querySelector('.batchart');if(!box)return;
  const tip=box.querySelector('.battip');if(tip)tip.hidden=true;
  box.querySelectorAll('.batxh,.bathd').forEach(e=>{e.style.display='none'})}

/* ---------- the page ---------- */
function stats(){
  const c={comp:0,mid:0,dead:0};
  bats.forEach(x=>c[catOf(x)]++);
  return c}
function rowHtml(b){
  const l=lastOf(b.id),n=readsOf(b.id).length;
  return `<button type="button" class="batrow c-${catOf(b)}" data-bat="open" data-batid="${b.id}"><span class="batmain"><b>${esc(b.name)}</b>${l&&l.health?' '+pill('Beak: '+l.health,HCLS[l.health]):''}<span class="batm">${l?'Last tested '+sinceTxt(l.t)+' \u00B7 '+n+' test'+(n==1?'':'s'):'Not tested yet'}</span></span>${l?`<span class="batnums"><span><b>${esc(show(l,'soc'))}</b><small>charge</small></span><span><b>${esc(show(l,'v0'))}</b><small>open</small></span><span><b>${esc(show(l,'ir'))}</b><small>resistance</small></span></span>`:''}</button>`}
function sortBats(l){
  const t=b=>{const r=lastOf(b.id);return r?r.t:0};
  return l.slice().sort(ui.sort=='tested'?(a,b)=>t(a)-t(b)||a.name.localeCompare(b.name):(a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}))}
function match(b){const q=ui.q.trim().toLowerCase();return !q||(b.name+' '+(b.note||'')).toLowerCase().includes(q)}
/* Three groups, always in the same order, each with its own color. */
function listHtml(){
  if(loadErr)return `<p class="sierr" role="alert">The battery data could not be loaded. ${esc(loadErr)} If this is the first time, the battery rules may not be published in Firebase yet. Tell an owner.</p>`;
  if(!loaded())return '<p class="mut">Loading...</p>';
  if(!bats.length)return '<p class="mut">No batteries yet. Press Edit, then Add battery.</p>';
  return CATS.map(c=>{
    const l=sortBats(bats.filter(b=>catOf(b)==c.k&&match(b)));
    return `<section class="batgroup g-${c.k}" aria-label="${c.name} batteries"><h3 class="bathg"><span class="batsw" aria-hidden="true"></span>${c.name} <span class="batm">${c.sub} \u00B7 ${l.length}</span></h3>${l.length?l.map(rowHtml).join(''):'<p class="batm batnone">'+(ui.q?'No match.':'None.')+'</p>'}</section>`}).join('')}
function view(){
  ensure();
  const sec=ui.sec=='log'?'log':'list';
  return `<h2>Batteries</h2><div class="bat"><div class="seg batnav">${[['list','Batteries'],['log','Log']].map(([k,l])=>`<button class="${sec==k?'sel':''}" data-bat="sec" data-batx="${k}">${l}</button>`).join('')}</div>${sec=='log'?vLog():vList()}</div>`}
function vList(){
  const s=stats();
  const chip=(l,x)=>`<button class="batchip ${ui.sort==x?'sel':''}" data-bat="sort" data-batx="${x}" aria-pressed="${ui.sort==x}">${l}</button>`;
  return `<section><div class="row"><input id="bat-q" type="search" class="batsearch" placeholder="Search batteries" value="${esc(ui.q)}" autocomplete="off" maxlength="60">${edt(me())?`<button class="sel" data-bat="rnew">Log a test</button><button class="${ui.edit?'sel':''}" data-bat="${ui.edit?'editoff':'editon'}" aria-pressed="${!!ui.edit}">${ui.edit?'Done editing':'Edit'}</button>`:''}</div>
  ${ui.edit&&edt(me())?'<div class="batmode" role="status"><button class="sel" data-bat="batnew">Add battery</button> <span class="batm">Editing is on. To change or delete a battery, open it and press Edit.</span></div>':''}
  ${loaded()&&bats.length?`<p class="batsum">${bats.length} batter${bats.length==1?'y':'ies'}: ${CATS.map(c=>pill(s[c.k]+' '+c.name,c.cls)).join(' ')}</p><div class="batchips"><span class="mut">Sort by</span>${chip('Name','name')}${chip('Longest since tested','tested')}</div>`:''}
  <div id="bat-results">${listHtml()}</div>
  ${loaded()&&bats.length?'<p class="batfoot"><button data-bat="csvr">Download all tests (CSV)</button></p>':''}</section>`}
const LOGT={add:'Added battery',edit:'Edited battery',category:'Moved battery',delete:'Deleted battery',reading:'Logged a test','reading-edit':'Fixed a test','reading-delete':'Removed a test',checkout:'Checked out',return:'Returned'};
function vLog(){
  return `<section><h3>Log</h3><p class="mut">Every change anyone makes on this page, newest first. Nobody can edit or delete these lines.</p><p><button data-bat="csvl">Download the log (CSV)</button></p>
  <div class="tw"><table><tr><th>When</th><th>Who</th><th>What</th><th>Battery</th><th>Details</th></tr>${logs.slice(0,200).map(e=>`<tr><td>${esc(dateTimeTxt(e.t))}</td><td>${esc(e.who)}${e.by&&e.by!=e.who?' <span class="batm">(by '+esc(e.by)+')</span>':''}</td><td>${esc(LOGT[e.kind]||e.kind)}</td><td>${esc(e.batteryName)}</td><td>${esc(e.note)}</td></tr>`).join('')||'<tr><td colspan="5" class="mut">Nothing yet.</td></tr>'}</table></div></section>`}

/* ---------- CSV ---------- */
/* A cell that starts with = + - or @ could run as a formula when opened in a spreadsheet, so it gets a ' in front. */
const csv=rows=>rows.map(r=>r.map(c=>{c=c==null?'':typeof c=='string'&&/^[=+\-@\t\r]/.test(c)?"'"+c:String(c);return /[",\r\n]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c}).join(',')).join('\r\n');
function download(name,text){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+text],{type:'text/csv;charset=utf-8'}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},400)}
function readsCsv(){
  const nm=id=>(bat(id)||{}).name||'(deleted battery)';
  return csv([['Battery','Group','Tested at','Charge %','Open voltage V','Voltage at 1 A','Voltage at 18 A','Internal resistance '+OHM,'Resistance calculated','Health','Notes','Logged by','Logged at'],
    ...reads.slice().sort((a,b)=>nm(a.bid).localeCompare(nm(b.bid))||a.t-b.t).map(r=>[nm(r.bid),(CK[catOf(bat(r.bid)||{})]||{}).name||'',new Date(r.t).toLocaleString(),r.soc,r.v0,r.v1,r.v18,r.ir,r.irAuto?'yes':'',r.health,r.note,r.who,new Date(r.at).toLocaleString()])])}
function logCsv(){return csv([['When','Who','Recorded by','What','Battery','Details'],...logs.map(e=>[new Date(e.t).toLocaleString(),e.who,e.by,LOGT[e.kind]||e.kind,e.batteryName,e.note])])}

/* ---------- pop-up sheets (they sit above the page and keep their place when the page redraws) ---------- */
const head=(t,sub)=>`<div class="bathead"><div><h3>${t}</h3>${sub?`<div class="mut">${sub}</div>`:''}</div><button data-bat="close" aria-label="Close">Close</button></div>`;
const gone=()=>head('Not found')+'<p>That was removed.</p>';
function sheetBat(s){
  const b=bat(s.id);if(!b)return gone();
  const rs=readsOf(b.id),l=rs[rs.length-1],have=METRICS.filter(m=>rs.some(r=>hasNum(r[m.k])));
  const sel=have.find(m=>m.k==ui.metric)||have[0],E=!!s.edit&&edt(me());
  const tile=(k,t)=>`<div class="battile"><b>${esc(show(l,k))}</b><small>${t}</small></div>`;
  return head(esc(b.name)+' '+pill(CK[catOf(b)].name,CK[catOf(b)].cls),esc(b.note||''))
  +(l?`<p class="mut batwhen">Latest test ${esc(dateTimeTxt(l.t))}${l.who?' \u00B7 logged by '+esc(l.who):''}${l.health?' \u00B7 Beak health: ':''}${healthPill(l.health)}</p><div class="battiles">${tile('soc','charge')}${tile('v0','open voltage')}${tile('v1','at 1 A')}${tile('v18','at 18 A')}${tile('ir','resistance')}</div>`:'<p class="mut">No tests logged on this battery yet.</p>')
  +(edt(me())?`<p class="batact"><button class="${E?'':'sel'}" data-bat="rnew" data-batid="${b.id}">Log a test</button><button class="${E?'sel':''}" data-bat="${E?'sheetdone':'sheetedit'}" aria-pressed="${E}">${E?'Done editing':'Edit'}</button></p>`:'')
  +(E?`<div class="batmode" role="status"><b>Editing is on.</b> <span class="batm">Move it to another group, change its name or note, fix or delete a test. Every change goes in the Log.</span></div><h3>Group</h3><div class="batcat" role="group" aria-label="Move to a group">${CATS.map(c=>`<button type="button" class="batcb g-${c.k} ${catOf(b)==c.k?'on':''}" data-bat="setcat" data-batid="${b.id}" data-batx="${c.k}" aria-pressed="${catOf(b)==c.k}"><span class="batsw" aria-hidden="true"></span>${c.name}<small>${c.sub}</small></button>`).join('')}</div><p><button data-bat="batedit" data-batid="${b.id}">Change name or note, or delete this battery</button></p>`:'')
  +(sel?`<h3>Over time</h3><div class="batchips" role="group" aria-label="What to graph">${have.map(m=>`<button class="batchip ${m==sel?'sel':''}" data-bat="metric" data-batx="${m.k}" aria-pressed="${m==sel}">${esc(m.name)}</button>`).join('')}</div>${chartHtml(b,sel,rs)}`:'')
  +(rs.length?`<h3>All tests <span class="batm">(${rs.length})</span></h3><div class="tw"><table class="battable"><tr><th>When</th><th>Charge</th><th>Open</th><th>1 A</th><th>18 A</th><th>${OHM}</th><th>Health</th><th>By</th><th>Note</th>${E?'<th></th>':''}</tr>${rs.slice().reverse().map(r=>`<tr><td>${esc(dateTimeTxt(r.t))}</td><td>${esc(show(r,'soc'))}</td><td>${esc(show(r,'v0'))}</td><td>${esc(show(r,'v1'))}</td><td>${esc(show(r,'v18'))}</td><td>${esc(hasNum(r.ir)?r.ir.toFixed(1):'\u2013')}${r.irAuto?' <span class="batm" title="Calculated from the 1 A and 18 A voltages">(calc.)</span>':''}</td><td>${r.health?healthPill(r.health):'\u2013'}</td><td>${esc(r.who||'')}${r.eby?' <span class="batm" title="Edited by '+esc(r.eby)+'">(edited)</span>':''}</td><td>${esc(r.note||'')}</td>${E?`<td class="batcell"><button data-bat="redit" data-batrid="${r.id}">Edit</button> <button data-bat="rdel" data-batrid="${r.id}">Delete</button></td>`:''}</tr>`).join('')}</table></div>`:'')}
function sheetBatForm(s){
  const b=s.id?bat(s.id):null;if(s.id&&!b)return gone();
  return head(b?'Edit battery':'Add a battery')+`<div class="dbform"><label>Name <input id="bat-b-name" maxlength="40" value="${esc(b?b.name:'')}" placeholder="Type the name we gave it" autocomplete="off" autofocus></label>
  <label>Note (optional) <input id="bat-b-note" maxlength="300" value="${esc(b?b.note||'':'')}" placeholder="Example: bought for the 2027 season"></label>
  <label>Group <select id="bat-b-cat">${CATS.map(c=>`<option value="${c.k}" ${(b?catOf(b):'comp')==c.k?'selected':''}>${c.name} (${c.sub})</option>`).join('')}</select></label></div>
  <p><button class="sel" data-bat="batsave" data-batid="${b?b.id:''}" data-batprimary>${b?'Save':'Add battery'}</button> <button data-bat="close">Cancel</button>${b?` <button data-bat="batdel" data-batid="${b.id}">Delete battery</button>`:''}</p>
  ${b?'<p class="mut">Moving a battery to Dead keeps all of its tests. Deleting removes the battery and every test logged on it. The Log keeps a line saying so.</p>':''}`}
function sheetReadForm(s){
  const r=s.id?reads.find(x=>x.id==s.id):null;if(s.id&&!r)return gone();
  const bid=r?r.bid:s.bid,b=bid&&bat(bid),pick=!bid;
  if(bid&&!b)return gone();
  const act=bats.slice().sort((x,y)=>x.name.localeCompare(y.name,undefined,{numeric:true}));
  if(pick&&!act.length)return head('Log a test')+'<p>There are no batteries yet. Add one first.</p>';
  const v=r||{t:nowMs(),note:''};
  const inp=(id,label,k,hint)=>`<label>${label} <input id="${id}" type="number" step="any" inputmode="decimal" value="${hasNum(v[k])?v[k]:''}" ${hint?`placeholder="${hint}"`:''}></label>`;
  return head(r?'Fix a test':'Log a test',b?esc(b.name):'')+`<p class="mut">Type what the Battery Beak shows. Fill in only what you have.</p><div class="dbform">
  ${pick?`<label>Battery <select id="bat-f-bid"><option value="">Choose a battery</option>${CATS.map(c=>{const l=act.filter(x=>catOf(x)==c.k);return l.length?`<optgroup label="${c.name}">${l.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</optgroup>`:''}).join('')}</select></label>`:''}
  <label>Date and time of the test <input id="bat-f-t" type="datetime-local" value="${toLocalInput(v.t)}"></label>
  ${inp('bat-f-soc','Charge (%)','soc','0 to 100')}${inp('bat-f-v0','Open voltage (V)','v0','Example: 12.65')}${inp('bat-f-v1','Voltage at 1 A (V)','v1')}${inp('bat-f-v18','Voltage at 18 A (V)','v18')}
  <label>Internal resistance (${OHM}) <input id="bat-f-ir" type="number" step="any" inputmode="decimal" value="${hasNum(v.ir)&&!v.irAuto?v.ir:''}" placeholder="${hasNum(v.ir)&&v.irAuto?v.ir+' (calculated)':'Leave empty to calculate it'}"></label>
  <label>Health shown on the Beak <select id="bat-f-h"><option value="">Not shown</option>${HEALTH.map(h=>`<option ${v.health==h?'selected':''}>${h}</option>`).join('')}</select></label>
  <label>Notes (optional) <input id="bat-f-note" maxlength="300" value="${esc(v.note||'')}" placeholder="Example: after the Saturday practice"></label></div>
  <p class="mut">If you leave the resistance empty and give both the 1 A and 18 A voltages, it is worked out as (V at 1 A minus V at 18 A) divided by 17 A.</p>
  <p><button class="sel" data-bat="rsave" data-batid="${bid||''}" data-batrid="${r?r.id:''}" data-batprimary>${r?'Save':'Save test'}</button> <button data-bat="close">Cancel</button></p>`}
const sheetConfirm=s=>head(esc(s.title))+`<p>${esc(s.text)}</p><p><button class="sel" data-bat="confirmyes">${esc(s.yes||'Yes')}</button> <button data-bat="close">Cancel</button></p>`;
const SHEETS={bat:sheetBat,batform:sheetBatForm,readform:sheetReadForm,confirm:sheetConfirm};
const FORMS=['batform','readform','confirm'];
function drawLayer(soft){
  const top=ui.stack[ui.stack.length-1];let layer=$i('batlayer');
  if(!top){if(layer)layer.remove();document.body.classList.remove('batsheetopen');return}
  /* Do not redraw a form or a question while someone is filling it in; a change from somebody else would wipe what they typed. */
  if(soft&&layer&&FORMS.includes(top.t))return;
  const sc=layer&&layer.querySelector('.batsheet')?layer.querySelector('.batsheet').scrollTop:0;
  if(!layer){layer=document.createElement('div');layer.id='batlayer';document.body.appendChild(layer)}
  layer.innerHTML=`<div class="batback" data-batback><div class="batsheet" role="dialog" aria-modal="true">${SHEETS[top.t](top)}</div></div>`;
  document.body.classList.add('batsheetopen');
  const sh=layer.querySelector('.batsheet');if(sh&&soft)sh.scrollTop=sc;
  if(!soft){const f=layer.querySelector('[autofocus]');if(f)f.focus()}}
const top=()=>ui.stack[ui.stack.length-1];
/* True only while a battery sheet is open with Edit pressed. The buttons that change things are not drawn otherwise, and this stops a leftover button from working. */
const sheetEditing=()=>{const t=ui.stack.find(x=>x.t=='bat');return !!(t&&t.edit&&edt(me()))};
function push(s){ui.stack.push(s);drawLayer()}
function pop(){ui.stack.pop();drawLayer();draw(1)}
function toast(t,err){let e=$i('battoast');if(!e){e=document.createElement('div');e.id='battoast';e.setAttribute('role','status');document.body.appendChild(e)}
  e.textContent=t;e.className=err?'err show':'show';clearTimeout(toastT);toastT=setTimeout(()=>e.classList.remove('show'),err?5000:3000)}
const fail=e=>toast(friendly(e),1);
const confirmThen=(title,text,yes,run)=>push({t:'confirm',title,text,yes,run});

/* ---------- the actions behind the buttons ---------- */
/* A number box: empty is fine (null), anything else must be a number. */
function numBox(id,name,max){
  const s=val(id);if(s==='')return{v:null};
  const n=Number(s);
  if(!isFinite(n))return{err:name+' must be a number.'};
  if(n<0||n>max)return{err:name+' must be between 0 and '+max+'.'};
  return{v:n}}
function readForm(){
  const f={},ids={soc:'bat-f-soc',v0:'bat-f-v0',v1:'bat-f-v1',v18:'bat-f-v18',ir:'bat-f-ir'};
  for(const m of METRICS){const r=numBox(ids[m.k],m.name,m.max);if(r.err)return{err:r.err};if(r.v!=null)f[m.k]=r.v}
  const t=fromLocalInput(val('bat-f-t'));
  if(!isFinite(t))return{err:'Choose the date and time of the test.'};
  if(t>nowMs()+FUTURE_MS)return{err:'That date and time is in the future.'};
  if(t<new Date('2000-01-01').getTime())return{err:'That date is too long ago.'};
  if(!METRICS.some(m=>hasNum(f[m.k])))return{err:'Fill in at least one number from the Beak.'};
  if(!hasNum(f.ir)&&hasNum(f.v1)&&hasNum(f.v18)&&f.v1>f.v18){f.ir=Math.round((f.v1-f.v18)/17*1000*10)/10;f.irAuto=true}
  f.t=t;f.health=val('bat-f-h');if(f.health&&!HEALTH.includes(f.health))f.health='';f.note=val('bat-f-note');
  return{f}}
const ACT={
  sec(d){ui.sec=d.batx=='log'?'log':'list';draw(1)},
  sort(d){ui.sort=d.batx=='tested'?'tested':'name';draw(1)},
  async setcat(d){if(!sheetEditing())return;const b=bat(d.batid);if(!b||!CK[d.batx]||catOf(b)==d.batx)return;
    try{await saveBat(b.id,{name:b.name,note:b.note||'',cat:d.batx});toast('Moved '+b.name+' to '+CK[d.batx].name+'.')}catch(e){fail(e)}},
  open(d){ui.metric='';push({t:'bat',id:d.batid})},
  metric(d){ui.metric=d.batx;drawLayer(true)},
  close(){pop()},
  confirmyes(){const s=ui.stack.pop();drawLayer();Promise.resolve(s.run()).catch(fail)},
  /* Nothing changes until someone presses Edit. The page and each battery sheet start read-only; these switch editing on and off. */
  editon(){ui.edit=true;draw(1)},
  editoff(){ui.edit=false;draw(1)},
  sheetedit(){const t=top();if(t&&t.t=='bat'){t.edit=true;drawLayer(true)}},
  sheetdone(){const t=top();if(t&&t.t=='bat'){t.edit=false;drawLayer(true)}},
  batnew(){if(!ui.edit)return;push({t:'batform'})},
  batedit(d){if(!sheetEditing())return;push({t:'batform',id:d.batid})},
  async batsave(d){
    const name=val('bat-b-name'),note=val('bat-b-note'),old=d.batid?bat(d.batid):null;
    if(!name)return toast('Give the battery a name.',1);
    if(bats.some(b=>b.id!=d.batid&&String(b.name).trim().toLowerCase()==name.toLowerCase()))return toast('There is already a battery with that name.',1);
    try{
      await saveBat(d.batid,{name,note,cat:CK[val('bat-b-cat')]?val('bat-b-cat'):'comp'});
      toast(old?'Saved.':'Added '+name+'.');ui.stack.pop();drawLayer();draw(1)}
    catch(e){fail(e)}},
  batdel(d){if(!sheetEditing())return;const b=bat(d.batid);if(!b)return;const n=readsOf(b.id).length;
    confirmThen('Delete '+b.name+'?','This removes the battery and the '+n+' test'+(n==1?'':'s')+' logged on it, for good. The Log keeps a line saying it was deleted. If it just cannot be used any more, move it to Dead instead.','Delete',async()=>{await delBat(b);toast('Deleted.');ui.stack=[];drawLayer();draw(1)})},
  rnew(d){push({t:'readform',bid:d.batid||''})},
  redit(d){if(!sheetEditing())return;push({t:'readform',id:d.batrid})},
  async rsave(d){
    const bid=d.batid||val('bat-f-bid');
    if(!bid||!bat(bid))return toast('Choose a battery.',1);
    const r=readForm();if(r.err)return toast(r.err,1);
    const f=r.f,go=async()=>{try{await saveRead(d.batrid,bid,f);toast(d.batrid?'Saved.':'Test logged.');ui.stack.pop();drawLayer();draw(1)}catch(e){fail(e)}};
    if(hasNum(f.v0)&&hasNum(f.v18)&&f.v18>f.v0+.005)return confirmThen('Check the voltages','The voltage at 18 A is higher than the open voltage. A battery normally drops under load, so one of them may be a typo. Save it anyway?','Save anyway',go);
    await go()},
  rdel(d){if(!sheetEditing())return;const r=reads.find(x=>x.id==d.batrid);if(!r)return;
    confirmThen('Delete this test?',dateTimeTxt(r.t)+': '+sum(r)+'. The Log keeps a line with these numbers.','Delete',async()=>{await delRead(r);toast('Deleted.')})},
  csvr(){download('battery-tests.csv',readsCsv())},
  csvl(){download('battery-log.csv',logCsv())}};
/* ---------- listening to the page ---------- */
document.addEventListener('click',e=>{
  const bk=e.target.closest&&e.target.closest('[data-batback]');if(bk&&e.target==bk){pop();return}
  const b=e.target.closest&&e.target.closest('[data-bat]');if(!b)return;
  const f=ACT[b.dataset.bat];if(!f)return;e.preventDefault();
  Promise.resolve(f(b.dataset,b,e)).catch(fail)});
/* Going to another page and coming back always starts read-only. */
document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('[data-tab]'))ui.edit=false},true);
document.addEventListener('input',e=>{
  if(e.target.id=='bat-q'){ui.q=e.target.value;const r=$i('bat-results');if(r)r.innerHTML=listHtml()}});
document.addEventListener('keydown',e=>{
  if(e.key=='Escape'&&ui.stack.length&&$i('batlayer')){pop();return}
  if(e.key=='Enter'&&e.target&&e.target.tagName=='INPUT'&&/^bat-[bf]-/.test(e.target.id||'')){e.preventDefault();const p=document.querySelector('#batlayer [data-batprimary]');if(p)p.click()}});
/* the graph readout: pointer anywhere over the graph snaps to the nearest test; Tab and arrow focus does the same */
document.addEventListener('pointermove',e=>{
  const svg=e.target.closest&&e.target.closest('.batsvg');if(!svg||!chart)return;
  const r=svg.getBoundingClientRect(),x=(e.clientX-r.left)*(chart.W/r.width);let bi=0,bd=1e9;
  chart.pts.forEach((p,i)=>{const d=Math.abs(p.x-x);if(d<bd){bd=d;bi=i}});tipAt(bi)});
document.addEventListener('pointerleave',e=>{if(e.target&&e.target.classList&&e.target.classList.contains('batchart'))tipOff()},true);
document.addEventListener('pointerdown',e=>{const svg=e.target.closest&&e.target.closest('.batsvg');if(svg&&chart&&e.pointerType!='mouse'){const r=svg.getBoundingClientRect(),x=(e.clientX-r.left)*(chart.W/r.width);let bi=0,bd=1e9;chart.pts.forEach((p,i)=>{const d=Math.abs(p.x-x);if(d<bd){bd=d;bi=i}});tipAt(bi)}});
document.addEventListener('focusin',e=>{const t=e.target;if(t&&t.classList&&t.classList.contains('bathit'))tipAt(+t.dataset.i)});
document.addEventListener('focusout',e=>{const t=e.target;if(t&&t.classList&&t.classList.contains('bathit'))tipOff()});
/* the graph is drawn at the width of the screen, so draw it again if the window changes size */
let rz=0;window.addEventListener('resize',()=>{clearTimeout(rz);rz=setTimeout(()=>{if(ui.stack.length)drawLayer(true)},200)});

/* ---------- what the rest of the hub uses ---------- */
Object.assign(ICN,{Batteries:'M3 8h15v8H3zM18 10.5h3v3h-3M7 10.5v3M10.5 10.5v3'});
return{view}
})();
