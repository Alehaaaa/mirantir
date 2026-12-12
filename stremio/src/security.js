import {normalizeProfile} from './profile.js';
const encoder=new TextEncoder(),decoder=new TextDecoder();
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
async function key(secret){
 if(!secret||secret.length<32)throw new Error('CONFIG_KEY must be at least 32 characters');
 const digest=await crypto.subtle.digest('SHA-256',encoder.encode(secret));
 return crypto.subtle.importKey('raw',digest,'AES-GCM',false,['encrypt','decrypt']);
}
/** Encrypt a profile; plain objects without `v` default to the v2 shape. */
export async function seal(config,secret){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const value=encoder.encode(JSON.stringify({v:2,...config}));
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(secret),value));
 return b64(new Uint8Array([...iv,...cipher]));
}
/** Decrypt a token into a normalised v2 profile, or null. v1 tokens keep working. */
export async function unseal(token,secret){
 if(!/^[\w-]{35,2000}$/.test(token||''))return null;
 try{
  const value=bytes(token);
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:value.slice(0,12)},await key(secret),value.slice(12));
  return normalizeProfile(JSON.parse(decoder.decode(plain)));
 }catch{return null;}
}
