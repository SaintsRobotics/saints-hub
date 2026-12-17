
/* ===================== Parts Inventory =====================
   One page ("Parts Inventory") for every off-the-shelf part the team owns: where it is, how many there are,
   and who has taken what. Plus a widget for the engineering director view ("Parts taken right now").

   Everything lives in this one file so it can be read top to bottom:
     1. data and helpers          4. the page and its sections
     2. database writes           5. pop-up sheets (part, bin, forms, scanner, kiosk sign-in)
     3. search and display bits   6. event handling, kiosk mode and the director widget

   Data (Firestore): invLocations (areas, shelves, bins), invParts, invLog (add only), invPhotos (small JPEGs).
   Taking or returning a part is ONE database transaction (count, who has it, and the log line together),
   so two people at the same shelf cannot overwrite each other.
   Everything is inside one function, so none of these names can clash with the rest of the hub. */
const partsInv=(()=>{
'use strict';
const CATS=['Motors','Motor controllers','Sensors','Pneumatics','Electrical','Wire and cable','Fasteners','Hardware','Gears, chain and belts','Wheels','Batteries','Tools','Other'];
const UNITS=['pcs','ft','in','pack','box','pair'];
const QR_PREFIX='S1899:';
const FIND_LIMIT=60;
const PHOTO_MAX_CHARS=380000;

/* ---------- who may do what (the database rules check the same thing) ---------- */
/* Everyone who is signed in can do everything on this page, and every change is written to the Log below and to the hub's History.
   To limit something later, change these two lines and the matching helpers at the top of the inventory rules. */
const mgr=m=>!!m,edt=mgr;
/* The shop iPad signs in as its own account: a plain member named exactly "Shop iPad". That account only ever shows the kiosk screen below. */
const isShop=m=>!!m&&m.r=='member'&&m.n=='Shop iPad';

/* ---------- state ---------- */
let parts=[],locs=[],logs=[],started=false;
const photos={},photoAsked={};
const ui={sec:'find',q:'',cat:'',low:false,taken:false,n:1,note:'',od:7,loc:'',ci:'',pinFor:'',stack:[],
  lbl:{size:'sm',kind:'bin',unp:true,area:''},lowSel:{},logQ:'',ciDraft:{cat:'',vendor:'',ret:'0',unit:'pcs'},toast:null,printing:null};
let kiosk=false,kst='welcome',kUser=null,kOff=false,kErr='',kBusy=false,kU='',kLast=Date.now(),kTimer=0,toastT=0,camStream=null,camRaf=0;

/* ---------- small helpers ---------- */
const $i=id=>document.getElementById(id);
const val=id=>{const e=$i(id);return e?String(e.value||'').trim():''};
const num=(id,d=0)=>{const v=parseInt(val(id),10);return isNaN(v)?d:v};
const loc=id=>locs.find(l=>l.id==id);
const part=id=>parts.find(p=>p.id==id);
const kids=(id,kind)=>locs.filter(l=>l.parentId==id&&(!kind||l.kind==kind)).sort(byCode);
const byCode=(a,b)=>String(a.code).localeCompare(String(b.code),undefined,{numeric:true});
const partsIn=id=>parts.filter(p=>p.locId==id);
const lowOf=p=>(+p.minQty||0)>0&&p.qty<=p.minQty;
const qtyTxt=p=>p.qty+(p.unit&&p.unit!='pcs'?' '+p.unit:'');
const shortCode=c=>String(c||'').split('-').pop();
const dayN=ms=>Math.floor((Date.now()-ms)/864e5);
const sinceTxt=ms=>{const d=dayN(ms);return d<1?'today':d==1?'1 day ago':d+' days ago'};
const okImg=d=>typeof d=='string'&&/^data:image\/(jpeg|png);base64,[A-Za-z0-9+\/=]+$/.test(d);
const pill=(t,c)=>`<span class="b ${c||''}">${esc(t)}</span>`;
const myPerson=()=>me();
const realPerson=()=>byId(real);
/* The place a bin is: Area > Shelf > Bin */
function trail(locId){const out=[];let l=loc(locId),g=0;while(l&&g++<5){out.unshift(l);l=loc(l.parentId)}return out}
const pathTxt=locId=>{const t=trail(locId);return t.length?t.map(l=>l.name).join(' > '):'No location yet'};
/* Everyone who has a part out: [{partId, part, id, who, qty, since}] */
function outRows(){const rows=[];parts.forEach(p=>Object.entries(p.out||{}).forEach(([id,e])=>{if(e&&e.qty>0)rows.push({part:p,id,who:(byId(id)||{}).n||e.who||'Someone',qty:e.qty,since:e.since||0})}));return rows.sort((a,b)=>a.since-b.since)}
const isOver=r=>dayN(r.since)>=ui.od;
function nextCode(kind,parent){
  const taken=new Set(locs.map(l=>l.code));
  const base=kind=='area'?'A':(loc(parent)||{}).code+(kind=='shelf'?'-S':'-B');
  for(let n=1;n<1000;n++){const c=base+(kind=='bin'&&n<10?'0'+n:n);if(!taken.has(c))return c}
  return base+Date.now()}

/* ---------- loading the data ---------- */
function ensure(){
  if(started||!db||screen!='app'||!real||!realPerson())return;
  started=true;const e=x=>console.error(x),R=realPerson();
  unsub.push(onSnapshot(collection(db,'invLocations'),q=>{locs=q.docs.map(d=>({id:d.id,...d.data()}));ready.l=true;changed()},e));
  unsub.push(onSnapshot(collection(db,'invParts'),q=>{parts=q.docs.map(d=>({id:d.id,...d.data()}));ready.p=true;changed()},e));
  if(edt(R))unsub.push(onSnapshot(query(collection(db,'invLog'),orderBy('t','desc'),limit(300)),q=>{logs=q.docs.map(d=>({id:d.id,...d.data()}));changed()},e));
  unsub.push(reset)}
/* Runs when the person signs out: forget everything and leave kiosk mode. */
function reset(){started=false;parts=[];locs=[];logs=[];ready.l=ready.p=false;kiosk=false;kst='welcome';kUser=null;kOff=false;kErr='';kBusy=false;kU='';Object.assign(ui,{sec:'find',q:'',cat:'',low:false,taken:false,n:1,note:'',loc:'',ci:'',pinFor:'',stack:[]});stopCam();clearInterval(kTimer);kTimer=0;
  document.body.classList.remove('ivkiosk','ivprinting');const l=$i('ivlayer');if(l)l.remove()}
/* Something changed in the database: redraw what is on screen without wiping what someone is typing. */
function changed(){
  if(tab=='Parts Inventory'||tab=='Directors view'){draw();const r=$i('iv-results');if(r)r.innerHTML=resultsHtml()}
  drawLayer(true)}
function photo(id){if(!id)return '';if(id in photos)return photos[id];
  if(!photoAsked[id]){photoAsked[id]=1;getDoc(doc(db,'invPhotos',id)).then(s=>{photos[id]=s.exists()&&okImg(s.data().d)?s.data().d:'';changed()}).catch(()=>{photos[id]=''})}return ''}
function resizeImage(file,max=900){return new Promise((res,rej)=>{const fr=new FileReader();
  fr.onerror=()=>rej(new Error('Could not read that file.'));
  fr.onload=()=>{const im=new Image();im.onerror=()=>rej(new Error('That file is not a picture this page can read.'));
    im.onload=()=>{const k=Math.min(1,max/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(im.width*k));c.height=Math.max(1,Math.round(im.height*k));
      c.getContext('2d').drawImage(im,0,0,c.width,c.height);let q=.7,d=c.toDataURL('image/jpeg',q);while(d.length>PHOTO_MAX_CHARS&&q>.3){q-=.1;d=c.toDataURL('image/jpeg',q)}
      d.length>PHOTO_MAX_CHARS?rej(new Error('That picture is too big even after shrinking it.')):res(d)};im.src=fr.result};fr.readAsDataURL(file)})}

/* ---------- database writes ---------- */
const nowMs=()=>Date.now();
function logObj(o,actor){const A=actor||myPerson(),R=realPerson();return{t:nowMs(),who:A.n,whoId:A.id,by:R.n,type:'edit',partId:'',partName:'',delta:0,qtyAfter:0,locCode:'',note:'',...o}}
/* The same change, said in one sentence for the hub's History page (the hub's own ev() writes it; syncOut() saves it). */
function describe(l){
  const n=l.partName||'a part',c=l.locCode?' ('+l.locCode+')':'',w=l.who||'Someone',q=Math.abs(l.delta||0),was=(+l.qtyAfter||0)-(+l.delta||0),note=l.note||'';
  switch(l.type){
    case'take':return w+' took '+q+' x '+n+c;
    case'return':return w+' returned '+q+' x '+n+c;
    case'count':return l.partId?w+' counted '+n+c+': '+l.qtyAfter+' (was '+was+')':w+' marked bin '+n+c+' as counted';
    case'adjust':return w+' fixed the count of '+n+c+' to '+l.qtyAfter+' (was '+was+')'+(note?': '+note:'');
    case'add':return w+' added '+n+c+', '+l.qtyAfter+' on hand';
    case'edit':return w+' edited '+n+c+(note?': '+note:'');
    case'move':return w+' moved '+n+': '+note;
    case'delete':return w+' deleted '+n+c+' ('+q+' were on hand)';
    case'clear':return w+' removed a Taken entry for '+n+c+': '+note.replace('Removed from the Taken list: ','');
    default:return w+': '+note+' - '+n+c}}
function hist(l){
  try{if(typeof ev=='function'){ev(('Parts Inventory: '+describe(l)).replace(/[<>]/g,'').slice(0,380),null);syncOut()}}
  catch(e){console.error('History entry failed',e)}}
const logLine=async(o,actor)=>{const l=logObj(o,actor);await setDoc(doc(db,'invLog',uidn()),l);hist(l)};
const codeOf=p=>(loc(p.locId)||{}).code||'';
/* The rule for who a returned part belongs to: the returner's own entry first, then the oldest of anyone else's. */
function applyTR(p,kind,n,actor){
  let qty=+p.qty||0;const out=JSON.parse(JSON.stringify(p.out||{}));
  if(!(n>=1))throw new Error('Choose how many.');
  if(kind=='take'){
    if(n>qty)throw new Error(qty?'Only '+qty+' on the shelf.':'None on the shelf.');
    qty-=n;
    if(p.returnable){const e=out[actor.id];if(e)e.qty+=n;else out[actor.id]={who:actor.n,qty:n,since:nowMs()}}}
  else{
    qty+=n;
    if(p.returnable){let left=n;
      Object.keys(out).sort((a,b)=>((b==actor.id)-(a==actor.id))||(out[a].since-out[b].since)).forEach(id=>{const r=Math.min(left,out[id].qty);out[id].qty-=r;left-=r;if(out[id].qty<=0)delete out[id]})}}
  return{qty,out}}
/* One transaction: read the part, change it, write the log line. */
async function partTx(partId,fn){
  let res,line;
  await runTransaction(db,async tx=>{
    const ref=doc(db,'invParts',partId),s=await tx.get(ref);
    if(!s.exists())throw new Error('That part was removed.');
    const p={id:partId,...s.data()},o=fn(p);
    tx.update(ref,{...o.patch,updatedAt:nowMs()});
    line=logObj({partId,partName:p.name,locCode:codeOf(p),...o.log},o.actor);tx.set(doc(db,'invLog',uidn()),line);
    res=o});
  hist(line);
  return res}
const takeReturn=(partId,kind,n,actor,note)=>partTx(partId,p=>{const r=applyTR(p,kind,n,actor);
  return{actor,patch:{qty:r.qty,out:r.out},log:{type:kind,delta:kind=='take'?-n:n,qtyAfter:r.qty,note:note||''}}});
const setCount=(partId,to,type,note)=>partTx(partId,p=>({patch:{qty:to},log:{type,delta:to-p.qty,qtyAfter:to,note:note||''}}));
const clearOut=(partId,uid)=>partTx(partId,p=>{const out={...(p.out||{})},e=out[uid];delete out[uid];
  return{patch:{out},log:{type:'clear',delta:0,qtyAfter:p.qty,note:'Removed from the Taken list: '+((e&&e.who)||'someone')+' x'+((e&&e.qty)||0)}}});
async function savePart(id,f){
  const base={name:f.name,cat:f.cat,vendor:f.vendor,partNo:f.partNo,unit:f.unit,note:f.note,locId:f.locId,minQty:f.minQty,returnable:f.returnable,updatedAt:nowMs()};
  if(id){const old=part(id);await updateDoc(doc(db,'invParts',id),base);
    await logLine({type:old&&old.locId!=f.locId?'move':'edit',partId:id,partName:f.name,locCode:codeOf(f),qtyAfter:old?old.qty:0,note:old&&old.locId!=f.locId?'Moved from '+codeOf(old)+' to '+codeOf(f):''});return id}
  const nid=uidn();await setDoc(doc(db,'invParts',nid),{...base,qty:f.qty,hasPhoto:false,out:{}});
  await logLine({type:'add',partId:nid,partName:f.name,delta:f.qty,qtyAfter:f.qty,locCode:codeOf(f)});return nid}
async function savePhoto(coll,id,file){
  const isLoc=coll=='invLocations',o=isLoc?loc(id):part(id),had=!!(o&&o.hasPhoto),d=await resizeImage(file);
  await setDoc(doc(db,'invPhotos',id),{d,at:nowMs()});await updateDoc(doc(db,coll,id),{hasPhoto:true});photos[id]=d;
  if(o)await logLine(isLoc?{type:'loc',partName:o.name,locCode:o.code,note:(had?'Replaced':'Added')+' the photo'}:{type:'edit',partId:id,partName:o.name,locCode:codeOf(o),qtyAfter:+o.qty||0,note:(had?'Replaced':'Added')+' the photo'})}
async function removePart(p){await deleteDoc(doc(db,'invParts',p.id));if(p.hasPhoto)deleteDoc(doc(db,'invPhotos',p.id)).catch(()=>{});await logLine({type:'delete',partId:p.id,partName:p.name,delta:-p.qty,qtyAfter:0,locCode:codeOf(p)})}
async function saveLoc(id,f){
  if(id){await updateDoc(doc(db,'invLocations',id),{name:f.name,note:f.note});await logLine({type:'loc',partName:f.name,locCode:(loc(id)||{}).code||'',note:'Edited'});return id}
  const nid=uidn(),code=nextCode(f.kind,f.parentId);
  await setDoc(doc(db,'invLocations',nid),{kind:f.kind,parentId:f.parentId||'',code,name:f.name,note:f.note,hasPhoto:false,printedAt:0,verifiedAt:0});
  await logLine({type:'loc',partName:f.name,locCode:code,note:'Created '+f.kind});return nid}
async function removeLoc(l){await deleteDoc(doc(db,'invLocations',l.id));if(l.hasPhoto)deleteDoc(doc(db,'invPhotos',l.id)).catch(()=>{});await logLine({type:'loc',partName:l.name,locCode:l.code,note:'Deleted'})}

/* ---------- search and the little pieces of HTML ---------- */
function search(){
  const toks=ui.q.toLowerCase().split(/\s+/).filter(Boolean);
  return parts.filter(p=>{
    if(ui.low&&!lowOf(p))return false;
    if(ui.taken&&!Object.values(p.out||{}).some(e=>e&&e.qty>0))return false;
    if(ui.cat&&p.cat!=ui.cat)return false;
    if(!toks.length)return true;
    const hay=[p.name,p.partNo,p.vendor,p.cat,p.note,codeOf(p),pathTxt(p.locId)].join(' ').toLowerCase();
    return toks.every(t=>hay.includes(t))}).sort((a,b)=>a.name.localeCompare(b.name))}
const outQty=p=>Object.values(p.out||{}).reduce((a,e)=>a+((e&&e.qty)||0),0);
const resultRow=p=>`<button type="button" class="ivrow" data-iv="open" data-ivid="${p.id}"><span class="ivmain"><b>${esc(p.name)}</b>${lowOf(p)?' '+pill('Low','s-blocked'):''}${outQty(p)?' '+pill(outQty(p)+' out','s-progress'):''}<br><span class="mut">${esc(pathTxt(p.locId))}${codeOf(p)?' ('+esc(codeOf(p))+')':''}${p.vendor?' · '+esc(p.vendor):''}</span></span><span class="ivqty"><b>${esc(String(p.qty))}</b><small>${esc(p.unit&&p.unit!='pcs'?p.unit:'on shelf')}</small></span></button>`;
function resultsHtml(){
  if(!loaded())return '<p class="mut">Loading...</p>';
  if(!parts.length)return `<p class="mut">${edt(me())?'No parts yet. Add the first one with "Add part", or use Count-in to walk a shelf.':'No parts have been added yet.'}</p>`;
  const l=search();
  if(!l.length)return '<p class="mut">Nothing matches. Try fewer words, or the code printed on the bin label.</p>';
  return l.slice(0,FIND_LIMIT).map(resultRow).join('')+(l.length>FIND_LIMIT?`<p class="mut">Showing the first ${FIND_LIMIT} of ${l.length}. Type more to narrow it down.</p>`:'')}
function takenTable(rows,withClear){
  return `<div class="tw"><table><tr><th>Part</th><th>Qty</th><th>Taken by</th><th>Since</th><th>Goes back to</th>${withClear?'<th></th>':''}</tr>${rows.map(r=>`<tr><td><button class="lnk" data-iv="open" data-ivid="${r.part.id}">${esc(r.part.name)}</button></td><td>${r.qty}</td><td>${esc(r.who)}</td><td>${sinceTxt(r.since)}${isOver(r)?' '+pill('Overdue','s-blocked'):''}</td><td>${esc(pathTxt(r.part.locId))} <span class="mut">${esc(codeOf(r.part))}</span></td>${withClear?`<td><button data-iv="clearout" data-ivid="${r.part.id}" data-ivx="${esc(r.id)}">Remove</button></td>`:''}</tr>`).join('')}</table></div>`}
/* The shelf photo with a pin on every bin. hi = the bin to light up, placing = pins can be dropped by tapping the photo. */
function mapHtml(shelf,hi,placing){
  if(!shelf||!shelf.hasPhoto)return '';
  const img=photo(shelf.id);if(!img)return '<p class="mut">Loading the shelf photo...</p>';
  const pins=kids(shelf.id,'bin').filter(b=>b.pin).map(b=>`<button type="button" class="ivpin ${b.id==hi?'hi':hi?'dim':''}" style="left:${+b.pin.x}%;top:${+b.pin.y}%" data-iv="bin" data-ivid="${b.id}" title="${esc(b.name)}">${esc(shortCode(b.code))}</button>`).join('');
  return `<div class="ivphoto ${placing?'placing':''}" ${placing?`data-iv="pinat" data-ivid="${shelf.id}"`:''}><img src="${img}" alt="Photo of ${esc(shelf.name)}">${pins}</div>`}
function loaded(){return ready.l&&ready.p}

/* ---------- the page ---------- */
function sections(m){
  if(kiosk)return[['find','Find'],['taken','Taken now'],['locs','Locations'],['low','Low stock']];
  const s=[['find','Find'],['taken','Taken now'],['locs','Locations']];
  if(edt(m))s.push(['count','Count-in']);
  s.push(['low','Low stock']);
  if(mgr(m))s.push(['labels','Labels']);
  if(edt(m))s.push(['log','Log']);
  return s}
function view(){
  ensure();
  if(kiosk&&kst=='welcome')return `<h2>Parts Inventory</h2><div class="iv ivfull ivwel">${welcomeHtml()}</div>`;
  const m=me(),secs=sections(m);
  if(!secs.some(s=>s[0]==ui.sec))ui.sec='find';
  const nOut=outRows().length,body={find:vFind,taken:vTaken,locs:vLocs,count:vCount,low:vLow,labels:vLabels,log:vLog}[ui.sec]();
  return `<h2>Parts Inventory</h2><div class="iv${kiosk?' ivfull':''}">${kiosk?kioskBar():''}<div class="seg ivnav">${secs.map(([k,l])=>`<button class="${ui.sec==k?'sel':''}" data-iv="sec" data-ivx="${k}">${l}${k=='taken'&&nOut?' ('+nOut+')':''}</button>`).join('')}</div>${body}</div>`}
function vFind(){
  const m=me(),cats=[...new Set(parts.map(p=>p.cat).filter(Boolean))].sort();
  const chip=(l,x,on)=>`<button class="ivchip ${on?'sel':''}" data-iv="chip" data-ivx="${esc(x)}" aria-pressed="${on}">${esc(l)}</button>`;
  return `<section><div class="row"><input id="iv-q" type="search" class="ivsearch" placeholder="Search: name, size, vendor, part number or bin code" value="${esc(ui.q)}" autocomplete="off" maxlength="80"><button data-iv="scan">Scan a label</button>${edt(m)&&!kiosk?'<button class="sel" data-iv="partnew">Add part</button>':''}</div>
  <div class="ivchips">${chip('All','',!ui.low&&!ui.taken&&!ui.cat)}${chip('Low stock','low',ui.low)}${chip('Taken now','taken',ui.taken)}${cats.map(c=>chip(c,'cat:'+c,ui.cat==c)).join('')}</div>
  <div id="iv-results">${resultsHtml()}</div></section>`}
function vTaken(){
  const rows=outRows(),over=rows.filter(isOver).length;
  return `<section><h3>Taken now <span class="mut">(${rows.length})</span></h3><p class="mut">${rows.length?rows.length+' thing'+(rows.length==1?'':'s')+' out'+(over?', '+over+' overdue':''):'Nothing is out right now'}. Only parts that need to come back are listed. When someone returns a part, it comes off this list.</p><p><label>Mark as overdue after <input type="number" min="1" max="365" value="${ui.od}" data-ivod style="width:80px"> day(s)</label></p>${rows.length?takenTable(rows,edt(me())&&!kiosk):'<p class="mut">All parts that come back are on their shelves.</p>'}</section>`}
function vLow(){
  const l=parts.filter(lowOf).sort((a,b)=>a.name.localeCompare(b.name)),m=me();
  return `<section><h3>Low stock <span class="mut">(${l.length})</span></h3><p class="mut">Parts at or below their reorder level. Set the level when you edit a part.</p>${l.length?l.map(p=>`<div class="row"><div><button class="lnk" data-iv="open" data-ivid="${p.id}"><b>${esc(p.name)}</b></button><br><span class="mut">${esc(pathTxt(p.locId))} · ${qtyTxt(p)} left, reorder at ${p.minQty}${p.vendor?' · '+esc(p.vendor):''}</span></div>${m.r!='mentor'&&!kiosk?`<button data-iv="req" data-ivid="${p.id}">Start a parts request</button>`:''}</div>`).join('')+(kiosk?'':'<p><button data-iv="lowcopy">Copy this list</button></p>'):'<p class="mut">Everything is above its reorder level.</p>'}</section>`}

/* ----- locations ----- */
function vLocs(){
  const m=me(),here=loc(ui.loc)||null;
  if(ui.loc&&!here)ui.loc='';
  const crumbs=trail(ui.loc),canM=mgr(m)&&!kiosk;
  const nav=`<div class="row ivcrumbs"><div><button class="lnk" data-iv="loc" data-ivid="">All areas</button>${crumbs.map(c=>' &gt; <button class="lnk" data-iv="loc" data-ivid="'+c.id+'">'+esc(c.name)+'</button>').join('')}</div>${canM&&(!here||here.kind!='shelf'&&!ui.pinFor)?`<button data-iv="locnew" data-ivx="${!here?'area':here.kind=='area'?'shelf':'bin'}" data-ivid="${here?here.id:''}">Add ${!here?'an area':here.kind=='area'?'a shelf':'a bin'}</button>`:''}</div>`;
  const row=l=>{const n=l.kind=='bin'?partsIn(l.id).length+' part type'+(partsIn(l.id).length==1?'':'s'):kids(l.id).length+(l.kind=='area'?' shelf':' bin')+(kids(l.id).length==1?'':l.kind=='area'?'ves':'s');
    return `<button type="button" class="ivrow" data-iv="${l.kind=='bin'?'bin':'loc'}" data-ivid="${l.id}"><span class="ivmain"><b>${esc(l.name)}</b> <span class="mut">${esc(l.code)}</span><br><span class="mut">${n}${l.kind=='bin'?(l.verifiedAt?' · counted '+sinceTxt(l.verifiedAt):' · not counted yet'):''}</span></span></button>`};
  if(!here)return `<section>${nav}${loaded()?(kids('','area').length?kids('','area').map(row).join(''):`<p class="mut">${canM?'No areas yet. An area is a room or a big cabinet, like "Parts room". Add one to start.':'No areas have been set up yet.'}</p>`):'<p class="mut">Loading...</p>'}</section>`;
  const info=`<p class="mut">${esc(here.code)}${here.note?' · '+esc(here.note):''}</p>`,edit=canM?`<p><button data-iv="locedit" data-ivid="${here.id}">Rename or edit</button> <button data-iv="locdel" data-ivid="${here.id}">Delete</button></p>`:'';
  if(here.kind=='area')return `<section>${nav}${info}${edit}${kids(here.id).length?kids(here.id).map(row).join(''):'<p class="mut">No shelves in this area yet.</p>'}</section>`;
  /* a shelf: its photo with the bins pinned on it */
  const bins=kids(here.id,'bin'),pf=canM?`<label class="ivfile ivbtn"><input type="file" accept="image/*" data-ivfile="loc" data-ivid="${here.id}"> ${here.hasPhoto?'Replace the shelf photo':'Add a shelf photo'}</label>`:'';
  const placing=ui.pinFor&&bins.some(b=>b.id==ui.pinFor);
  return `<section>${nav}${info}${edit}<div class="row" style="justify-content:flex-start">${pf}${canM?`<button data-iv="locnew" data-ivx="bin" data-ivid="${here.id}">Add a bin</button>`:''}</div>
  ${placing?`<div class="dbmsg ok">Tap the photo where <b>${esc((loc(ui.pinFor)||{}).name||'the bin')}</b> is. <button data-iv="pinoff">Done</button></div>`:''}${mapHtml(here,'',placing)}
  ${bins.length?bins.map(b=>`<div class="ivbinrow"><button type="button" class="ivrow" data-iv="bin" data-ivid="${b.id}"><span class="ivmain"><b>${esc(b.name)}</b> <span class="mut">${esc(b.code)}</span><br><span class="mut">${partsIn(b.id).length} part type${partsIn(b.id).length==1?'':'s'}${b.pin?'':' · no pin on the photo yet'}</span></span></button>${canM&&here.hasPhoto?`<button data-iv="pinon" data-ivid="${b.id}">${b.pin?'Move pin':'Place pin'}</button>`:''}</div>`).join(''):'<p class="mut">No bins on this shelf yet.</p>'}</section>`}

/* ----- count-in: walk the shelf, one bin at a time ----- */
function binList(){return locs.filter(l=>l.kind=='bin').sort((a,b)=>((a.verifiedAt||0)-(b.verifiedAt||0))||byCode(a,b))}
function vCount(){
  const b=loc(ui.ci);
  if(!b){const l=binList();return `<section><h3>Count-in</h3><p class="mut">Pick a bin, then check what is in it. Bins that were never counted come first.</p>${l.length?l.map(x=>`<button type="button" class="ivrow" data-iv="ci" data-ivid="${x.id}"><span class="ivmain"><b>${esc(x.name)}</b> <span class="mut">${esc(x.code)}</span><br><span class="mut">${esc(pathTxt(x.parentId))} · ${x.verifiedAt?'counted '+sinceTxt(x.verifiedAt):'never counted'}</span></span><span class="ivqty"><b>${partsIn(x.id).length}</b><small>part types</small></span></button>`).join(''):'<p class="mut">There are no bins yet. Add them under Locations.</p>'}</section>`}
  const d=ui.ciDraft,ps=partsIn(b.id).sort((a,c)=>a.name.localeCompare(c.name));
  return `<section><div class="row"><div><h3 style="margin:0">${esc(b.name)} <span class="mut">${esc(b.code)}</span></h3><span class="mut">${esc(pathTxt(b.parentId))}</span></div><button data-iv="ciback">Back to the list</button></div>
  <p class="mut">Check each part. Type the real number and press Save. Add anything that is in the bin but not listed.</p>
  ${ps.map(p=>`<div class="row"><div><b>${esc(p.name)}</b><br><span class="mut">On the list: ${qtyTxt(p)}</span></div><span class="ivset"><input type="number" min="0" id="iv-ci-${p.id}" value="${p.qty}" style="width:90px"><button data-iv="cisave" data-ivid="${p.id}">Save</button></span></div>`).join('')||'<p class="mut">Nothing is listed in this bin yet.</p>'}
  <h3>Add a part to this bin</h3>
  <div class="dbform"><label>Name <input id="iv-qa-name" maxlength="120" placeholder="Example: 1/2 in bearing"></label><label>How many <input id="iv-qa-qty" type="number" min="0" value="1" style="width:90px"></label><label>Unit <select id="iv-qa-unit">${UNITS.map(u=>`<option ${d.unit==u?'selected':''}>${u}</option>`).join('')}</select></label><label>Category <select id="iv-qa-cat">${catOpts(d.cat)}</select></label><label>Vendor <input id="iv-qa-vendor" maxlength="80" value="${esc(d.vendor)}"></label><label>Part number <input id="iv-qa-pn" maxlength="80"></label><label>Reorder when it gets down to <input id="iv-qa-min" type="number" min="0" value="0" style="width:90px"></label><label>Does it need to be returned? <select id="iv-qa-ret"><option value="0" ${d.ret=='0'?'selected':''}>No, it gets used up</option><option value="1" ${d.ret=='1'?'selected':''}>Yes, it comes back</option></select></label><button class="sel" data-iv="ciadd" data-ivid="${b.id}">Add to this bin</button></div>
  <p><button class="sel" data-iv="cidone" data-ivid="${b.id}">Mark this bin counted</button></p></section>`}
const catOpts=sel=>`<option value="">Choose a category</option>`+CATS.map(c=>`<option ${sel==c?'selected':''}>${esc(c)}</option>`).join('');

/* ----- labels (managers) ----- */
function labelList(){const L=ui.lbl;let l=locs.filter(x=>L.kind=='all'||x.kind==L.kind);if(L.unp)l=l.filter(x=>!x.printedAt);if(L.area)l=l.filter(x=>(trail(x.id)[0]||{}).id==L.area);return l.sort(byCode)}
function qrSvg(text){
  const q=window.qrcode(0,'M');q.addData(text);q.make();const n=q.getModuleCount();let d='';
  for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))d+='M'+c+' '+r+'h1v1h-1z';
  return `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR code"><path d="${d}"/></svg>`}
