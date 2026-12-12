import {manifestFor,extras} from './protocol.js';
import {getCatalog,getMeta} from './catalogue.js';
import {getStreams} from './streams.js';
import {seal,unseal} from './security.js';
import {PROVIDERS,RESOLUTIONS,CATALOGS} from './profile.js';
import {startPairing,attachConfig,pollPairing,normalizeCode} from './kodi.js';
import {html,page,makeNonce,configurePage,readyPage,linkPage} from './web.js';

const HEADERS={
 'Access-Control-Allow-Origin':'*',
 'Access-Control-Allow-Methods':'GET,POST,OPTIONS',
 'Access-Control-Allow-Headers':'Content-Type',
 'Referrer-Policy':'no-referrer',
 'X-Content-Type-Options':'nosniff'
};
function json(data,status=200,privateData=false){
 return new Response(JSON.stringify(data),{status,headers:{...HEADERS,
  'Content-Type':'application/json; charset=utf-8',
  'Cache-Control':privateData?'no-store':'public, max-age=120'}});
}
async function cachedPublic(request,ctx,pathname,load){
 const cache=globalThis.caches?.default;
 if(!cache)return load();
 const key=new URL(request.url);key.pathname=pathname;
 let hit;
 try{hit=await cache.match(key.toString())}catch{return load()}
 if(hit)return hit;
 const response=await load();
 if(response.ok){
  const stored=new Response(response.body,response);
  stored.headers.set('Cache-Control','public, max-age=120, s-maxage=600');
  ctx?.waitUntil(cache.put(key.toString(),stored.clone()));
  return stored;
 }
 return response;
}
async function readBody(request,limit=4096){
 if(Number(request.headers.get('content-length')||0)>limit)return null;
 const text=(await request.text()).slice(0,limit);
 if((request.headers.get('content-type')||'').includes('application/json')){
  try{return new URLSearchParams(Object.entries(JSON.parse(text)||{}).map(([k,v])=>[k,String(v)]))}catch{return new URLSearchParams()}
 }
 return new URLSearchParams(text);
}
const hasKey=env=>env.CONFIG_KEY&&env.CONFIG_KEY.length>=32;
const showConfigure=(profile,action,kodiCode,errors=[],status=200)=>{
 const nonce=makeNonce();
 return html(configurePage(nonce,{profile,action,kodiCode,errors}),status,nonce);
};

/** Build a profile from the submitted form, keeping saved keys left blank. */
function profileFromForm(form,current){
 const errors=[],services=[];
 for(const provider of [...new Set(form.getAll('provider'))]){
  if(!PROVIDERS[provider]){errors.push('Unknown service.');continue}
  const entered=(form.get('key_'+provider)||'').trim();
  const apiKey=entered||current?.services.find(s=>s.provider===provider)?.apiKey||'';
  if(!apiKey)errors.push(PROVIDERS[provider].name+': add the API key or remove the service.');
  else if(apiKey.length>512)errors.push(PROVIDERS[provider].name+': that key is too long.');
  else services.push({provider,apiKey});
 }
 const resolutions=RESOLUTIONS.map(r=>r.id).filter(id=>form.getAll('res').includes(id));
 const catalogs=CATALOGS.map(c=>c.id).filter(id=>form.getAll('cat').includes(id));
 if(!resolutions.length)errors.push('Choose at least one resolution.');
 return {errors,profile:{v:2,services,resolutions,catalogs}};
}

async function configure(request,env,current,action){
 const form=await readBody(request);
 if(!form)return json({error:'Configuration too large'},413,true);
 const kodiCode=normalizeCode(form.get('kodi'));
 const {errors,profile}=profileFromForm(form,current);
 if(errors.length)return showConfigure(current,action,kodiCode,errors,400);
 if(!hasKey(env))return html(page('<section class="card"><p>Configure the Cloudflare CONFIG_KEY secret first.</p></section>'),503);
 const origin=new URL(request.url).origin;
 const token=await seal(profile,env.CONFIG_KEY);
 let kodi=null;
 if(kodiCode)kodi=await attachConfig(env,kodiCode,token)?'linked':'failed';
 const nonce=makeNonce();
 return html(readyPage(nonce,{manifestUrl:origin+'/c/'+token+'/manifest.json',token,
  editUrl:'/c/'+token+'/configure',kodi}),200,nonce);
}

async function alldebrid(path,env,request){
 if(path==='pin'){
  const r=await fetch('https://api.alldebrid.com/v4.1/pin/get?agent=mirantir',{signal:AbortSignal.timeout(8000)});
  const d=(await r.json())?.data;
  if(!d?.pin||!d?.check)return json({error:'AllDebrid unavailable'},502,true);
  return json({pin:d.pin,check:d.check,url:d.user_url||'https://alldebrid.com/pin/',expiresIn:Number(d.expires_in)||600},200,true);
 }
 const form=await readBody(request,1024);
 const pin=form?.get('pin')||'',check=form?.get('check')||'';
 if(!/^\w{1,16}$/.test(pin)||!/^\w{8,128}$/.test(check))return json({error:'Invalid PIN'},400,true);
 const r=await fetch('https://api.alldebrid.com/v4/pin/check',{method:'POST',
  headers:{'Content-Type':'application/x-www-form-urlencoded'},
  body:new URLSearchParams({agent:'mirantir',pin,check}),signal:AbortSignal.timeout(8000)});
 const data=await r.json().catch(()=>({}));
 if(data.status!=='success')return json({expired:true},200,true);
 if(data.data?.activated&&data.data?.apikey)return json({apikey:data.data.apikey},200,true);
 return json({pending:true},200,true);
}

