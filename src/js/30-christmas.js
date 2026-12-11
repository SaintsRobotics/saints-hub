/* ---- Temporary holiday look. Looks only, nothing else changes. Shows Dec 11 to Dec 25 and turns itself off after that. Delete this file any time. ---- */
(function(){try{const d=new Date(),y=d.getFullYear();if(!(d>=new Date(y,11,11)&&d<new Date(y,11,26)))return;
const css=`.dbtop{border-bottom:5px solid transparent;border-image:repeating-linear-gradient(135deg,#c62828 0 14px,#fff 14px 28px,#1b7a4a 28px 42px,#fff 42px 56px) 1;padding-bottom:10px}
body::before{content:"";position:fixed;top:0;left:0;right:0;height:14px;pointer-events:none;z-index:75;background:radial-gradient(circle at 8px 7px,#e53935 4px,transparent 5px) 0 0/72px 14px repeat-x,radial-gradient(circle at 26px 7px,#ffc107 4px,transparent 5px) 0 0/72px 14px repeat-x,radial-gradient(circle at 44px 7px,#43a047 4px,transparent 5px) 0 0/72px 14px repeat-x,radial-gradient(circle at 62px 7px,#29b6f6 4px,transparent 5px) 0 0/72px 14px repeat-x;animation:xtw 2.4s ease-in-out infinite alternate}
@keyframes xtw{from{opacity:.65}to{opacity:1}}
.dbtop h1::after{content:" \\1F384"}
.dbnav.on{box-shadow:inset 4px 0 0 #e53935}
.xgreet{background:linear-gradient(90deg,#c62828,#1b7a4a);color:#fff;border-radius:12px;padding:10px 16px;margin:0 0 14px;font-weight:700}
#xsnow{position:fixed;inset:0;pointer-events:none;z-index:70;overflow:hidden}
#xsnow i{position:absolute;top:-24px;font-style:normal;color:#8fcdf2;opacity:.8;animation:xfall linear infinite}
@keyframes xfall{to{transform:translateY(105vh) translateX(30px) rotate(200deg)}}
@media (prefers-reduced-motion:reduce){#xsnow,body::before{display:none}}`;
document.head.appendChild(Object.assign(document.createElement('style'),{textContent:css}));
const s=document.createElement('div');s.id='xsnow';s.setAttribute('aria-hidden','true');
for(let i=0;i<22;i++){const f=document.createElement('i');f.textContent=i%3?'❄':'❅';f.style.cssText='left:'+Math.round(Math.random()*100)+'%;font-size:'+(10+Math.round(Math.random()*12))+'px;animation-duration:'+(9+Math.round(Math.random()*11))+'s;animation-delay:-'+Math.round(Math.random()*18)+'s';s.appendChild(f)}
document.body.appendChild(s);
const app=document.getElementById('app'),gr=()=>{const mn=app.querySelector('.dbmain');if(mn&&app.querySelector('.dbcard')&&!app.querySelector('.xgreet')){const g=document.createElement('p');g.className='xgreet';g.textContent='Happy holidays, Saints! \uD83C\uDF84';const t=mn.querySelector('.dbtop');t?t.after(g):mn.prepend(g)}};if(app){new MutationObserver(gr).observe(app,{childList:true,subtree:true});gr()}}catch(x){}})();