const labelHtml=l=>`<div class="ivlabel ${ui.lbl.size}"><div class="ivqr">${qrSvg(QR_PREFIX+l.code)}</div><div class="ivlt"><b>${esc(l.code)}</b><span>${esc(l.name)}</span><small>${esc(pathTxt(l.parentId))}</small></div></div>`;
function vLabels(){
  const L=ui.lbl,list=labelList();
  if(typeof window.qrcode!='function'){loadQR().then(()=>{if(ui.sec=='labels')draw(1)}).catch(e=>{qrError=e.message;if(ui.sec=='labels')draw(1)});return `<section><h3>Labels</h3><p class="mut">${qrError?esc(qrError):'Loading the label maker...'}</p></section>`}
  const sel=(id,opts,v)=>`<label>${id[1]} <select data-ivlbl="${id[0]}">${opts.map(([k,t])=>`<option value="${esc(k)}" ${String(v)==String(k)?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
  return `<section><h3>Labels</h3><p class="mut">Print a sticker for each area, shelf and bin. The QR code holds the sticker's code, so scanning it opens that bin. A code never changes, even if you rename the bin.</p>
  <div class="dbform">${sel(['kind','Print'],[['bin','Bins'],['shelf','Shelves'],['area','Areas'],['all','Everything']],L.kind)}${sel(['area','In'],[['','All areas'],...kids('','area').map(a=>[a.id,a.name+' ('+a.code+')'])],L.area)}${sel(['size','Size'],[['sm','Small, 2 x 1 in'],['lg','Large, 3 x 2 in']],L.size)}<label><input type="checkbox" data-ivlbl="unp" ${L.unp?'checked':''}> Only stickers not printed yet</label></div>
  <p><button class="sel" data-iv="lblprint" ${list.length?'':'disabled'}>Print ${list.length} label${list.length==1?'':'s'}</button> <button data-iv="lblmark" ${list.length?'':'disabled'}>Mark these as printed</button></p>
  <p class="mut">After printing, press "Mark these as printed" so they drop off this list next time.</p>
  <div class="ivlabels">${list.slice(0,24).map(labelHtml).join('')||'<p class="mut">No labels match.</p>'}</div>${list.length>24?`<p class="mut">Showing the first 24 of ${list.length}. All of them are printed.</p>`:''}</section>`}

/* ----- log (leads and above) ----- */
const LOGT={take:'Took',return:'Returned',add:'Added',edit:'Edited',move:'Moved',delete:'Deleted',count:'Counted',adjust:'Fixed count',clear:'Removed from Taken',loc:'Location'};
function logRows(){const q=ui.logQ.toLowerCase();return logs.filter(e=>!q||[e.who,e.by,e.partName,e.locCode,e.note,LOGT[e.type]].join(' ').toLowerCase().includes(q))}
function vLog(){
  const l=logRows();
  return `<section><h3>Log <span class="mut">(newest 300)</span></h3><p class="mut">Every take, return, count and change. Nothing here can be edited or deleted.</p><div class="row"><input id="iv-lf" type="search" class="ivsearch" placeholder="Filter: name, part, code" value="${esc(ui.logQ)}"><button data-iv="logcsv">Download log</button><button data-iv="partscsv">Download parts list</button><button data-iv="logcopy">Copy log</button></div>
  <div class="tw"><table><tr><th>When</th><th>Who</th><th>What</th><th>Part</th><th>Change</th><th>Now</th><th>Bin</th><th>Note</th></tr>${l.slice(0,200).map(e=>`<tr><td>${esc(when(e.t))}</td><td>${esc(e.who)}${e.by&&e.by!=e.who?' <span class="mut">(by '+esc(e.by)+')</span>':''}</td><td>${esc(LOGT[e.type]||e.type)}</td><td>${esc(e.partName)}</td><td>${e.delta?(e.delta>0?'+':'')+e.delta:''}</td><td>${e.type=='loc'?'':e.qtyAfter}</td><td>${esc(e.locCode)}</td><td>${esc(e.note)}</td></tr>`).join('')||'<tr><td colspan="8" class="mut">Nothing yet.</td></tr>'}</table></div></section>`}
function logCsvText(){return csv([['When','Who','Recorded by','What','Part','Change','Count after','Bin','Note'],...logRows().map(e=>[new Date(e.t).toLocaleString(),e.who,e.by,LOGT[e.type]||e.type,e.partName,e.delta,e.qtyAfter,e.locCode,e.note])])}
function partsCsvText(){return csv([['Name','Category','Vendor','Part number','On shelf','Unit','Reorder at','Needs return','Taken now','Bin code','Location','Note'],...parts.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(p=>[p.name,p.cat,p.vendor,p.partNo,p.qty,p.unit,p.minQty,p.returnable?'yes':'no',outQty(p),codeOf(p),pathTxt(p.locId),p.note])])}
const csv=rows=>rows.map(r=>r.map(c=>{c=String(c==null?'':c);return /[",\r\n]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c}).join(',')).join('\r\n');
function download(name,text){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/csv'}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},400)}
async function copyText(t,ok){try{await navigator.clipboard.writeText(t);toast(ok||'Copied.')}catch(e){toast('Copying is not allowed here. Use the download button instead.',1)}}
const ready={l:false,p:false};
let qrError='';
const loadScript=(url,test)=>new Promise((res,rej)=>{if(test())return res();const s=document.createElement('script');s.src=url;s.onload=()=>test()?res():rej(new Error('A needed library did not start.'));s.onerror=()=>rej(new Error('Could not load a needed library. Check the internet connection.'));document.head.appendChild(s)});
const loadQR=()=>loadScript('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js',()=>typeof window.qrcode=='function');
const loadJsQR=()=>loadScript('https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js',()=>typeof window.jsQR=='function');

/* ---------- pop-up sheets (they sit above the page and keep their place when the page redraws) ---------- */
const head=(t,sub)=>`<div class="ivhead"><div><h3>${t}</h3>${sub?`<div class="mut">${sub}</div>`:''}</div><button data-iv="close" aria-label="Close">Close</button></div>`;
const gone=()=>head('Not found')+'<p>That was removed.</p>';
const partPhoto=p=>{const im=p.hasPhoto?photo(p.id):'';return im?`<img class="ivpartimg" src="${im}" alt="${esc(p.name)}">`:''};
function sheetPart(s){
  const p=part(s.id);if(!p)return gone();
  const m=me(),bin=loc(p.locId),shelf=bin&&loc(bin.parentId);
  const rows=Object.entries(p.out||{}).filter(([,e])=>e&&e.qty>0).map(([id,e])=>({id,who:(byId(id)||{}).n||e.who||'Someone',qty:e.qty,since:e.since||0}));
  return head(esc(p.name),esc(pathTxt(p.locId))+(bin?' ('+esc(bin.code)+')':''))
  +mapHtml(shelf,bin&&bin.id)+partPhoto(p)
  +`<div class="ivcount"><b>${p.qty}</b> ${esc(p.unit&&p.unit!='pcs'?p.unit:'on the shelf')}${lowOf(p)?' '+pill('Low, reorder at '+p.minQty,'s-blocked'):''}</div>`
  +([p.cat,p.vendor,p.partNo].some(Boolean)?`<p class="mut">${[p.cat,p.vendor,p.partNo].filter(Boolean).map(esc).join(' · ')}</p>`:'')+(p.note?`<p>${esc(p.note)}</p>`:'')
  +(kiosk&&kst!='user'?`<div class="ivtake"><p>Want to take or return this? Log in first.</p><div class="row"><button class="sel ivbig" data-iv="kwelcome">Log in to take or return</button></div></div>`:`<div class="ivtake"><div class="ivstep"><button data-iv="nminus" aria-label="One fewer">-</button><b id="iv-n">${ui.n}</b><button data-iv="nplus" aria-label="One more">+</button></div><div class="ivquick">${[1,2,5,10].map(n=>`<button data-iv="nset" data-ivx="${n}">${n}</button>`).join('')}</div>
  <input id="iv-note" maxlength="100" placeholder="What is it for? (optional)" value="${esc(ui.note)}">
  <div class="row"><button class="sel" data-iv="take" ${p.qty?'':'disabled'}>Take ${ui.n}</button><button data-iv="ret">Return ${ui.n}</button></div>
  <p class="mut">${p.returnable?'This one comes back. Your name stays on the Taken list until you return it.':'This one gets used up. Taking it just lowers the count.'}</p></div>`)
  +(p.returnable?`<h3>Taken right now</h3>${rows.length?rows.map(r=>`<div class="row"><div><b>${esc(r.who)}</b> has ${r.qty}<br><span class="mut">${sinceTxt(r.since)}${dayN(r.since)>=ui.od?' · overdue':''}</span></div>${edt(m)&&!kiosk?`<button data-iv="clearout" data-ivid="${p.id}" data-ivx="${esc(r.id)}">Remove</button>`:''}</div>`).join(''):'<p class="mut">Nobody has any right now.</p>'}`:'')
  +(edt(m)&&!kiosk?`<div class="row" style="justify-content:flex-start"><button data-iv="partedit" data-ivid="${p.id}">Edit</button><button data-iv="adj" data-ivid="${p.id}">Fix the count</button>${mgr(m)?`<button data-iv="partdel" data-ivid="${p.id}">Delete</button>`:''}</div>`:'')}
function sheetBin(s){
  const b=loc(s.id);if(!b)return gone();
  const m=me(),ps=partsIn(b.id).sort((a,c)=>a.name.localeCompare(c.name));
  return head(esc(b.name)+' <span class="mut">'+esc(b.code)+'</span>',esc(pathTxt(b.parentId)))+mapHtml(loc(b.parentId),b.id)+(b.note?`<p>${esc(b.note)}</p>`:'')
  +(ps.length?ps.map(resultRow).join(''):'<p class="mut">Nothing is listed in this bin yet.</p>')
  +(edt(m)&&!kiosk?`<p><button class="sel" data-iv="partnew" data-ivid="${b.id}">Add a part here</button> <button data-iv="ci" data-ivid="${b.id}">Count this bin</button></p>`:'')}
function sheetPartForm(s){
  const p=s.id?part(s.id):null,bins=binList().sort(byCode);
  if(s.id&&!p)return gone();
  if(!bins.length)return head(p?'Edit part':'Add a part')+'<p>There are no bins yet. Add an area, a shelf and a bin under Locations first.</p>';
  const v=p||{name:'',cat:'',vendor:'',partNo:'',unit:'pcs',note:'',locId:s.locId||'',qty:1,minQty:0,returnable:false};
  return head(p?'Edit part':'Add a part')+`<div class="dbform"><label>Name <input id="iv-f-name" maxlength="120" value="${esc(v.name)}" autofocus></label>
  <label>Bin <select id="iv-f-loc"><option value="">Choose a bin</option>${bins.map(b=>`<option value="${b.id}" ${v.locId==b.id?'selected':''}>${esc(pathTxt(b.parentId))} > ${esc(b.name)} (${esc(b.code)})</option>`).join('')}</select></label>
  ${p?'':`<label>How many <input id="iv-f-qty" type="number" min="0" value="${v.qty}" style="width:90px"></label>`}
  <label>Unit <select id="iv-f-unit">${UNITS.map(u=>`<option ${v.unit==u?'selected':''}>${u}</option>`).join('')}</select></label>
  <label>Category <select id="iv-f-cat">${catOpts(v.cat)}</select></label><label>Vendor <input id="iv-f-vendor" maxlength="80" value="${esc(v.vendor)}"></label><label>Part number <input id="iv-f-pn" maxlength="80" value="${esc(v.partNo)}"></label>
  <label>Reorder when it gets down to <input id="iv-f-min" type="number" min="0" value="${v.minQty}" style="width:90px"></label>
  <label>Does it need to be returned? <select id="iv-f-ret"><option value="0" ${v.returnable?'':'selected'}>No, it gets used up</option><option value="1" ${v.returnable?'selected':''}>Yes, it comes back</option></select></label>
  <label>Notes <input id="iv-f-note" maxlength="300" value="${esc(v.note)}"></label></div>
  ${p?`<p><label class="ivfile ivbtn"><input type="file" accept="image/*" data-ivfile="part" data-ivid="${p.id}"> ${p.hasPhoto?'Replace the photo':'Add a photo'}</label></p>`:''}
  <p><button class="sel" data-iv="partsave" data-ivid="${p?p.id:''}">${p?'Save':'Add part'}</button> <button data-iv="close">Cancel</button></p>`}
function sheetLocForm(s){
  const l=s.id?loc(s.id):null;if(s.id&&!l)return gone();
  const kind=l?l.kind:s.kind,ex={area:'Parts room',shelf:'Shelf 2',bin:'NEO motors'}[kind];
  return head((l?'Edit ':'Add ')+(kind=='area'?'an area':kind=='shelf'?'a shelf':'a bin'))+`<div class="dbform"><label>Name <input id="iv-l-name" maxlength="80" value="${esc(l?l.name:'')}" placeholder="Example: ${esc(ex)}" autofocus></label><label>Note <input id="iv-l-note" maxlength="300" value="${esc(l?l.note:'')}" placeholder="Optional"></label></div><p><button class="sel" data-iv="locsave">${l?'Save':'Add'}</button> <button data-iv="close">Cancel</button></p>${l?`<p class="mut">The sticker code ${esc(l.code)} never changes, even if you rename this.</p>`:''}`}
function sheetAdjust(s){
  const p=part(s.id);if(!p)return gone();
  return head('Fix the count',esc(p.name))+`<p class="mut">The list says ${qtyTxt(p)}. Type the real number you counted.</p><div class="dbform"><label>Real count <input id="iv-a-qty" type="number" min="0" value="${p.qty}" style="width:100px" autofocus></label><label>Why (optional) <input id="iv-a-note" maxlength="100"></label></div><p><button class="sel" data-iv="adjsave" data-ivid="${p.id}">Save count</button> <button data-iv="close">Cancel</button></p>`}
const sheetId=s=>head('Who is this?','Enter your own username and PIN. The part is recorded under your name.')+`<div class="dbform"><label>Username <input id="iv-u" value="${esc(s.u||'')}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="40" autofocus></label><label>PIN <input id="iv-p" class="pin" type="password" autocomplete="off" maxlength="64"></label></div>${s.err?`<p class="sierr" role="alert">${esc(s.err)}</p>`:''}<p><button class="sel" data-iv="idgo" ${s.busy?'disabled':''}>${s.busy?'Checking...':'Continue'}</button> <button data-iv="close">Cancel</button></p>`;
const sheetScan=s=>head('Scan a label','Point the camera at the QR code on a bin or shelf.')+`<div class="ivvideo"><video id="iv-video" playsinline muted></video></div><p class="mut" id="iv-scanmsg">${esc(s.msg||'Starting the camera...')}</p><div class="dbform"><label>Or type the code from the sticker <input id="iv-code" maxlength="30" autocapitalize="characters" placeholder="Example: A1-S2-B03"></label><button class="sel" data-iv="codego">Open</button></div>`;
const sheetConfirm=s=>head(esc(s.title))+`<p>${esc(s.text)}</p><p><button class="sel" data-iv="confirmyes">${esc(s.yes||'Yes')}</button> <button data-iv="close">Cancel</button></p>`;
const sheetKexit=s=>head('You were told to ignore it.','Turn back now. Only type the PIN if you already know it.')+`<div class="dbform"><label>PIN <input id="iv-kp" class="pin" type="password" autocomplete="off" maxlength="64" autofocus></label></div>${s.err?`<p class="sierr" role="alert">${esc(s.err)}</p>`:''}<p><button class="sel" data-iv="kexitgo" ${s.busy?'disabled':''}>${s.busy?'Checking...':'Leave kiosk mode'}</button> <button data-iv="close">Cancel</button></p>`;
const SHEETS={part:sheetPart,bin:sheetBin,partform:sheetPartForm,locform:sheetLocForm,adjust:sheetAdjust,id:sheetId,scan:sheetScan,confirm:sheetConfirm,kexit:sheetKexit};
function drawLayer(soft){
  const top=ui.stack[ui.stack.length-1];let layer=$i('ivlayer');
  if(!top){if(layer)layer.remove();document.body.classList.remove('ivsheetopen');return}
  if(soft&&layer){const a=document.activeElement;if(top.t=='scan'||top.t=='id'||top.t=='kexit'||(layer.contains(a)&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)))return}
  const sc=layer&&layer.querySelector('.ivsheet')?layer.querySelector('.ivsheet').scrollTop:0;
  if(!layer){layer=document.createElement('div');layer.id='ivlayer';document.body.appendChild(layer)}
  layer.innerHTML=`<div class="ivback" data-ivback><div class="ivsheet" role="dialog" aria-modal="true">${SHEETS[top.t](top)}</div></div>`;
  document.body.classList.add('ivsheetopen');
  const sh=layer.querySelector('.ivsheet');if(sh&&soft)sh.scrollTop=sc;
  if(!soft){const f=layer.querySelector('[autofocus]');if(f)f.focus()}}
function push(s){ui.stack.push(s);drawLayer()}
function pop(){const s=ui.stack.pop();if(s&&s.t=='scan')stopCam();drawLayer();draw(1)}
function closeAll(){stopCam();ui.stack=[];drawLayer();draw(1)}
function toast(t,err){let e=$i('ivtoast');if(!e){e=document.createElement('div');e.id='ivtoast';e.setAttribute('role','status');document.body.appendChild(e)}
  e.textContent=t;e.className=err?'err show':'show';clearTimeout(toastT);toastT=setTimeout(()=>e.classList.remove('show'),err?5000:3000)}
const fail=e=>toast(friendly(e),1);
const confirmThen=(title,text,yes,run)=>push({t:'confirm',title,text,yes,run});

/* ---------- identity at the kiosk: the same username and PIN as the hub, checked by Google's sign-in service ---------- */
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
/* In the kiosk a take/return needs a verified person. Everywhere else it is the signed-in person. */
function withActor(run){if(!kiosk)return run(myPerson());if(kst=='user'&&kUser)return run(kUser);kst='welcome';ui.stack=[];drawLayer();draw(1)}

/* ---------- the actions behind the buttons ---------- */
async function doTR(kind){
  const s=ui.stack[ui.stack.length-1],p=s&&part(s.id);if(!p)return;
  const n=Math.max(1,ui.n),note=ui.note.trim();
  if(kind=='take'&&n>p.qty){toast(p.qty?'Only '+p.qty+' on the shelf.':'None on the shelf.',1);return}
  return withActor(async actor=>{
    try{await takeReturn(p.id,kind,n,actor,note)}catch(e){fail(e);return}
    ui.n=1;ui.note='';
    toast((kiosk?actor.n+': ':'')+(kind=='take'?'Took ':'Returned ')+n+' x '+p.name+'.');
    ui.stack=[];drawLayer();draw(1)})}
function readPartForm(){
  return{name:val('iv-f-name'),locId:val('iv-f-loc'),cat:val('iv-f-cat'),vendor:val('iv-f-vendor'),partNo:val('iv-f-pn'),unit:val('iv-f-unit')||'pcs',note:val('iv-f-note'),
    minQty:Math.max(0,num('iv-f-min')),qty:Math.max(0,num('iv-f-qty')),returnable:val('iv-f-ret')=='1'}}
function checkDup(f,selfId){
  const n=f.name.toLowerCase(),same=parts.filter(p=>p.id!=selfId&&p.name.toLowerCase()==n);
  if(same.some(p=>p.locId==f.locId))return{block:'"'+f.name+'" is already in that bin. Open it and use Fix the count instead.'};
  if(same.length)return{ask:'"'+f.name+'" is also in '+pathTxt(same[0].locId)+'. Add another entry in this bin anyway?'};
  return{}}
async function finishPartSave(id,f){
  const nid=await savePart(id,f);toast(id?'Saved.':'Added '+f.name+'.');
  ui.stack=ui.stack.filter(x=>x.t!='partform');if(!id)ui.stack=[];drawLayer();draw(1)}
const ACT={
  sec(d){ui.sec=d.ivx;ui.stack=[];ui.pinFor='';stopCam();drawLayer();draw(1)},
  chip(d){const x=d.ivx||'';ui.low=x=='low';ui.taken=x=='taken';ui.cat=x.startsWith('cat:')?x.slice(4):'';draw(1)},
  open(d){ui.n=1;ui.note='';push({t:'part',id:d.ivid})},
  bin(d){push({t:'bin',id:d.ivid})},
  close(){pop()},
  goto(d){tab='Parts Inventory';ui.sec=d.ivx||'taken';ui.stack=d.ivid?[{t:'part',id:d.ivid}]:[];ui.n=1;ui.note='';drawLayer();draw(1)},
  nminus(){ui.n=Math.max(1,ui.n-1);drawLayer()},
  nplus(){ui.n=Math.min(9999,ui.n+1);drawLayer()},
  nset(d){ui.n=+d.ivx||1;drawLayer()},
  take(){return doTR('take')},
  ret(){return doTR('return')},
  clearout(d){const p=part(d.ivid),e=p&&p.out&&p.out[d.ivx];if(!p||!e)return;
    confirmThen('Remove from the Taken list?',(e.who||'Someone')+' has '+e.qty+' x '+p.name+'. Only do this if it was used up, lost or put back without being logged. The shelf count does not change.','Remove',async()=>{await clearOut(p.id,d.ivx);toast('Removed from the Taken list.')})},
  partnew(d){push({t:'partform',locId:d.ivid||''})},
  partedit(d){push({t:'partform',id:d.ivid})},
  async partsave(d){
    const f=readPartForm();if(!f.name)return toast('Give the part a name.',1);if(!f.locId)return toast('Choose which bin it is in.',1);
    const dup=checkDup(f,d.ivid);if(dup.block)return toast(dup.block,1);
    if(dup.ask)return confirmThen('Same name somewhere else',dup.ask,'Add it',()=>finishPartSave(d.ivid,f));
    try{await finishPartSave(d.ivid,f)}catch(e){fail(e)}},
  partdel(d){const p=part(d.ivid);if(!p)return;confirmThen('Delete '+p.name+'?','This removes it from the list for good. The log keeps a line saying it was deleted.','Delete',async()=>{await removePart(p);toast('Deleted.');ui.stack=[];drawLayer();draw(1)})},
  adj(d){push({t:'adjust',id:d.ivid})},
  async adjsave(d){const to=num('iv-a-qty',-1);if(to<0)return toast('Type a number, 0 or more.',1);
    try{await setCount(d.ivid,to,'adjust',val('iv-a-note'));toast('Count saved.');ui.stack.pop();drawLayer();draw(1)}catch(e){fail(e)}},
  req(d){const p=part(d.ivid),m=me();if(!p)return;
    const sub=['Mechanical','Electrical','Programming','Business','Imagery'].includes(m.t)?m.t:'Mechanical';
    rqDraft.rq={_id:'new',item:p.name+(p.partNo?' ('+p.partNo+')':''),vendor:p.vendor||'',sub,qty:String(Math.max(1,(+p.minQty||0)*2-p.qty))};
    tab='Parts requests';ui.stack=[];drawLayer();draw(1);toast('The request form is filled in. Add the link and the price, then send it.')},
  lowcopy(){const l=parts.filter(lowOf);copyText(l.map(p=>p.name+(p.partNo?' ('+p.partNo+')':'')+': '+p.qty+' left, reorder at '+p.minQty+(p.vendor?', '+p.vendor:'')).join('\n'),'Copied '+l.length+' lines.')},
  /* locations */
  loc(d){ui.loc=d.ivid||'';ui.pinFor='';draw(1)},
  locnew(d){push({t:'locform',kind:d.ivx,parentId:d.ivid||''})},
  locedit(d){push({t:'locform',id:d.ivid})},
  async locsave(){const s=ui.stack[ui.stack.length-1],name=val('iv-l-name');if(!name)return toast('Give it a name.',1);
    try{const id=await saveLoc(s.id,{kind:s.kind,parentId:s.parentId,name,note:val('iv-l-note')});toast('Saved.');ui.stack.pop();if(!s.id&&s.kind!='bin')ui.loc=id;drawLayer();draw(1)}catch(e){fail(e)}},
  locdel(d){const l=loc(d.ivid);if(!l)return;
    if(kids(l.id).length)return toast('Delete what is inside it first.',1);if(partsIn(l.id).length)return toast('Move or delete the parts in it first.',1);
    confirmThen('Delete '+l.name+'?','Its sticker code '+l.code+' will not be used again.','Delete',async()=>{await removeLoc(l);ui.loc=l.parentId||'';toast('Deleted.');drawLayer();draw(1)})},
  pinon(d){ui.pinFor=d.ivid;draw(1)},
  pinoff(){ui.pinFor='';draw(1)},
  async pinat(d,b,e){const r=b.getBoundingClientRect();if(!ui.pinFor||!r.width)return;
    const x=Math.min(100,Math.max(0,Math.round((e.clientX-r.left)/r.width*1000)/10)),y=Math.min(100,Math.max(0,Math.round((e.clientY-r.top)/r.height*1000)/10));
    try{const pb=loc(ui.pinFor);await updateDoc(doc(db,'invLocations',ui.pinFor),{pin:{x,y}});if(pb)await logLine({type:'loc',partName:pb.name,locCode:pb.code,note:'Placed its pin on the shelf photo'});toast('Pin placed.');ui.pinFor='';draw(1)}catch(er){fail(er)}},
  /* count-in */
  ci(d){ui.ci=d.ivid;ui.sec='count';ui.stack=[];drawLayer();draw(1)},
  ciback(){ui.ci='';draw(1)},
  async cisave(d){const to=num('iv-ci-'+d.ivid,-1),p=part(d.ivid);if(to<0||!p)return toast('Type a number, 0 or more.',1);
    if(to==p.qty)return toast('That matches the list already.');
    try{await setCount(d.ivid,to,'count','Count-in');toast('Saved '+p.name+': '+to+'.')}catch(e){fail(e)}},
  async ciadd(d){
    const f={name:val('iv-qa-name'),locId:d.ivid,cat:val('iv-qa-cat'),vendor:val('iv-qa-vendor'),partNo:val('iv-qa-pn'),unit:val('iv-qa-unit')||'pcs',note:'',minQty:Math.max(0,num('iv-qa-min')),qty:Math.max(0,num('iv-qa-qty',1)),returnable:val('iv-qa-ret')=='1'};
    if(!f.name)return toast('Give the part a name.',1);
    Object.assign(ui.ciDraft,{cat:f.cat,vendor:f.vendor,ret:f.returnable?'1':'0',unit:f.unit});
    const dup=checkDup(f,'');if(dup.block)return toast(dup.block,1);
    const go=async()=>{try{await savePart('',f);toast('Added '+f.name+'.');draw(1);const n=$i('iv-qa-name');if(n)n.focus()}catch(e){fail(e)}};
    if(dup.ask)return confirmThen('Same name somewhere else',dup.ask,'Add it',go);
    await go()},
  async cidone(d){const b=loc(d.ivid);if(!b)return;
    try{await updateDoc(doc(db,'invLocations',b.id),{verifiedAt:nowMs()});await logLine({type:'count',partName:b.name,locCode:b.code,note:'Marked bin counted'});toast(b.name+' counted.');ui.ci='';draw(1)}catch(e){fail(e)}},
  /* labels */
  async lblprint(){try{await loadQR();printLabels()}catch(e){fail(e)}},
  async lblmark(){const l=labelList();if(!l.length)return;
    try{const bt=writeBatch(db);l.forEach(x=>bt.update(doc(db,'invLocations',x.id),{printedAt:nowMs()}));await bt.commit();await logLine({type:'loc',partName:l.length+' label'+(l.length==1?'':'s'),note:'Marked as printed'});toast('Marked '+l.length+' as printed.')}catch(e){fail(e)}},
  /* log */
  logcsv(){download('parts-log.csv',logCsvText())},
  partscsv(){download('parts-list.csv',partsCsvText())},
  logcopy(){copyText(logCsvText(),'Log copied.')},
  /* scanner and kiosk */
  scan(){startScan()},
  codego(){const c=parseCode(val('iv-code'));if(!c)return toast('That does not look like a sticker code.',1);openCode(c)},
  confirmyes(){const s=ui.stack.pop();drawLayer();Promise.resolve(s.run()).catch(fail)},
  kstart(){startKiosk()},
  kexit(){push({t:'kexit'})},
  async klogin(){const u=val('iv-ku'),pin=val('iv-kpn');kU=u;kErr='';kBusy=true;draw(1);
    try{const p=await verifyPerson(u,pin);if(isShop(p))throw new Error('Log in with your own username, not the iPad account.');kUser=p;kst='user';kU='';resetKiosk()}
    catch(e){kErr=e.message||String(e)}
    kBusy=false;kLast=Date.now();draw(1)},
  kbrowse(){kst='browse';kUser=null;kErr='';resetKiosk();kLast=Date.now();draw(1)},
  kwelcome(){kHome()},
  klogout(){kHome();toast('Logged out.')},
  kfull(){const d=document,e=d.documentElement;
    try{if(fsEl()){(d.exitFullscreen||d.webkitExitFullscreen).call(d);return}
      const r=e.requestFullscreen||e.webkitRequestFullscreen;if(!r){toast('This browser has no full screen button.',1);return}
      const p=r.call(e);if(p&&p.catch)p.catch(()=>toast('The browser would not go full screen.',1))}
    catch(x){toast('The browser would not go full screen.',1)}},
  async kexitgo(){const s=ui.stack[ui.stack.length-1],pin=val('iv-kp');if(!pin){s.err='Type your PIN.';return drawLayer()}
    s.busy=true;s.err='';drawLayer();
    try{app2=app2||initializeApp(cfg,'second');const a2=getAuth(app2);await signInWithEmailAndPassword(a2,auth.currentUser.email,pin);await fbSignOut(a2)}
    catch(e){s.busy=false;s.err=e.code=='auth/too-many-requests'?'Too many tries. Wait a few minutes.':'That is not your PIN.';return drawLayer()}
    kOff=true;stopKiosk()},
  async idgo(){const s=ui.stack[ui.stack.length-1];s.u=val('iv-u');const pin=val('iv-p');s.busy=true;s.err='';drawLayer();
    try{const p=await verifyPerson(s.u,pin);ui.stack.pop();drawLayer();await s.run(p)}
    catch(e){s.busy=false;s.err=e.message||String(e);drawLayer()}}
};

/* ---------- camera scanner ---------- */
function parseCode(t){const s=String(t||'').trim().toUpperCase().replace(QR_PREFIX,'');return /^[A-Z0-9-]{2,24}$/.test(s)?s:''}
function openCode(code){
  const l=locs.find(x=>String(x.code).toUpperCase()==code);
  if(!l){const e=$i('iv-scanmsg');if(e)e.textContent='No label with that code is in the system.';else toast('No label with that code is in the system.',1);return}
  stopCam();ui.stack=ui.stack.filter(x=>x.t!='scan');
  if(l.kind=='bin'){push({t:'bin',id:l.id});draw(1);return}
  if(kiosk){toast('That sticker is for a '+l.kind+'. Scan a bin sticker.',1);drawLayer();return}
  ui.sec='locs';ui.loc=l.id;drawLayer();draw(1)}
function stopCam(){clearTimeout(camRaf);if(camStream){camStream.getTracks().forEach(t=>t.stop());camStream=null}}
async function startScan(){
  push({t:'scan'});const say=t=>{const e=$i('iv-scanmsg');if(e)e.textContent=t};
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)return say('This browser cannot use the camera. Type the code below.');
  try{camStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false})}
  catch(e){return say('The camera is blocked or not available. Type the code below instead.')}
  const v=$i('iv-video');if(!v||!ui.stack.some(x=>x.t=='scan')){stopCam();return}
  v.srcObject=camStream;try{await v.play()}catch(e){}
  let det=null;if('BarcodeDetector' in window){try{det=new BarcodeDetector({formats:['qr_code']})}catch(e){}}
  if(!det){try{await loadJsQR()}catch(e){return say(e.message+' Type the code below instead.')}}
  say('Looking for a QR code...');
  const cv=document.createElement('canvas'),cx=cv.getContext('2d',{willReadFrequently:true});
  const tick=async()=>{const top=ui.stack[ui.stack.length-1];if(!camStream||!top||top.t!='scan')return;
    const vv=$i('iv-video');
    if(vv&&vv.readyState>=2){let text='';
      try{if(det){const r=await det.detect(vv);text=r[0]?r[0].rawValue:''}
        else{cv.width=vv.videoWidth;cv.height=vv.videoHeight;cx.drawImage(vv,0,0);const im=cx.getImageData(0,0,cv.width,cv.height),r=window.jsQR(im.data,im.width,im.height);text=r?r.data:''}}catch(e){}
      if(text){const c=parseCode(text);if(c){openCode(c);return}say('That is not one of our labels.')}}
    camRaf=setTimeout(tick,250)};
  tick()}

/* ---------- printing labels ---------- */
function printLabels(){
  const list=labelList();if(!list.length)return;
  let a=$i('ivprint');if(!a){a=document.createElement('div');a.id='ivprint';document.body.appendChild(a)}
  a.className='size-'+ui.lbl.size;a.innerHTML=list.map(labelHtml).join('');
  document.body.classList.add('ivprinting');
  const done=()=>{document.body.classList.remove('ivprinting');window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);setTimeout(()=>window.print(),60)}

/* ---------- kiosk mode ---------- */
const kioskBar=()=>kst=='user'
  ?`<div class="ivkbar ivkuser"><span>Signed in as <b>${esc(kUser.n)}</b>. Everything you take or return is recorded under your name.</span><button class="ivlogout" data-iv="klogout">LOG OUT</button></div>`
  :`<div class="ivkbar"><span><b>Just browsing.</b> Look around as much as you like. To take or return something, log in.</span><button data-iv="kwelcome">Log in to take or return</button></div>`;
const fsEl=()=>document.fullscreenElement||document.webkitFullscreenElement;
const fsOK=()=>!!(document.fullscreenEnabled||document.webkitFullscreenEnabled);
const welcomeHtml=()=>`<div class="ivwelcome"><div class="ivwl"><div class="ivwbrand">${typeof LOGO!='undefined'?`<img alt="" src="${LOGO}">`:''}<b>Saints 1899</b>${fsOK()?`<button class="ivfs" data-iv="kfull">${fsEl()?'Exit full screen':'Full screen'}</button>`:''}</div><div class="ivwmid"><h1 class="ivwt">Parts Inventory</h1><p class="ivws">Find a part, see where it lives, check what is taken and what is running low.</p><button class="ivguest" data-iv="kbrowse">Continue as guest</button><p class="ivwsm">No username or PIN. Guests can look around but cannot change anything.</p></div><p class="mut ivstaff"><button class="lnk" data-iv="kexit">Ignore</button></p></div><div class="ivwr"><div class="ivwcard"><h2 class="ivwh">Log in</h2><p class="mut">To take or return parts. Use your own username and PIN. What you take is recorded under your name.</p><div class="dbform"><label>Username <input id="iv-ku" value="${esc(kU)}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="40"></label><label>PIN <input id="iv-kpn" class="pin" type="password" autocomplete="off" maxlength="64"></label></div>${kErr?`<p class="sierr" role="alert">${esc(kErr)}</p>`:''}<button class="sel ivbig" data-iv="klogin" ${kBusy?'disabled':''}>${kBusy?'Checking...':'Log in'}</button></div></div></div>`;
function resetKiosk(){stopCam();Object.assign(ui,{sec:'find',q:'',cat:'',low:false,taken:false,stack:[],n:1,note:''});drawLayer()}
function kHome(){kst='welcome';kUser=null;kErr='';kBusy=false;kU='';resetKiosk();draw(1)}
function startKiosk(){
  if(!isShop(realPerson())||cur!=real)return;
  kst='welcome';kUser=null;kErr='';kBusy=false;kU='';
  kiosk=true;document.body.classList.add('ivkiosk');tab='Parts Inventory';resetKiosk();kLast=Date.now();clearInterval(kTimer);kTimer=setInterval(kTick,5000);draw(1)}
function stopKiosk(){try{if(fsEl())(document.exitFullscreen||document.webkitExitFullscreen).call(document)}catch(e){}kiosk=false;document.body.classList.remove('ivkiosk');clearInterval(kTimer);kTimer=0;ui.stack=[];drawLayer();draw(1)}
function kTick(){
  if(!kiosk)return;
  lastAct=Date.now();            /* this screen is meant to stay on, so the hub's own idle sign-out is held off */
  /* Someone who walks away is logged out after a minute, a browser after a minute and a half, so nobody uses it under another name. */
  if(kst!='welcome'&&Date.now()-kLast>(kst=='user'?60000:90000))kHome()}
/* The iPad account opens straight into kiosk mode, whatever page the hub would normally show first. */
setInterval(()=>{try{
  if(kOff&&Date.now()-kLast>120000&&isShop(realPerson()))kOff=false;   /* staff walked away from the hub pages: the kiosk screen comes back by itself */
  if(screen=='app'&&real&&cur==real&&!kiosk&&!kOff&&isShop(realPerson()))startKiosk()}catch(e){}},150);
/* The iPad account is meant to stay signed in for good. The hub's idle sign-out asks this (one small change in 11-security.js),
   and waking the iPad up counts as activity, so a long sleep never signs it out. */
window.ivKeepOn=()=>{try{return screen=='app'&&!!real&&isShop(realPerson())}catch(e){return false}};
const keepAwake=()=>{try{if(window.ivKeepOn())lastAct=Date.now()}catch(e){}};
['visibilitychange','pageshow','focus','online'].forEach(n=>(n=='visibilitychange'?document:window).addEventListener(n,keepAwake,true));
setInterval(keepAwake,1000);
['fullscreenchange','webkitfullscreenchange'].forEach(n=>document.addEventListener(n,()=>{try{if(kiosk&&kst=='welcome')draw(1)}catch(e){}}));
['pointerdown','keydown'].forEach(n=>document.addEventListener(n,()=>{kLast=Date.now()},true));

/* ---------- listening to the page ---------- */
/* In kiosk mode nothing outside this page can be pressed. This runs first (capture phase) and stops the hub's own menu handlers,
   so the only way out is "Leave kiosk mode" and a manager's PIN. */
document.addEventListener('click',e=>{
  if(!kiosk)return;const b=e.target.closest&&e.target.closest('button,a,[data-tab]');
  if(b&&!b.closest('.iv')&&!b.closest('#ivlayer')){e.stopPropagation();e.preventDefault()}},true);
document.addEventListener('click',e=>{
  const bk=e.target.closest&&e.target.closest('[data-ivback]');if(bk&&e.target==bk){const t=ui.stack[ui.stack.length-1];if(t&&t.t!='scan')pop();return}
  const b=e.target.closest&&e.target.closest('[data-iv]');if(!b)return;
  const f=ACT[b.dataset.iv];if(!f)return;e.preventDefault();
  Promise.resolve(f(b.dataset,b,e)).catch(fail)});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t.id=='iv-q'){ui.q=t.value;const r=$i('iv-results');if(r)r.innerHTML=resultsHtml()}
  else if(t.id=='iv-note')ui.note=t.value;
  else if(t.id=='iv-lf'){ui.logQ=t.value;const c=t.selectionStart;draw(1);const n=$i('iv-lf');if(n){n.focus();try{n.setSelectionRange(c,c)}catch(x){}}}});
