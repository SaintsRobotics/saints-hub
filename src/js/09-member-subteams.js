/* ---- Members can be on several subteams (or none yet). The org chart lets leads and admins place them. ---- */
const subsOf=p=>{if(!p)return [];const a=Array.isArray(p.ts)?p.ts:(p.t?[p.t]:[]);return a.filter(s=>T.includes(s))};
const inSub=(p,s)=>subsOf(p).includes(s);
const secsOf=p=>isMentor(p)?['Mentors']:p.r=='captain'?['Captains']:['member','lead'].includes(p.r)?subsOf(p):['owner','core','admin'].includes(p.r)?['Admin']:[];
const grpsOf=p=>{const s=secsOf(p);return s.length?s:(p.r=='member'?['Unassigned members']:[])};
/* Who may put a member on a subteam: anyone who is not a member, at any time, on any subteam. */
const canSub=(m,p,s)=>!!m&&!!p&&p.r=='member'&&m.r!='member';
const canEditSub=(m,p)=>T.some(s=>canSub(m,p,s));
let osub='';
document.head.appendChild(Object.assign(document.createElement('style'),{textContent:'.tier2{margin:14px 0 2px;font-weight:700;color:var(--mut)}.osb{margin-top:8px;min-height:0!important;height:auto!important;padding:4px 10px;font-size:13px}.osp{margin-top:8px;display:grid;gap:4px}.osp label{display:flex;gap:8px;align-items:center;font-size:14px}.osp button{min-height:0!important;height:auto!important;padding:4px 10px;font-size:13px;justify-self:start}'}));
function vOrg2(){const m=me(),f=x=>people.filter(x),hm=f(p=>p.ti=='Head mentor'),ms=f(p=>p.r=='mentor'),co=f(p=>p.r=='core'),ad=f(p=>p.r=='admin'||(p.r=='owner'&&p.g)),ls=f(p=>p.r=='lead'),cp=f(p=>p.r=='captain'),mb=f(p=>p.r=='member').sort((a,b)=>a.n.localeCompare(b.n));
const foc=p=>focusOf(p)?`<small>Working on now: ${esc(focusOf(p))}</small>`:'';
const oc=p=>`<div class="oc"><b>${esc(p.n)}</b><small>Role: ${esc(p.ti||RL[p.r])}</small>${p.r=='lead'?`<small>Subteam: ${esc(sub(p))}</small>`:''}${foc(p)}</div>`;
const panel=p=>`<div class="osp">${T.map(s=>`<label><input type="checkbox" data-osub="${p.id}|${s}" ${inSub(p,s)?'checked':''} ${canSub(m,p,s)?'':'disabled'}> ${s}</label>`).join('')}<button class="sel" data-osubx>Done</button></div>`;
const mc=p=>`<div class="oc"><b>${esc(p.n)}</b><small>Role: ${esc(p.ti||RL[p.r])}</small><small>${subsOf(p).length?'Subteams: '+esc(subsOf(p).join(', ')):'No subteam yet'}</small>${foc(p)}${canEditSub(m,p)?(osub==p.id?panel(p):`<button class="osb" data-osubed="${p.id}">Edit subteams</button>`):''}</div>`;
const tier=(h,l)=>`<div class="tier">${h}</div><div class="org">${l.map(oc).join('')||'<span class="mut">No one yet</span>'}</div>`,un=mb.filter(p=>!subsOf(p).length);
const note=m&&m&&m.r!='member'?'<p class="mut">To place a member, press Edit subteams on their card and tick the subteams. A member can be on more than one.</p>':'';
return '<h2>Org chart</h2><p class="mut">Everyone on the team, by role.</p>'+tier('Head mentor',hm)+tier('Mentors',ms)+tier('Core admin',co)+tier('Admin',ad)+tier('Leads and captains',ls.concat(cp))+`<div class="tier">Members <span class="mut">(${mb.length})</span></div>${note}`+(un.length?`<div class="tier2">Not on a subteam yet (${un.length})</div><div class="org">${un.map(mc).join('')}</div>`:'')+T.map(s=>{const l=mb.filter(p=>inSub(p,s));return `<div class="tier2">${s} (${l.length})</div><div class="org">${l.map(mc).join('')||'<span class="mut">No members yet</span>'}</div>`}).join('')}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-osubed],[data-osubx]');if(!b||screen!='app'||!byId(real))return;e.stopPropagation();e.preventDefault();osub='osubx' in b.dataset?'':b.dataset.osubed;draw(1)},true);
document.addEventListener('change',async e=>{const c=e.target.closest&&e.target.closest('[data-osub]');if(!c||screen!='app'||!byId(real))return;e.stopPropagation();const[id,s]=c.dataset.osub.split('|'),p=byId(id),m=me();
if(!p||!T.includes(s)||!canSub(m,p,s)){draw(1);return}
let ts=subsOf(p).slice();if(c.checked){if(!ts.includes(s))ts.push(s)}else ts=ts.filter(x=>x!=s);
try{await updateDoc(doc(db,'users',id),{ts,t:ts[0]||''});ev((c.checked?'Added ':'Removed ')+p.n+(c.checked?' to ':' from ')+s+'. Subteams now: '+(ts.join(', ')||'none'));okmsg='';msg='';render()}catch(err){msg='Could not save that change. '+((err&&err.code)||'')+' Please try again.';draw(1)}},true);
