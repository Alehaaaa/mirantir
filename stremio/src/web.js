// Server-rendered configuration UI: services, playback filters, catalogues and Kodi linking.
import {PROVIDERS,RESOLUTIONS,CATALOGS,DEFAULT_PROFILE} from './profile.js';
import {formatCode,normalizeCode} from './kodi.js';

export const escapeHtml=text=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const makeNonce=()=>crypto.randomUUID().replaceAll('-','');
const HEADERS={'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
export function html(content,status=200,nonce=''){
 return new Response(content,{status,headers:{...HEADERS,
  'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; script-src 'nonce-"+nonce+
   "'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}});
}

const CSS=':root{color-scheme:dark;--bg:#0d0b15;--card:#191625;--card2:#211d30;--text:#f7f5ff;--muted:#aaa4bc;--purple:#7b5cff;--purple2:#9b7cff;--line:#312b45;--green:#53d6a6;--red:#ff7a8a}'+
'*{box-sizing:border-box}body{margin:0;min-height:100vh;font:15px/1.55 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--text);background:radial-gradient(circle at 50% -15%,#302259 0,transparent 42%),linear-gradient(160deg,#0d0b15 0,#12101d 70%,#181128 100%);padding:48px 20px}'+
'main{width:min(720px,100%);margin:auto}.brand{display:flex;align-items:center;justify-content:center;gap:13px;margin-bottom:26px}.mark{display:grid;place-items:center;width:48px;height:48px;border-radius:15px;background:linear-gradient(145deg,var(--purple2),#5638dd);box-shadow:0 12px 35px #6e4cff55;font-size:24px}.brand strong{font-size:25px;letter-spacing:-.6px}.brand span{display:block;color:var(--muted);font-size:13px}'+
'.card{padding:30px;border:1px solid var(--line);border-radius:22px;background:linear-gradient(145deg,#1c1829ee,#15121fee);box-shadow:0 24px 80px #0008;backdrop-filter:blur(14px)}.card+.card{margin-top:18px}'+
'h1,h2,h3{margin:0 0 8px;letter-spacing:-.7px}h1{font-size:29px}h2{font-size:24px}h3{font-size:18px;letter-spacing:-.3px}.eyebrow{color:var(--purple2);font-size:12px;font-weight:750;letter-spacing:.12em;text-transform:uppercase;margin-bottom:6px}.lead{color:var(--muted);margin:0 0 24px}.muted{color:var(--muted)}'+
'.label,label>span{display:block;font-weight:650;margin-bottom:8px}input,select,button,.button{width:100%;min-height:48px;border:1px solid var(--line);border-radius:12px;background:#100e19;color:var(--text);padding:12px 14px;font:inherit;outline:none;transition:.18s ease}input:focus,select:focus{border-color:var(--purple2);box-shadow:0 0 0 3px #7b5cff26}'+
'select{appearance:none;background-image:linear-gradient(45deg,transparent 50%,#aaa4bc 50%),linear-gradient(135deg,#aaa4bc 50%,transparent 50%);background-position:calc(100% - 19px) 21px,calc(100% - 14px) 21px;background-size:5px 5px;background-repeat:no-repeat}'+
'.button,button{display:inline-flex;align-items:center;justify-content:center;gap:9px;cursor:pointer;text-decoration:none;font-weight:750}.primary{border:0;background:linear-gradient(135deg,var(--purple2),#6041e8);box-shadow:0 10px 28px #7050ec3d}.primary:hover{filter:brightness(1.09);transform:translateY(-1px)}.secondary:hover{border-color:#6f5a9e;background:#181424}button:disabled{opacity:.5;cursor:default;transform:none}'+
'.tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:5px;margin:0 0 24px;border:1px solid var(--line);border-radius:14px;background:#100e19}.tab{min-height:40px;border:0;background:transparent;color:var(--muted);font-weight:650}.tab[aria-selected=true]{background:var(--card2);color:var(--text)}.tab .count{display:inline-grid;place-items:center;min-width:20px;height:20px;border-radius:10px;background:var(--purple);color:#fff;font-size:12px;padding:0 6px}'+
'.js .panel{display:none}.js .panel.active{display:block}.panel+.panel{margin-top:28px}.js .panel+.panel{margin-top:0}'+
'.services{display:grid;gap:12px;margin:0 0 14px}.service{padding:16px;border:1px solid var(--line);border-radius:16px;background:#14111e}.service-head{display:flex;align-items:center;gap:12px;margin-bottom:12px}.rank{display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:var(--card2);font-weight:750;font-size:13px}.service-head strong{display:block}.service-head small{color:var(--muted)}.service-tools{margin-left:auto;display:flex;gap:6px}.icon{width:36px;min-height:36px;padding:0;border-radius:10px}'+
'.pin-start{margin-top:10px}.pin{margin-top:10px;padding:12px 14px;border-radius:12px;background:#29213f;color:#dcd3ff}.pin[hidden]{display:none}.pin b{font:700 22px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.15em;color:#fff}.pin a,.help a{color:#bcaaff;font-weight:700}.help{color:var(--muted);font-size:13px;margin:8px 0 0}.ok{color:var(--green)}.err{color:var(--red)}'+
'.add{display:grid;grid-template-columns:1fr auto;gap:10px}.add button{width:auto;padding:0 18px}.add[hidden]{display:none}'+
'.checks{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0 8px}.check{display:flex;align-items:center;gap:10px;padding:12px;border:1px solid var(--line);border-radius:12px;background:#12101b;cursor:pointer}.check input{width:18px;min-height:18px;margin:0;accent-color:var(--purple)}.check span{margin:0;font-weight:550}.checks.one{grid-template-columns:1fr}'+
'.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}.submit{margin-top:26px}.errors{margin:0 0 18px;padding:12px 14px;border-radius:12px;background:#3a1724;color:#ffd0d7}'+
'.actions{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:22px}.manifest{display:flex;align-items:center;min-height:50px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:#0e0c16;color:#bbb4ce;overflow:hidden}.manifest code{font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}'+
'.code-input{font:700 22px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.2em;text-transform:uppercase;text-align:center}.inline{display:grid;grid-template-columns:1fr auto;gap:10px}.inline button{width:auto;padding:0 20px}'+
'.notice{color:var(--muted);font-size:13px;margin:18px 0 0}.ready{display:inline-flex;align-items:center;gap:8px;color:var(--green);font-weight:700;margin-bottom:10px}.dot{width:8px;height:8px;border-radius:50%;background:currentColor;box-shadow:0 0 14px currentColor}.back{display:inline-block;color:#bcaaff;margin-top:22px;text-decoration:none}'+
'@media(max-width:540px){body{padding:24px 14px}.card{padding:22px}.checks,.actions,.inline,.add{grid-template-columns:1fr}.inline button,.add button{width:100%}.brand{justify-content:flex-start}}';

export function page(content,title='Mirantir'){
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
 '<meta name="theme-color" content="#12101d"><title>'+escapeHtml(title)+'</title><style>'+CSS+'</style>'+
 '<main><header class="brand"><div class="mark" aria-hidden="true">▶</div><div><strong>Mirantir</strong><span>for Stremio and Kodi</span></div></header>'+content+'</main></html>';
}
const card=inner=>'<section class="card">'+inner+'</section>';

function serviceCard(provider,stored){
 const p=PROVIDERS[provider];
 const keyHelp=provider==='ad'
  ?'<button class="secondary pin-start" type="button">'+(stored?'Get a new key with a PIN':'Get the API key with a PIN')+'</button>'+
   '<div class="pin" hidden aria-live="polite"></div>'+
   '<p class="help">Or paste a key from <a href="'+p.keyUrl+'" target="_blank" rel="noreferrer">alldebrid.com/apikeys</a>.</p>'
  :'<p class="help">Copy your private API token from <a href="'+p.keyUrl+'" target="_blank" rel="noreferrer">real-debrid.com/apitoken</a> and paste it here.</p>';
 return '<div class="service" data-provider="'+provider+'"><input type="hidden" name="provider" value="'+provider+'">'+
  '<div class="service-head"><span class="rank">1</span><div><strong>'+p.name+'</strong><small>'+escapeHtml(p.hint)+'</small></div>'+
  '<div class="service-tools"><button class="secondary icon up" type="button" aria-label="Move up">↑</button>'+
  '<button class="secondary icon down" type="button" aria-label="Move down">↓</button>'+
  '<button class="secondary icon remove" type="button" aria-label="Remove">✕</button></div></div>'+
  '<label><span class="sr">'+p.name+' API key</span><input name="key_'+provider+'" type="password" maxlength="512" autocomplete="off" placeholder="'+
  (stored?'Saved key kept if left blank':'Paste your '+p.name+' API key')+'"></label>'+keyHelp+'</div>';
}

/** The main configuration form. `profile` is the saved v2 profile when editing. */
export function configurePage(nonce,{profile=null,action='/configure',kodiCode='',errors=[]}={}){
 const current=profile||DEFAULT_PROFILE;
 const active=current.services.map(s=>s.provider);
 const isStored=p=>!!profile?.services.some(s=>s.provider===p);
 const code=normalizeCode(kodiCode);
 const templates=Object.keys(PROVIDERS).map(p=>'<template id="tpl-'+p+'">'+serviceCard(p,isStored(p))+'</template>').join('');
 const checks=(name,list,selected)=>list.map(x=>'<label class="check"><input type="checkbox" name="'+name+'" value="'+x.id+'"'+
  (selected.includes(x.id)?' checked':'')+'><span>'+escapeHtml(x.label||x.name)+'</span></label>').join('');
 return page(card(
  '<div class="eyebrow">Stremio and Kodi add-on</div><h1>'+(profile?'Edit your add-on':'Create your add-on')+'</h1>'+
  '<p class="lead">Put your debrid services in one configuration: one link for Stremio, and the same settings in Kodi with a short code. Keys are stored encrypted.</p>'+
  (errors.length?'<div class="errors" role="alert">'+errors.map(escapeHtml).join('<br>')+'</div>':'')+
  (code?'<div class="pin">Kodi code <b>'+formatCode(code)+'</b> will be linked when you save.</div><br>':'')+
  '<form method="post" action="'+escapeHtml(action)+'" id="config">'+
  (code?'<input type="hidden" name="kodi" value="'+code+'">':'')+
  '<div class="tabs" role="tablist"><button class="tab" type="button" role="tab" data-panel="services" aria-selected="true">Services <span class="count" id="count">'+active.length+'</span></button>'+
  '<button class="tab" type="button" role="tab" data-panel="playback" aria-selected="false">Playback</button>'+
  '<button class="tab" type="button" role="tab" data-panel="catalogs" aria-selected="false">Catalogues</button></div>'+
  '<div class="panel active" id="panel-services"><div class="eyebrow">Credentials</div><h3>Your debrid services</h3>'+
  '<p class="muted">Add one or more and put them in order. Each link is unlocked with the first service that can do it; if it fails, the next one is tried.</p>'+
  '<div class="services" id="services">'+active.map(p=>serviceCard(p,isStored(p))).join('')+'</div>'+
  '<div class="add" id="add"><select id="addProvider" aria-label="Service to add"></select><button class="secondary" type="button" id="addButton">Add service</button></div>'+
  '<p class="help">Without a service you still get the catalogues, but no streams.</p></div>'+
  '<div class="panel" id="panel-playback"><div class="eyebrow">Playback</div><h3>Resolutions</h3>'+
  '<p class="muted">Only the selected resolutions are shown, in Stremio and in Kodi.</p>'+
  '<div class="checks">'+checks('res',RESOLUTIONS,current.resolutions)+'</div></div>'+
  '<div class="panel" id="panel-catalogs"><div class="eyebrow">Home screen</div><h3>Catalogues</h3>'+
  '<p class="muted">They appear on the Stremio home screen. If you do not see a change, reinstall the add-on.</p>'+
  '<div class="checks one">'+checks('cat',CATALOGS,current.catalogs)+'</div></div>'+
  '<button class="primary submit" type="submit">'+(profile?'Save changes':'Generate add-on')+' <span aria-hidden="true">→</span></button></form>'+
  '<p class="notice">'+(profile?'Saved keys stay encrypted and are never shown. Leave a field blank to keep its key.':'Your keys are encrypted into the add-on link. Treat that link like a password and never share it.')+'</p>'+
  templates)+
 '<script nonce="'+nonce+'">'+CLIENT_JS+'</script>','Configure Mirantir');
}

// Browser-side behaviour: tabs, ordering, add/remove and the AllDebrid PIN.
const CLIENT_JS=`document.documentElement.classList.add("js");
const names=${JSON.stringify(Object.fromEntries(Object.entries(PROVIDERS).map(([k,v])=>[k,v.name])))};
const list=document.querySelector("#services"),add=document.querySelector("#add"),sel=document.querySelector("#addProvider"),count=document.querySelector("#count");
document.querySelectorAll(".tab").forEach(t=>t.addEventListener("click",()=>{document.querySelectorAll(".tab").forEach(x=>x.setAttribute("aria-selected",x===t));document.querySelectorAll(".panel").forEach(p=>p.classList.toggle("active",p.id==="panel-"+t.dataset.panel))}));
function refresh(){const cards=[...list.children];cards.forEach((c,i)=>{c.querySelector(".rank").textContent=i+1;c.querySelector(".up").disabled=i===0;c.querySelector(".down").disabled=i===cards.length-1});count.textContent=cards.length;const used=cards.map(c=>c.dataset.provider);const free=Object.keys(names).filter(p=>!used.includes(p));sel.innerHTML="";free.forEach(p=>sel.add(new Option(names[p],p)));add.hidden=!free.length}
function wire(c){c.querySelector(".up").onclick=()=>{c.previousElementSibling&&list.insertBefore(c,c.previousElementSibling);refresh()};c.querySelector(".down").onclick=()=>{c.nextElementSibling&&list.insertBefore(c.nextElementSibling,c);refresh()};c.querySelector(".remove").onclick=()=>{c.remove();refresh()};const b=c.querySelector(".pin-start");if(b)b.onclick=()=>pin(c,b)}
document.querySelector("#addButton").onclick=()=>{const t=document.querySelector("#tpl-"+sel.value);if(!t)return;const c=t.content.firstElementChild.cloneNode(true);list.appendChild(c);wire(c);refresh()};
let run=0;async function post(u,b){const r=await fetch(u,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b||{})});return r.json()}
async function pin(c,b){const box=c.querySelector(".pin"),input=c.querySelector("input[type=password]"),me=++run;box.hidden=false;box.textContent="Asking AllDebrid for a PIN…";b.disabled=true;let d;try{d=await post("/alldebrid/pin")}catch{d=null}if(!d||!d.pin){box.innerHTML='<span class="err">Could not reach AllDebrid. Try again.</span>';b.disabled=false;return}
box.innerHTML='Open <a target="_blank" rel="noreferrer"></a> and enter the PIN <b></b><br><span class="state">Waiting for approval…</span>';box.querySelector("a").href=d.url;box.querySelector("a").textContent="alldebrid.com/pin";box.querySelector("b").textContent=d.pin;window.open(d.url,"_blank","noopener");
const end=Date.now()+(d.expiresIn||600)*1000;const tick=async()=>{if(me!==run)return;if(Date.now()>end){box.innerHTML='<span class="err">The PIN expired. Ask for a new one.</span>';b.disabled=false;return}let r;try{r=await post("/alldebrid/check",{pin:d.pin,check:d.check})}catch{r={}}if(r.apikey){input.value=r.apikey;input.placeholder="API key received";box.innerHTML='<span class="ok">✓ API key received. Press the button below to finish.</span>';b.disabled=false;return}if(r.expired){box.innerHTML='<span class="err">The PIN expired. Ask for a new one.</span>';b.disabled=false;return}setTimeout(tick,4000)};setTimeout(tick,4000)}
[...list.children].forEach(wire);refresh();`;

/** Shown after saving: install links and the Kodi pairing box. */
export function readyPage(nonce,{manifestUrl,token,editUrl,kodi=null}){
 const stremio=manifestUrl.replace(/^https?:\/\//,'stremio://');
 const kodiBox=kodi==='linked'
  ?'<div class="ready"><span class="dot"></span>Kodi linked</div><p class="muted">Your Kodi add-on now uses this configuration. Change it here at any time and link Kodi again.</p>'
  :(kodi==='failed'?'<p class="err">That Kodi code is not valid or has expired. Ask Kodi for a new one.</p>':'')+
   (token?'<form method="post" action="/link"><input type="hidden" name="token" value="'+escapeHtml(token)+'">'+
   '<label><span>Code shown in Kodi</span><div class="inline"><input class="code-input" name="code" maxlength="9" autocomplete="off" placeholder="ABCD-2345" required>'+
   '<button class="primary" type="submit">Link Kodi</button></div></label></form>'+
   '<p class="help">In Kodi open Mirantir → Settings → Accounts → <b>Link with the web</b>. It shows a code for 10 minutes.</p>'
   :'<p class="muted">Add a debrid service to send your configuration to Kodi.</p>');
 return page(card('<div class="ready"><span class="dot"></span>Configuration ready</div><h2>Install in Stremio</h2>'+
  '<p class="lead">Open Stremio directly or copy the manifest link to install it on another device.</p>'+
  '<span class="label">Manifest URL</span><div class="manifest"><code id="manifestUrl">'+escapeHtml(manifestUrl)+'</code></div>'+
  '<div class="actions"><a class="button primary" href="'+escapeHtml(stremio)+'">Open Stremio <span aria-hidden="true">↗</span></a>'+
  '<button id="copyLink" class="secondary" type="button">Copy link</button></div>'+
  '<p class="notice">Keep this link private if it contains your account settings.</p>')+
  card('<div class="eyebrow">Kodi</div><h2>Use it in Kodi</h2>'+kodiBox)+
  '<a class="back" href="'+escapeHtml(editUrl)+'">← Change configuration</a>'+
  '<script nonce="'+nonce+'">const b=document.querySelector("#copyLink"),u=document.querySelector("#manifestUrl").textContent;b.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(u);b.textContent="Copied ✓"}catch{const r=document.createRange();r.selectNodeContents(document.querySelector("#manifestUrl"));getSelection().removeAllRanges();getSelection().addRange(r);b.textContent="Selected"}})</script>',
 'Mirantir is ready');
}

/** /link: where the URL shown in Kodi lands. */
export function linkPage(code=''){
 return page(card('<div class="eyebrow">Kodi</div><h1>Link Kodi</h1>'+
  '<p class="lead">Enter the code Kodi shows. Then set up your services and save: Kodi picks up the configuration on its own.</p>'+
  '<form method="get" action="/configure"><label><span>Code shown in Kodi</span><div class="inline">'+
  '<input class="code-input" name="kodi" maxlength="9" autocomplete="off" placeholder="ABCD-2345" value="'+escapeHtml(code?formatCode(code):'')+'" required>'+
  '<button class="primary" type="submit">Continue</button></div></label></form>'+
  '<p class="notice">Already configured? Open your saved configuration page and use the Kodi box after saving.</p>'),'Link Kodi');
}
