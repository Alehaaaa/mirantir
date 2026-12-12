import {getLinks} from './catalogue.js';
import {mediaId} from './protocol.js';
import {PROVIDERS,resolutionOf} from './profile.js';
const allowed=(link,profile)=>profile.resolutions.includes(resolutionOf(link.quality));
async function unlock(link,service){
 let response;
 if(service.provider==='rd'){
  response=await fetch('https://api.real-debrid.com/rest/1.0/unrestrict/link',{
   method:'POST',headers:{Authorization:'Bearer '+service.apiKey,'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({link}),signal:AbortSignal.timeout(12000)});
 }else{
  response=await fetch('https://api.alldebrid.com/v4/link/unlock',{
   method:'POST',headers:{Authorization:'Bearer '+service.apiKey,
    'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({link}),signal:AbortSignal.timeout(12000)});
 }
 if(!response.ok)return null;
 const data=await response.json();
 const target=service.provider==='rd'?data.download:(data.status==='success'?data.data?.link:null);
 return typeof target==='string'&&/^https?:\/\//i.test(target)?target:null;
}
/** Try the user's services in their chosen order; the first that unlocks wins. */
async function unlockAny(link,services){
 for(const service of services){
  try{
   const url=await unlock(link,service);
   if(url)return {url,service};
  }catch{ /* Fall through to the next service. */ }
 }
 return null;
}
async function resolveId(type,id){
 if(id?.startsWith('mirantir:'))return id;
 const match=/^(tt\d{5,12})(?::(\d{1,4}):(\d{1,4}))?$/.exec(id||'');
 if(!match||(type==='movie'&&match[2]!==undefined))return null;
 try{
  const response=await fetch('https://v3-cinemeta.strem.io/meta/'+type+'/'+match[1]+'.json',{
   headers:{Accept:'application/json'},signal:AbortSignal.timeout(6000)});
  if(!response.ok)return null;
  const data=await response.json();
  const tmdb=Number(data.meta?.moviedb_id);
  if(!Number.isSafeInteger(tmdb)||tmdb<1)return null;
  return mediaId(type,tmdb)+(match[2]===undefined?'':':'+Number(match[2])+':'+Number(match[3]));
 }catch{return null;}
}
export async function getStreams(db,type,id,profile){
 if(!profile?.services?.length)return {streams:[]};
 const resolved=await resolveId(type,id);
 if(!resolved)return {streams:[]};
 const entries=(await getLinks(db,type,resolved)).filter(x=>allowed(x,profile)).slice(0,5);
 const streams=[];
 for(const e of entries){
  const hit=await unlockAny(e.hoster_url,profile.services);
  if(hit)streams.push({name:'Mirantir '+PROVIDERS[hit.service.provider].name,
   title:[e.quality,e.audio,e.info].filter(Boolean).join(' • ').slice(0,180),url:hit.url});
 }
 return {streams};
}
