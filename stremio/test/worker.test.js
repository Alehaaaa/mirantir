import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import {MANIFEST,parseId} from '../src/protocol.js';
import {seal,unseal} from '../src/security.js';

const secret='test-key-that-has-at-least-32-characters';
const request=(path,options={})=>new Request('https://stremio.example'+path,options);
function db(){
 const queries=[];
 return {queries,prepare(sql){
  const args=[];const stmt={
   bind(...v){args.push(...v);return stmt;},
   async first(){
    queries.push({sql,args});
    if(sql.includes('catalogue_state'))return {value:'gen1'};
    return {kind:'movie',tmdb:123,title:'Example',poster:'/poster.jpg',genres:'Action#Comedy'};
   },
   async all(){
    queries.push({sql,args});
    if(sql.includes('catalogue_links'))return {results:[{quality:'1080p',audio:'EN',hoster_url:'https://example.com/file'}]};
    if(sql.includes('catalogue_episodes'))return {results:[{season:1,episode:2}]};
    return {results:[{kind:'movie',tmdb:123,title:'Example',poster:'/poster.jpg',genres:'Action'}]};
   }
  };return stmt;
 }};
}
test('manifest satisfies Stremio protocol',async()=>{
 const response=await worker.fetch(request('/manifest.json'),{DB:db()});
 assert.equal(response.status,200);
 assert.equal(response.headers.get('Access-Control-Allow-Origin'),'*');
 const data=await response.json();
 assert.equal(data.id,MANIFEST.id);
 assert.deepEqual(data.types,['movie','series']);
 assert.equal(data.catalogs.length,2);
 assert.deepEqual(data.resources.find(x=>x.name==='stream').idPrefixes,['mirantir:','tt']);
});
const formOf=entries=>{const f=new URLSearchParams();for(const [k,v] of entries)f.append(k,v);return f};
const allRes=['dv','4k','1080p','720p','sd','other'].map(r=>['res',r]);
const cats=[['cat','mirantir-movies'],['cat','mirantir-series']];
test('config credentials are encrypted and never printed',async()=>{
 const form=formOf([['provider','rd'],['key_rd','secret-real-debrid-key'],...allRes,...cats]);
 const response=await worker.fetch(request('/configure',{method:'POST',body:form}),{DB:db(),CONFIG_KEY:secret});
 assert.equal(response.status,200);
 const html=await response.text();
 assert.match(html,/href="stremio:\/\/stremio\.example\/c\//);
 assert.match(html,/>Open Stremio </);
 assert.match(html,/>Copy link</);
 assert.match(html,/id="manifestUrl"/);
 assert.match(html,/>Link Kodi</);
 assert(!html.includes('secret-real-debrid-key'));
 const nonce=html.match(/<script nonce="([a-f0-9]+)">/)[1];
 assert(response.headers.get('Content-Security-Policy').includes("script-src 'nonce-"+nonce+"'"));
 const token=html.match(/\/c\/([\w-]+)\/manifest\.json/)[1];
 assert.deepEqual((await unseal(token,secret)).services,[{provider:'rd',apiKey:'secret-real-debrid-key'}]);
 const configured=await worker.fetch(request('/c/'+token+'/manifest.json'),{DB:db(),CONFIG_KEY:secret});
 assert.equal(configured.status,200);
 assert.equal(configured.headers.get('Cache-Control'),'no-store');
 const settings=await worker.fetch(request('/c/'+token+'/configure'),{DB:db(),CONFIG_KEY:secret});
 assert.equal(settings.status,200);
 const settingsHtml=await settings.text();
 assert(!settingsHtml.includes('secret-real-debrid-key'));
 assert.match(settingsHtml,/name="provider" value="rd"/);
 assert.match(settingsHtml,/Saved key kept if left blank/);
 const saved=await worker.fetch(request('/c/'+token+'/configure',{
  method:'POST',body:formOf([['provider','ad'],['key_ad','new-ad-key'],['provider','rd'],['key_rd',''],['res','1080p'],['cat','mirantir-series']])
 }),{DB:db(),CONFIG_KEY:secret});
 assert.equal(saved.status,200);
 const savedToken=(await saved.text()).match(/\/c\/([\w-]+)\/manifest\.json/)[1];
 assert.deepEqual(await unseal(savedToken,secret),{v:2,
  services:[{provider:'ad',apiKey:'new-ad-key'},{provider:'rd',apiKey:'secret-real-debrid-key'}],
  resolutions:['1080p'],catalogs:['mirantir-series']});
 const manifest=await (await worker.fetch(request('/c/'+savedToken+'/manifest.json'),{DB:db(),CONFIG_KEY:secret})).json();
 assert.deepEqual(manifest.catalogs.map(c=>c.id),['mirantir-series']);
 assert.equal((await worker.fetch(request('/c/invalid/manifest.json'),{DB:db(),CONFIG_KEY:secret})).status,401);
});
test('configuration rejects a service without a key and keeps the form',async()=>{
 const response=await worker.fetch(request('/configure',{method:'POST',
  body:formOf([['provider','ad'],['key_ad',''],...allRes])}),{DB:db(),CONFIG_KEY:secret});
 assert.equal(response.status,400);
 assert.match(await response.text(),/AllDebrid: add the API key or remove the service/);
});
test('version 1 configuration links keep working',async()=>{
 const token=await seal({v:1,provider:'ad',apiKey:'old-key',hide4k:true,hideDv:false},secret);
 const profile=await unseal(token,secret);
 assert.deepEqual(profile.services,[{provider:'ad',apiKey:'old-key'}]);
 assert(!profile.resolutions.includes('4k'));
 assert(profile.resolutions.includes('dv'));
});
test('configuration page has services, playback and catalogue tabs',async()=>{
 const response=await worker.fetch(request('/configure?kodi=abcd-2345'),{DB:db(),CONFIG_KEY:secret});
 assert.equal(response.status,200);
 const html=await response.text();
 assert.match(html,/https:\/\/real-debrid\.com\/apitoken/);
 assert.match(html,/https:\/\/alldebrid\.com\/apikeys\//);
 assert.match(html,/Get the API key with a PIN/);
 assert.match(html,/data-panel="playback"/);
 assert.match(html,/data-panel="catalogs"/);
 assert.match(html,/name="kodi" value="ABCD2345"/);
 assert.match(html,/Generate add-on/);
 assert.match(html,/@media\(max-width:540px\)/);
 assert(response.headers.get('Content-Security-Policy').includes("connect-src 'self'"));
});
test('movies and search use local D1 SQL and parameter binding',async()=>{
 const database=db();
 const response=await worker.fetch(request('/catalog/movie/mirantir-movies/search=Alien%26skip=40.json'),{DB:database});
 assert.equal(response.status,200);
 const result=await response.json();
 assert.equal(result.metas[0].id,'mirantir:movie:123');
 assert.deepEqual(database.queries.find(x=>x.sql.includes('LIKE')).args,['gen1','movie','%Alien%',40]);
});
test('catalogue cache is shared without exposing configured tokens',async()=>{
 const oldCaches=globalThis.caches;const entries=new Map();
 globalThis.caches={default:{
  async match(key){return entries.get(String(key))?.clone()},
  async put(key,value){entries.set(String(key),value.clone())}
 }};
 try{
  const database=db();const waits=[];const context={waitUntil(p){waits.push(p)}};
  const token=await seal({services:[{provider:'rd',apiKey:'private-key'}]},secret);
  const first=await worker.fetch(request('/catalog/movie/mirantir-movies.json'),{DB:database},context);
  await Promise.all(waits);
  const before=database.queries.length;
  const second=await worker.fetch(request('/c/'+token+'/catalog/movie/mirantir-movies.json'),
   {DB:database,CONFIG_KEY:secret},context);
  assert.equal(second.status,200);
  assert.equal(database.queries.length,before);
  assert.equal(entries.size,1);
  assert.equal(first.headers.get('Cache-Control'),'public, max-age=120, s-maxage=600');
  assert(![...entries.keys()][0].includes(token));
 }finally{globalThis.caches=oldCaches}
});
test('meta, series IDs and empty unconfigured streams',async()=>{
 const database=db();
 assert.deepEqual(parseId('mirantir:series:456:1:2','series'),
  {kind:'series',tmdb:456,season:1,episode:2});
 const meta=await worker.fetch(request('/meta/movie/mirantir:movie:123.json'),{DB:database});
 assert.equal((await meta.json()).meta.name,'Example');
 const streams=await worker.fetch(request('/stream/movie/mirantir:movie:123.json'),{DB:database});
 assert.deepEqual(await streams.json(),{streams:[]});
});
test('configured debrid calls provider without exposing token in provider URL',async()=>{
 const token=await seal({services:[{provider:'rd',apiKey:'rd-test-token'}]},secret);
 const old=globalThis.fetch;let headers;
 globalThis.fetch=async(url,opts)=>{
  assert(!url.includes('rd-test-token'));
  headers=opts.headers;
  return Response.json({download:'https://cdn.example.com/video.mkv'});
 };
 try{
  const response=await worker.fetch(request('/c/'+token+'/stream/movie/mirantir:movie:123.json'),
   {DB:db(),CONFIG_KEY:secret});
  const streams=await response.json();
  assert.equal(streams.streams[0].url,'https://cdn.example.com/video.mkv');
  assert.equal(headers.Authorization,'Bearer rd-test-token');
 }finally{globalThis.fetch=old;}
});
test('IMDb stream IDs resolve through Cinemeta to local TMDB links',async()=>{
 const token=await seal({services:[{provider:'rd',apiKey:'rd-test-token'}]},secret);
 const database=db();
 const old=globalThis.fetch;const calls=[];
 globalThis.fetch=async(url,opts)=>{
  calls.push(String(url));
  if(String(url).startsWith('https://v3-cinemeta.strem.io/'))
   return Response.json({meta:{moviedb_id:1078605}});
  return Response.json({download:'https://cdn.example.com/weapons.mkv'});
 };
 try{
  const response=await worker.fetch(request('/c/'+token+'/stream/movie/tt26581740.json'),
   {DB:database,CONFIG_KEY:secret});
  assert.equal((await response.json()).streams[0].url,'https://cdn.example.com/weapons.mkv');
  assert.equal(calls[0],'https://v3-cinemeta.strem.io/meta/movie/tt26581740.json');
  const query=database.queries.find(x=>x.sql.includes('catalogue_links'));
  assert.equal(query.args[2],1078605);
 }finally{globalThis.fetch=old;}
});
test('AllDebrid unlock uses current POST and bearer authentication',async()=>{
 const token=await seal({services:[{provider:'ad',apiKey:'ad-test-token'}]},secret);
 const old=globalThis.fetch;let requestOptions;
 globalThis.fetch=async(url,opts)=>{
  assert.equal(url,'https://api.alldebrid.com/v4/link/unlock');
  requestOptions=opts;
  return Response.json({status:'success',data:{link:'https://cdn.example.com/ad-video.mkv'}});
 };
 try{
  const response=await worker.fetch(request('/c/'+token+'/stream/movie/mirantir:movie:123.json'),
   {DB:db(),CONFIG_KEY:secret});
  assert.equal((await response.json()).streams[0].url,'https://cdn.example.com/ad-video.mkv');
  assert.equal(requestOptions.method,'POST');
  assert.equal(requestOptions.headers.Authorization,'Bearer ad-test-token');
  assert.equal(requestOptions.body.get('link'),'https://example.com/file');
 }finally{globalThis.fetch=old;}
});
test('services are tried in order and resolutions are filtered',async()=>{
 const token=await seal({services:[{provider:'ad',apiKey:'ad-key'},{provider:'rd',apiKey:'rd-key'}],resolutions:['1080p']},secret);
 const database={prepare(sql){const stmt={bind(){return stmt},
  async first(){return {value:'gen1'}},
  async all(){return {results:[{quality:'4K HDR10',hoster_url:'https://example.com/4k'},{quality:'1080p',hoster_url:'https://example.com/hd'}]}}};return stmt}};
 const old=globalThis.fetch;const calls=[];
 globalThis.fetch=async(url,opts)=>{
  calls.push([url,opts.body.get('link')]);
  if(url.includes('alldebrid'))return Response.json({status:'error'});
  return Response.json({download:'https://cdn.example.com/rd.mkv'});
 };
 try{
  const response=await worker.fetch(request('/c/'+token+'/stream/movie/mirantir:movie:1.json'),{DB:database,CONFIG_KEY:secret});
  const {streams}=await response.json();
  assert.equal(streams.length,1);
  assert.equal(streams[0].name,'Mirantir Real-Debrid');
  assert.deepEqual(calls.map(c=>c[1]),['https://example.com/hd','https://example.com/hd']);
  assert(calls[0][0].includes('alldebrid'));
 }finally{globalThis.fetch=old;}
});
function pairingDb(){
 const rows=new Map();
 return {rows,prepare(sql){const args=[];const stmt={bind(...v){args.push(...v);return stmt},
  async run(){
   if(sql.startsWith('DELETE FROM kodi_pairings WHERE expires_at'))return {meta:{changes:0}};
   if(sql.startsWith('INSERT')){rows.set(args[0],{user_code:args[0],device_hash:args[1],config:null,expires_at:args[2]});return {meta:{changes:1}}}
   if(sql.startsWith('UPDATE')){const r=rows.get(args[1]);if(r&&!r.config&&r.expires_at>=args[2]){r.config=args[0];return {meta:{changes:1}}}return {meta:{changes:0}}}
   if(sql.startsWith('DELETE FROM kodi_pairings WHERE user_code')){rows.delete(args[0]);return {meta:{changes:1}}}
  },
  async first(){return [...rows.values()].find(r=>r.device_hash===args[0])||null}};return stmt}};
}
test('Kodi pairing hands the saved profile to Kodi exactly once',async()=>{
 const DB=pairingDb(),env={DB,CONFIG_KEY:secret};
 const pair=await (await worker.fetch(request('/kodi/pair',{method:'POST'}),env)).json();
 assert.match(pair.user_code,/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
 assert.equal(pair.verification_url,'https://stremio.example/link');
 assert(![...DB.rows.values()][0].device_hash.includes(pair.device_code));
 const poll=()=>worker.fetch(request('/kodi/poll',{method:'POST',body:new URLSearchParams({device_code:pair.device_code})}),env).then(r=>r.json());
 assert.equal((await poll()).status,'pending');
 const linkPage=await worker.fetch(request('/link?code='+pair.user_code),env);
 assert.match(await linkPage.text(),new RegExp('value="'+pair.user_code+'"'));
 const saved=await worker.fetch(request('/configure',{method:'POST',
  body:formOf([['kodi',pair.user_code],['provider','ad'],['key_ad','ad-kodi-key'],['res','4k'],['res','1080p'],...cats])}),env);
 assert.match(await saved.text(),/Kodi linked/);
 const result=await poll();
 assert.equal(result.status,'ok');
 assert.deepEqual(result.profile.services,[{provider:'ad',apiKey:'ad-kodi-key'}]);
 assert.deepEqual(result.profile.resolutions,['4k','1080p']);
 assert.equal((await poll()).status,'expired');
});
test('linking from the ready page rejects unknown codes',async()=>{
 const env={DB:pairingDb(),CONFIG_KEY:secret};
 const token=await seal({services:[{provider:'rd',apiKey:'k'}]},secret);
 const response=await worker.fetch(request('/link',{method:'POST',body:new URLSearchParams({token,code:'ZZZZ-ZZZZ'})}),env);
 assert.equal(response.status,400);
 assert.match(await response.text(),/not valid or has expired/);
});
test('AllDebrid PIN is proxied through the Worker',async()=>{
 const old=globalThis.fetch;const calls=[];
 globalThis.fetch=async(url,opts={})=>{
  calls.push(String(url));
  if(String(url).includes('/pin/get'))return Response.json({status:'success',data:{pin:'ABCD',check:'0123456789abcdef',expires_in:600,user_url:'https://alldebrid.com/pin/?pin=ABCD'}});
  assert.equal(opts.body.get('check'),'0123456789abcdef');
  return Response.json({status:'success',data:{activated:true,apikey:'pin-key'}});
 };
 try{
  const pin=await (await worker.fetch(request('/alldebrid/pin',{method:'POST'}),{})).json();
  assert.equal(pin.pin,'ABCD');
  const check=await (await worker.fetch(request('/alldebrid/check',{method:'POST',
   headers:{'Content-Type':'application/json'},body:JSON.stringify({pin:pin.pin,check:pin.check})}),{})).json();
  assert.equal(check.apikey,'pin-key');
  assert.equal(calls[1],'https://api.alldebrid.com/v4/pin/check');
 }finally{globalThis.fetch=old;}
});
