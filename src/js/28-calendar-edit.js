/* ---- Calendar: edit or delete events, and fix any mentor's times (core admin, mentors, owner; the person who added an event can change it too) ---- */
let evE='',evDq='',avE='';
const evOK=e=>{const m=me();return !!m&&!!e&&(m.r=='core'||m.r=='mentor'||m.r=='owner'||e.by==m.n)};
const avOK=()=>{const m=me();return !!m&&(m.r=='mentor'||m.r=='core'||m.r=='owner')};
function evTools(e){if(!evOK(e))return '';
if(evE==e.id)return `<div class="card"><label>Event name <input id="eet" maxlength="100" value="${esc(e.title)}"></label> <label>Day <input id="eed" type="date" value="${esc(e.date)}"></label> ${evEditExtra(e)} <label>Time <input id="eetm" maxlength="50" value="${esc(e.time||'')}" placeholder="3:45 PM to 5:45 PM"></label><label>Details <textarea id="eepl" maxlength="900">${esc(e.plan||'')}</textarea></label><p><button class="sel" data-evsave="${e.id}">Save changes</button> <button data-evcx>Cancel</button></p></div>`;
if(evDq==e.id)return `<p><b>Delete "${esc(e.title)}" for everyone?</b> <button class="sel" data-evdel="${e.id}">Yes, delete it</button> <button data-evcx>Keep it</button></p>`;
return `<p><button data-evedit="${e.id}">Edit</button> <button data-evdq="${e.id}">Delete</button></p>`}
function avTools(k,i,t){if(!avOK())return '';const key=k+'|'+i;
if(avE==key)return ` <span class="row"><label class="mut">from <input id="avf2" type="time" value="${esc(t.from)}"></label><label class="mut">to <input id="avt2" type="time" value="${esc(t.to)}"></label><button class="sel" data-avsave="${key}">Save</button><button data-avcx>Cancel</button></span>`;
return ` <button data-avedit="${key}">Edit</button> <button data-avrm="${key}">Remove</button>`}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-evedit],[data-evdq],[data-evcx],[data-evsave],[data-evdel],[data-avedit],[data-avrm],[data-avsave],[data-avcx]');if(!b||screen!='app'||!byId(real))return;e.stopPropagation();e.preventDefault();const d=b.dataset;msg='';okmsg='';
if('evcx' in d||'avcx' in d){evE='';evDq='';avE='';draw(1);return}
if('evedit' in d){const x=events.find(q=>q.id==d.evedit);if(evOK(x)){evE=x.id;evDq='';draw(1)}return}
if('evdq' in d){const x=events.find(q=>q.id==d.evdq);if(evOK(x)){evDq=x.id;evE='';draw(1)}return}
if('evsave' in d){const x=events.find(q=>q.id==d.evsave);if(!evOK(x))return;const t=($('#eet').value||'').trim(),dt=($('#eed').value||'').trim();
if(!t){msg='Please give the event a name.';draw(1);return}if(!/^\d{4}-\d{2}-\d{2}$/.test(dt)){msg='Please pick a day for the event.';draw(1);return}
const o=x.title,od=x.date;x.title=t;x.date=dt;x.time=($('#eetm').value||'').trim();x.plan=($('#eepl').value||'').trim();evSaveExtra(x);evE='';ev('Edited event "'+o+'"'+(od!=dt?' (moved from '+od+' to '+dt+')':''));okmsg=od!=dt?'Event moved to '+dt+'.':'Event saved.';render();return}
if('evdel' in d){const k=events.findIndex(q=>q.id==d.evdel);if(k<0||!evOK(events[k]))return;const x=events.splice(k,1)[0];evDq='';ev('Deleted event "'+x.title+'" on '+x.date);okmsg='Event deleted.';render();return}
if(!avOK())return;const[day,uid]=(d.avedit||d.avrm||d.avsave||'').split('|');
if('avedit' in d){if(av[day]&&av[day][uid]){avE=day+'|'+uid;draw(1)}return}
if('avrm' in d){if(av[day]&&av[day][uid]){delete av[day][uid];ev('Removed mentoring times for '+nameOf(uid)+' on '+day);okmsg='Times removed.';render()}return}
if('avsave' in d){const f=$('#avf2').value,t=$('#avt2').value;if(!f||!t||t<=f){msg='Please give a start time and a later end time.';draw(1);return}if(av[day]&&av[day][uid]){av[day][uid]={from:f,to:t};avE='';ev('Changed mentoring times for '+nameOf(uid)+' on '+day);okmsg='Times saved.';render()}return}
},true);