document.addEventListener('change',async e=>{
  const t=e.target,d=t.dataset||{};
  if('ivod' in d){ui.od=Math.min(365,Math.max(1,parseInt(t.value,10)||7));setTimeout(()=>{draw(1);drawLayer()},0)}   /* later, so removing the focused box cannot trigger a second change in the middle of a redraw */
  else if(d.ivlbl){ui.lbl[d.ivlbl]=t.type=='checkbox'?t.checked:t.value;draw(1)}
  else if(d.ivfile){const f=t.files&&t.files[0];if(!f)return;toast('Saving the photo...');
    try{await savePhoto(d.ivfile=='loc'?'invLocations':'invParts',d.ivid,f);toast('Photo saved.');drawLayer();draw(1)}catch(err){fail(err)}finally{t.value=''}}});
document.addEventListener('keydown',e=>{
  const id=e.target&&e.target.id;
  if(e.key=='Escape'&&ui.stack.length&&$i('ivlayer')){pop();return}
  if(e.key!='Enter')return;
  if(id=='iv-code'){e.preventDefault();ACT.codego()}
  else if(id=='iv-u'||id=='iv-p'){e.preventDefault();ACT.idgo()}
  else if(id=='iv-kp'){e.preventDefault();ACT.kexitgo()}else if(id=='iv-ku'||id=='iv-kpn'){e.preventDefault();ACT.klogin()}});