async function route(request,env,ctx){
 const url=new URL(request.url);
 const parts=url.pathname.split('/').filter(Boolean);
 const method=request.method,origin=url.origin;
 if(method==='GET'&&!parts.length)
  return html(page('<section class="card"><h1>Mirantir</h1><p class="lead">Mirantir catalogue for Stremio and Kodi.</p><a class="button primary" href="/configure">Configure and install</a></section>'));

 // Configuration and Kodi linking pages.
 if(parts.length===1&&parts[0]==='configure'){
  if(method==='GET')return showConfigure(null,'/configure',url.searchParams.get('kodi'));
  if(method==='POST')return configure(request,env,null,'/configure');
 }
 if(parts.length===1&&parts[0]==='link'){
  if(method==='GET'){
   const code=normalizeCode(url.searchParams.get('code'));
   return html(linkPage(code));
  }
  if(method==='POST'){
   const form=await readBody(request);
   const token=form?.get('token')||'';
   const profile=hasKey(env)?await unseal(token,env.CONFIG_KEY):null;
   if(!profile)return html(linkPage(),400);
   const kodi=await attachConfig(env,form.get('code'),token)?'linked':'failed';
   const nonce=makeNonce();
   return html(readyPage(nonce,{manifestUrl:origin+'/c/'+token+'/manifest.json',token,
    editUrl:'/c/'+token+'/configure',kodi}),kodi==='linked'?200:400,nonce);
  }
 }
 if(parts[0]==='alldebrid'&&parts.length===2&&['pin','check'].includes(parts[1])){
  if(method!=='POST')return json({error:'Method not allowed'},405,true);
  return alldebrid(parts[1],env,request);
 }
 if(parts[0]==='kodi'&&parts.length===2&&['pair','poll'].includes(parts[1])){
  if(method!=='POST')return json({error:'Method not allowed'},405,true);
  if(!env.DB||!hasKey(env))return json({error:'Pairing unavailable'},503,true);
  if(parts[1]==='pair')return json(await startPairing(env,origin),200,true);
  const form=await readBody(request,1024);
  const result=await pollPairing(env,form?.get('device_code'));
  return json(result,result.status==='invalid'?400:200,true);
 }

 const configuredPost=method==='POST'&&parts[0]==='c'&&parts.length===3&&parts[2]==='configure';
 if(method!=='GET'&&!configuredPost)return json({error:'Method not allowed'},405);
 if(parts.length===1&&parts[0]==='health'){
  if(!env.DB)return json({ok:true,catalogueReady:false,version:manifestFor(null).version},200,true);
  const ready=!!(await env.DB.prepare("SELECT value FROM catalogue_state WHERE key='active_generation'").first())?.value;
  return json({ok:true,catalogueReady:ready,version:manifestFor(null).version},200,true);
 }
 let configured=false,profile=null;
 if(parts[0]==='c'&&parts.length>=3){
  configured=true;
  profile=hasKey(env)?await unseal(parts[1],env.CONFIG_KEY):null;
  if(!profile)return json({error:'Invalid configuration'},401,true);
  const action='/c/'+parts[1]+'/configure';
  parts.splice(0,2);
  if(parts.length===1&&parts[0]==='configure'){
   if(method==='GET')return showConfigure(profile,action,url.searchParams.get('kodi'));
   return configure(request,env,profile,action);
  }
 }
 if(parts.length===1&&parts[0]==='manifest.json')return json(manifestFor(profile),200,configured);
 if(!env.DB)return json({error:'D1 catalogue binding unavailable'},503,configured);
 if(parts.length<3)return json({error:'Not found'},404,configured);
 const [resource,type]=parts;
 if(!['movie','series'].includes(type)||!['catalog','meta','stream'].includes(resource))
  return json({error:'Not found'},404,configured);
 const last=parts.at(-1);
 if(!last.endsWith('.json'))return json({error:'Not found'},404,configured);
 if(resource==='catalog'&&(parts.length===3||parts.length===4)){
  const id=parts[2].replace(/\.json$/,'');
  if(profile&&!profile.catalogs.includes(id))return json({metas:[]},200,true);
  const extra=parts.length===4?last.slice(0,-5):'';
  const cachePath='/catalog/'+type+'/'+id+'.json'+(extra?'/'+extra+'.json':'');
  return cachedPublic(request,ctx,cachePath,async()=>
   json(await getCatalog(env.DB,type,id,extras(extra,url.searchParams)),200,false));
 }
 if(parts.length!==3)return json({error:'Not found'},404,configured);
 const id=decodeURIComponent(last.slice(0,-5));
 if(resource==='meta')return cachedPublic(request,ctx,
  '/meta/'+type+'/'+encodeURIComponent(id)+'.json',async()=>
   json(await getMeta(env.DB,type,id),200,false));
 if(resource==='stream')return json(await getStreams(env.DB,type,id,profile),200,true);
 return json({error:'Not found'},404,configured);
}

export default {
 async fetch(request,env,ctx){
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:HEADERS});
  try{return await route(request,env,ctx)}
  catch{
   // Do not log configured URLs, provider keys or debrid responses.
   return json({error:'Internal server error'},500,true);
  }
 }
};
