/* ---- Calendar: shift sign-ups (mentors and students), who is coming, Expert Needed, new meeting statuses, event types and colors ---- */
const SHIFT_START='2027-01-01'; /* fallback only: used when the kickoff date is not set, or cannot be read (members cannot read it while the Build season page is locked) */
const shStart=()=>/^\d{4}-\d{2}-\d{2}$/.test(sCfg.kickoff||'')?sCfg.kickoff:SHIFT_START;
const SH_DEF=d=>{const w=new Date(d+'T12:00:00').getDay();
if([1,4,5].includes(w))return [['15:45','17:45'],['17:45','19:00']];
if(w==2&&['g','ap','am'].includes(st(d)))return [['15:45','17:45'],['17:45','19:00']];
if(w==3)return [['14:00','16:00'],['16:00','19:00']];
if(w==0||w==6)return [['10:00','13:00'],['13:00','16:00'],['16:00','19:00']];
return []};
const shOn=d=>!!d&&d>=shStart();
const shTime=(d,i)=>{const a=SH_DEF(d)[i-1];return a?tm12(a[0],a[1]):''};
const shRec=(d,list)=>{const D=SH_DEF(d),a=list.map(i=>D[i-1]).filter(Boolean);return{from:a.map(x=>x[0]).sort()[0],to:a.map(x=>x[1]).sort().slice(-1)[0],sh:list}};
const daysTo=k=>Math.round((new Date(k+'T12:00:00')-new Date(TODAY+'T12:00:00'))/864e5);
const byN=(a,b)=>String(a.n).localeCompare(String(b.n));
/* more meeting statuses */
Object.assign(SLB,{ap:'Approved - pending mentors',am:'Approved - pending members'});
const SLS={ap:'Pending mentors',am:'Pending members'};
const stCls=s=>({g:'s-done',y:'s-progress',r:'s-blocked',ap:'s-ap',am:'s-am'})[s]||'';
/* event types: one color per type. Red is only for Urgent events and canceled meetings. */
const EVT=[['Kickoff','#7c5cff'],['Competition','#f08c00'],['Build day','#12b6ee'],['Workshop','#3b5bdb'],['Outreach','#0ca678'],['Deadline','#ae3ec9'],['Team event','#0b7285'],['Other','#495057'],['Urgent','#d93025']];
const EVP=[['Purple','#7c5cff'],['Indigo','#3b5bdb'],['Sky blue','#12b6ee'],['Teal','#0b7285'],['Green','#0ca678'],['Orange','#f08c00'],['Violet','#ae3ec9'],['Gray','#495057']];
const evKind=e=>{const k=e&&e.kind;if(EVT.some(x=>x[0]==k))return k;const t=String((e&&e.title)||'').toLowerCase();
if(/kick\s*-?\s*off/.test(t))return 'Kickoff';if(/competition|regional|district|world|champion|playoff/.test(t))return 'Competition';
if(/build|work\s*day|workday|work session/.test(t))return 'Build day';if(/workshop|training|class|lesson/.test(t))return 'Workshop';
if(/outreach|demo|community|volunteer|fair/.test(t))return 'Outreach';if(/deadline|due|submit/.test(t))return 'Deadline';return 'Other'};
const evCol=e=>/^#[0-9a-fA-F]{6}$/.test((e&&e.col)||'')?e.col:(EVT.find(x=>x[0]==evKind(e))||EVT[7])[1];
const evColOK=()=>{const m=me();return !!m&&(['core','owner','mentor'].includes(m.r)||isMentor(m))};
const evTypeOpts=sel=>EVT.map(x=>`<option value="${x[0]}" ${x[0]==sel?'selected':''}>${x[0]=='Urgent'?'Urgent (shows red)':x[0]}</option>`).join('');
function evEditExtra(e){return `<label>Type <select id="eek">${evTypeOpts(evKind(e))}</select></label>`+(evColOK()?`<div class="evsw"><span class="mut">Color</span> <label class="sw def"><input type="radio" name="eecol" value="" ${!e.col?'checked':''}><span>Default for this type</span></label>${EVP.map(c=>`<label class="sw" style="--c:${c[1]}" title="${c[0]}"><input type="radio" name="eecol" value="${c[1]}" ${e.col==c[1]?'checked':''}><span>${c[0]}</span></label>`).join('')}</div>`:'')}
function evSaveExtra(x){const k=document.getElementById('eek');if(k&&EVT.some(t=>t[0]==k.value))x.kind=k.value;
if(evColOK()){const r=document.querySelector('input[name="eecol"]:checked');if(r&&(r.value==''||EVP.some(c=>c[1]==r.value)))x.col=r.value}else if(x.col===undefined)x.col=''}
/* injected styles */
(function(){const s=document.createElement('style');s.textContent=`
.b.s-ap{color:#0b7285;border-color:#12b6ee}.b.s-am{color:#5f3dc4;border-color:#7c5cff}
.cal.cap{background:rgba(18,182,238,.2);border-color:#12b6ee}.cal.cam{background:rgba(124,92,255,.18);border-color:#7c5cff}
.shw{margin:6px 0 14px}.shbt{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}
.shb{border:2px solid var(--line);background:var(--card);color:var(--ink);border-radius:10px;padding:8px 12px;font-weight:600;cursor:pointer;text-align:left}
.shb.on{background:var(--edge);border-color:var(--edge);color:#fff}.shb[disabled]{opacity:.5;cursor:not-allowed}
.shnote{border-left:4px solid var(--edge);padding:6px 10px;margin:6px 0;background:rgba(124,92,255,.07);border-radius:6px}
.shnote.late{border-left-color:#e0a800;background:rgba(224,168,0,.14)}.shnote.shut{border-left-color:var(--mut);background:rgba(128,128,128,.1)}
.shk{border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:8px 0;background:var(--card)}
.shk h4{margin:0 0 6px;font-size:15px}.shk h4 .sc{color:var(--mut);font-weight:400;font-size:13px;margin-left:6px}
.shg{padding:6px 0;border-top:1px solid var(--line)}.shg .ld{font-weight:600}.shg>b{display:inline-block;min-width:120px;margin-right:6px}
.shg details{margin:4px 0 0}.shg summary{cursor:pointer;color:var(--mut);font-size:13px}.shg details>div{padding:4px 0 2px 12px;line-height:1.6}
.shm{margin:0 0 6px}.exr{display:flex;flex-wrap:wrap;gap:8px;align-items:center;border-left:6px solid #1098ad;padding:8px 10px;margin:6px 0}.exr.urg{border-left-color:#d93025}
.evsw{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0}.sw{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--line);border-radius:999px;padding:2px 8px;font-size:13px}
.sw:not(.def)::before{content:"";width:12px;height:12px;border-radius:50%;background:var(--c)}.cobar{position:fixed!important;top:auto!important;bottom:14px;right:14px;z-index:40;margin:0!important;padding:5px 6px 5px 12px!important;gap:8px!important;flex-wrap:nowrap!important;border-width:1px!important;border-radius:999px!important;font-size:13px;box-shadow:0 3px 10px rgba(0,0,0,.18)!important;max-width:calc(100vw - 28px)}.cobar button{min-height:34px!important;font-size:14px!important;padding:0 14px;border-radius:999px}.dbmob .cobar{position:static!important;margin:0 0 0 auto!important;box-shadow:none!important;background:#e8f7ee;padding:3px 4px 3px 10px!important;gap:6px!important;max-width:none}.dbmob .cobar span{font-size:0}.dbmob .cobar span::before{content:"✓ In";font-size:13px;font-weight:700}.dbmob .cobar button{background:#17375e!important;color:#fff!important;border:0!important;min-height:32px!important;font-size:13px!important;padding:0 10px;white-space:nowrap}.dbmob:has(.cobar)>b{display:none}.dbmob:has(.cobar) .cobar+button,.dbmob:has(.cobar)>button{margin-left:8px}.sw{position:relative;cursor:pointer}.sw input{position:absolute;opacity:0;width:0;height:0}.sw:has(input:checked){outline:2px solid var(--edge);outline-offset:1px;font-weight:600}`;document.head.appendChild(s)})();
/* who is coming: lists stay closed until opened */
const rosOpen=new Set();
document.addEventListener('toggle',e=>{const t=e.target;if(t&&t.dataset&&t.dataset.ros){if(t.open)rosOpen.add(t.dataset.ros);else rosOpen.delete(t.dataset.ros)}},true);
const grpOf=p=>typeof grpsOf=='function'?grpsOf(p):(p.t?[p.t]:[]);
const suCount=k=>{if(!shOn(k))return '';const n=Object.keys(su[k]||{}).filter(u=>{const p=byId(u);return p&&!isMentor(p)}).length;return `<div class="sub" style="margin:6px 0 0"><b>Students signed up: ${n}</b></div>`};
function rosBlock(k,i){const mine=me(),staff=avOK();
const ment=Object.keys(av[k]||{}).filter(u=>((av[k][u]||{}).sh||[]).includes(i)).map(u=>byId(u)).filter(Boolean).sort(byN);
const stu=Object.entries(su[k]||{}).filter(([u,r])=>r&&Array.isArray(r.sh)&&r.sh.includes(i)).map(([u,r])=>({p:byId(u),r})).filter(x=>x.p&&!isMentor(x.p)).sort((a,b)=>byN(a.p,b.p));
const gm={};stu.forEach(x=>{const g=grpOf(x.p);(g.length?g:['Other']).forEach(n=>(gm[n]=gm[n]||[]).push(x))});
const order=[...T,'Captains','Admin','Unassigned members','Other'].filter(g=>gm[g]);
const nm=x=>esc(x.p.n)+(x.r.late&&mine&&isMentor(mine)?' <span class="mut">(late)</span>':'')+(staff?` <button type="button" class="lnk" data-sudel="${k}|${x.p.id}">remove</button>`:'');
const rows=order.map(g=>{const all=gm[g],ld=all.filter(x=>x.p.r!='member'),mb=all.filter(x=>x.p.r=='member'),key=k+'|'+i+'|'+g,sub=T.includes(g);
return `<div class="shg"><b>${esc(g)}</b>${ld.length?`<span class="ld">${sub?'Lead: ':''}${ld.map(nm).join(', ')}</span>`:sub?'<span class="mut">No lead signed up</span>':''}${mb.length?`<details data-ros="${esc(key)}" ${rosOpen.has(key)?'open':''}><summary>Members (${mb.length})</summary><div>${mb.map(nm).join('<br>')}</div></details>`:''}</div>`}).join('');
return `<div class="shk"><h4>Shift ${i}: ${shTime(k,i)}<span class="sc">${ment.length} mentor${ment.length==1?'':'s'}, ${stu.length} student${stu.length==1?'':'s'}</span></h4><p class="shm"><b>Mentors:</b> ${ment.length?ment.map(p=>esc(p.n)+(staff?` <button type="button" class="lnk" data-avrm="${k}|${p.id}">remove</button>`:'')).join(', '):'<span class="mut">none yet</span>'}</p>${rows||'<p class="mut" style="margin:0">No students yet.</p>'}</div>`}
function calShifts(m,k){const D=SH_DEF(k);
if(!D.length)return '<h3>Shifts</h3><p class="mut">Tuesday is a day off. If a Tuesday meeting is needed, core admin or a mentor can set the day to a meeting status and the shifts will appear.</p>';
const men=isMentor(m),rec=men?(av[k]||{})[m.id]:(su[k]||{})[m.id],mySh=(rec&&rec.sh)||[],dl=daysTo(k);
let note='',shut=!men&&dl<3;
if(men)note='<p class="shnote">Tap the shifts you can mentor. Tap again to take one off.</p>';
else if(dl<0)note='<p class="shnote shut">This day has passed.</p>';
else if(shut)note='<p class="shnote shut"><b>Sign-ups for this day are closed.</b> Students must sign up at least 3 days ahead. If this is an emergency, ask a mentor or core admin.</p>';
else if(dl<5)note='<p class="shnote late"><b>Late sign-up.</b> We expect <b>5 days</b> notice so mentors can plan. 3 days is the absolute minimum and only okay for an emergency.</p>';
else note='<p class="shnote">Thanks for signing up early. We expect at least <b>5 days</b> notice. 3 days is the absolute minimum and only okay for an emergency.</p>';
return `<h3>${men?'Mentor sign-up':'Student sign-up'}</h3><div class="shw">${note}<div class="shbt">${D.map((a,x)=>{const n=x+1,on=mySh.includes(n);return `<button type="button" class="shb ${on?'on':''}" aria-pressed="${on}" data-shtog="${k}|${n}" ${shut&&!on?'disabled':''}>Shift ${n}: ${tm12(a[0],a[1])}${on?' ✓':''}</button>`}).join('')}</div></div><h3>Who is coming</h3>${D.map((a,x)=>rosBlock(k,x+1)).join('')}`}
/* Expert Needed */
const expOK=m=>!!m&&['captain','lead','admin','core','owner'].includes(m.r);
const expX=k=>exps.filter(x=>x.date==k&&byId(x.mentor));
const calExpChip=k=>{const l=expX(k);if(!l.length)return '';return `<span class="evc" style="--c:${l[0].urgent?'#d93025':'#1098ad'}">Expert: ${esc(nameOf(l[0].mentor))}</span>${l.length>1?`<span class="evc more">+${l.length-1} more expert${l.length>2?'s':''}</span>`:''}`};
function calExpBanner(m){if(!m||!isMentor(m))return '';const l=exps.filter(x=>x.mentor==m.id&&x.date>=TODAY).sort((a,b)=>a.date<b.date?-1:1);if(!l.length)return '';
return `<div class="card exr ${l.some(x=>x.urgent)?'urg':''}"><b>Expert needed:</b> ${l.map(x=>`<button type="button" class="lnk" data-cd="${x.date}">${fd(x.date)}</button> <span class="mut">(asked by ${esc(x.by)}${x.note?': '+esc(x.note):''})</span>`).join(', ')}</div>`}
function calExperts(m,k){const l=expX(k),mens=people.filter(isMentor).sort(byN);
return `<h3>Expert needed</h3>`+(l.map(x=>`<div class="card exr ${x.urgent?'urg':''}"><b>${esc(nameOf(x.mentor))}</b> <span class="mut">requested by ${esc(x.by)}${x.note?': '+esc(x.note):''}</span>${x.urgent?' <span class="b s-blocked">Urgent</span>':''}${(expOK(m)&&(x.by==m.n||['core','owner'].includes(m.r)))||isMentor(m)?` <button type="button" class="lnk" data-expdel="${x.id}">Remove</button>`:''}</div>`).join('')||'<p class="mut">No one has been requested for this day.</p>')
+(expOK(m)?`<div class="row"><label class="mut">Mentor <select id="exm"><option value="">Pick a mentor</option>${mens.map(p=>`<option value="${p.id}">${esc(p.n)}</option>`).join('')}</select></label><input id="exn" maxlength="150" placeholder="What do you need help with?"><label class="mut"><input type="checkbox" id="exu"> Urgent</label><button type="button" class="sel" data-expadd="${k}">Ask for this mentor</button></div>`:'')}
/* clicks (capture so they never go through the older handlers) */
document.addEventListener('click',async e=>{const b=e.target.closest&&e.target.closest('[data-shtog],[data-sudel],[data-expadd],[data-expdel]');if(!b||screen!='app'||!byId(real))return;e.stopPropagation();e.preventDefault();msg='';okmsg='';const d=b.dataset,m=me();if(!m)return;
if('shtog' in d){const[k,n]=d.shtog.split('|'),num=+n;if(!shOn(k)||!SH_DEF(k)[num-1])return;
if(isMentor(m)){const c0=((av[k]||{})[m.id]||{}).sh||[],nx=(c0.includes(num)?c0.filter(x=>x!=num):[...c0,num]).sort();
if(!nx.length){if(av[k]&&av[k][m.id]){delete av[k][m.id];ev('Took off all mentoring shifts on '+k)}}else{(av[k]=av[k]||{})[m.id]=shRec(k,nx);ev('Mentoring shifts on '+k+': '+nx.join(', '))}
render();return}
const rec=(su[k]||{})[m.id],c0=(rec&&rec.sh)||[],on=c0.includes(num),dl=daysTo(k);
if(!on&&dl<3){msg='Sign-ups close 3 days before the meeting. If this is an emergency, ask a mentor or core admin.';draw(1);return}
const nx=(on?c0.filter(x=>x!=num):[...c0,num]).sort(),ref=doc(db,'signups',k);
try{if(!nx.length)await updateDoc(ref,{[m.id]:deleteField()});else await setDoc(ref,{[m.id]:{sh:nx,at:Date.now(),late:!!(rec&&rec.late)||(!on&&dl<5)}},{merge:true});
ev(nx.length?'Signed up for shift '+nx.join(', ')+' on '+k:'Took off all shifts on '+k);okmsg=nx.length&&dl<5?'Signed up. This is a late sign-up: the team expects 5 days notice.':'';render()}catch(err){msg=friendly(err);draw(1)}return}
if('sudel' in d){if(!avOK())return;const[k,u]=d.sudel.split('|');try{await updateDoc(doc(db,'signups',k),{[u]:deleteField()});ev('Removed '+nameOf(u)+' from the sign-ups on '+k);okmsg='Removed.';render()}catch(err){msg=friendly(err);draw(1)}return}
if('expadd' in d){if(!expOK(m))return;const mid=($('#exm')||{}).value,mm=byId(mid);if(!mm||!isMentor(mm)){msg='Pick the mentor you need.';draw(1);return}
exps.push({id:uidn(),date:d.expadd,mentor:mid,by:m.n,note:(($('#exn')||{}).value||'').trim().slice(0,150),urgent:!!($('#exu')&&$('#exu').checked),at:Date.now()});ev('Asked for '+mm.n+' as an expert on '+d.expadd);okmsg='Request added.';render();return}
if('expdel' in d){const i=exps.findIndex(q=>q.id==d.expdel),x=exps[i];if(!x||!(isMentor(m)||(expOK(m)&&(x.by==m.n||['core','owner'].includes(m.r)))))return;exps.splice(i,1);ev('Removed the expert request for '+nameOf(x.mentor)+' on '+x.date);okmsg='Request removed.';render()}
},true);
/* check-in search */
document.addEventListener('input',e=>{const t=e.target;if(t&&t.id=='cks'){cks=t.value.slice(0,60);draw(2)}},true);
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-cksx]');if(!b)return;e.stopPropagation();e.preventDefault();cks='';draw(1)},true);
/* on phones, the Check out pill moves into the top header next to Menu */
(function(){let busy=false;const mv=()=>{if(busy)return;const c=document.querySelector('.cobar'),h=document.querySelector('.dbmob');if(!c||!h||c.parentElement===h||getComputedStyle(h).display==='none')return;const m=h.querySelector('button');busy=true;h.insertBefore(c,m||null);busy=false};
new MutationObserver(mv).observe(document.documentElement,{childList:true,subtree:true});window.addEventListener('resize',mv)})();