/* ---------- what the rest of the hub uses ---------- */
Object.assign(ICN,{'Parts Inventory':'M4 4h16v16H4zM4 10h16M4 15h16M9 4v6M14 10v5'});
/* The "Parts taken right now" box on the engineering director view. */
function widget(){
  ensure();const rows=outRows(),over=rows.filter(isOver).length;
  return `<section class="ivwidget"><h3>Parts taken right now <span class="mut">(${rows.length})</span></h3><p class="mut">${loaded()?(rows.length?'Parts that need to come back, and who has them'+(over?'. '+over+' overdue':'')+'.':'Nothing is out right now.'):'Loading...'}</p>${rows.length?`<p><label>Mark as overdue after <input type="number" min="1" max="365" value="${ui.od}" data-ivod style="width:80px"> day(s)</label></p>`:''}${rows.slice(0,15).map(r=>`<div class="row"><div><button class="lnk" data-iv="goto" data-ivid="${r.part.id}"><b>${esc(r.part.name)}</b></button> <span class="mut">x${r.qty}${codeOf(r.part)?' · '+esc(codeOf(r.part)):''}</span></div><div><b>${esc(r.who)}</b><br><span class="mut">${sinceTxt(r.since)}</span>${isOver(r)?' '+pill('Overdue','s-blocked'):''}</div></div>`).join('')}${rows.length>15?`<p class="mut">and ${rows.length-15} more</p>`:''}<p><button data-iv="goto" data-ivx="taken">Open Parts Inventory</button></p></section>`}
return{view,widget}
})();
