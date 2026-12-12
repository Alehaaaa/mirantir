// Kodi pairing: a device-code flow so the Kodi add-on can import the profile
// made on /configure without typing API keys on a TV remote.
import {unseal} from './security.js';
export const PAIR_TTL=600,PAIR_INTERVAL=5;
const ALPHABET='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const now=()=>Math.floor(Date.now()/1000);
const randomCode=()=>[...crypto.getRandomValues(new Uint8Array(8))].map(b=>ALPHABET[b%ALPHABET.length]).join('');
const randomSecret=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
 .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
async function sha256(text){
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
 return [...digest].map(b=>b.toString(16).padStart(2,'0')).join('');
}
/** Canonical 8-character code, or '' when the input cannot be one. */
export function normalizeCode(value){
 const code=String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 return code.length===8&&[...code].every(c=>ALPHABET.includes(c))?code:'';
}
export const formatCode=code=>code.slice(0,4)+'-'+code.slice(4);

export async function startPairing(env,origin){
 const deviceCode=randomSecret(),hash=await sha256(deviceCode),expires=now()+PAIR_TTL;
 await env.DB.prepare('DELETE FROM kodi_pairings WHERE expires_at<?').bind(now()).run();
 for(let attempt=0;attempt<4;attempt++){
  const code=randomCode();
  try{
   await env.DB.prepare('INSERT INTO kodi_pairings(user_code,device_hash,config,expires_at) VALUES(?,?,NULL,?)')
    .bind(code,hash,expires).run();
   return {device_code:deviceCode,user_code:formatCode(code),verification_url:origin+'/link',
    verification_url_complete:origin+'/link?code='+code,expires_in:PAIR_TTL,interval:PAIR_INTERVAL};
  }catch{ /* Code collision: try another. */ }
 }
 throw new Error('Could not allocate a pairing code');
}

/** Attach an encrypted configuration token to a waiting Kodi. */
export async function attachConfig(env,userCode,token){
 const code=normalizeCode(userCode);
 if(!code||!env.DB||!(await unseal(token,env.CONFIG_KEY)))return false;
 const result=await env.DB.prepare(
  'UPDATE kodi_pairings SET config=? WHERE user_code=? AND expires_at>=? AND config IS NULL')
  .bind(token,code,now()).run();
 return (result?.meta?.changes||0)>0;
}

/** Kodi polls with its secret device code; the profile is handed over once. */
export async function pollPairing(env,deviceCode){
 if(!/^[\w-]{20,100}$/.test(deviceCode||''))return {status:'invalid'};
 const hash=await sha256(deviceCode);
 const row=await env.DB.prepare('SELECT user_code,config,expires_at FROM kodi_pairings WHERE device_hash=?')
  .bind(hash).first();
 if(!row||row.expires_at<now())return {status:'expired'};
 if(!row.config)return {status:'pending'};
 await env.DB.prepare('DELETE FROM kodi_pairings WHERE user_code=?').bind(row.user_code).run();
 const profile=await unseal(row.config,env.CONFIG_KEY);
 if(!profile)return {status:'expired'};
 return {status:'ok',profile:{services:profile.services,resolutions:profile.resolutions,catalogs:profile.catalogs}};
}
