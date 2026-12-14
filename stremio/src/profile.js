// User configuration ("profile") shared by Stremio and the Kodi pairing flow.
export const PROVIDERS={
 ad:{id:'ad',name:'AllDebrid',hint:'Recommended · fast, PIN login',keyUrl:'https://alldebrid.com/apikeys/'},
 rd:{id:'rd',name:'Real-Debrid',hint:'Private API token',keyUrl:'https://real-debrid.com/apitoken'}
};
export const RESOLUTIONS=[
 {id:'dv',label:'Dolby Vision'},
 {id:'4k',label:'4K / UHD'},
 {id:'1080p',label:'1080p'},
 {id:'720p',label:'720p / HD'},
 {id:'sd',label:'SD'},
 {id:'other',label:'Other'}
];
export const CATALOGS=[
 {id:'mirantir-movies',type:'movie',name:'Mirantir • Movies'},
 {id:'mirantir-series',type:'series',name:'Mirantir • Series'}
];
const RES_IDS=RESOLUTIONS.map(r=>r.id),CAT_IDS=CATALOGS.map(c=>c.id);
export const DEFAULT_PROFILE=Object.freeze({services:[],resolutions:RES_IDS.filter(r=>r!=='dv'),catalogs:CAT_IDS});

// Same tiers as the Kodi add-on's quality.py, so both clients filter alike.
export function resolutionOf(quality){
 const q=String(quality||'').toUpperCase();
 if(/\bDV\b|DOLBY[ .-]?VISION/.test(q))return 'dv';
 if(/4K|2160|UHD/.test(q))return '4k';
 if(q.includes('1080'))return '1080p';
 if(q.startsWith('HD')||q.includes('720'))return '720p';
 if(/\bSD\b|480|360/.test(q))return 'sd';
 return 'other';
}

/** Validate and normalise any stored profile (v1 or v2) to the v2 shape. */
export function normalizeProfile(raw){
 if(!raw||typeof raw!=='object')return null;
 if(raw.v===1){
  if(!PROVIDERS[raw.provider]||typeof raw.apiKey!=='string')return null;
  return normalizeProfile({v:2,services:[{provider:raw.provider,apiKey:raw.apiKey}],
   resolutions:RES_IDS.filter(r=>!(raw.hide4k&&r==='4k')&&!(raw.hideDv&&r==='dv')),catalogs:CAT_IDS});
 }
 if(raw.v!==2||!Array.isArray(raw.services))return null;
 const seen=new Set(),services=[];
 for(const s of raw.services.slice(0,Object.keys(PROVIDERS).length)){
  if(!PROVIDERS[s?.provider]||seen.has(s.provider))return null;
  if(typeof s.apiKey!=='string'||!s.apiKey||s.apiKey.length>512)return null;
  seen.add(s.provider);services.push({provider:s.provider,apiKey:s.apiKey});
 }
 const pick=(list,allowed)=>Array.isArray(list)?allowed.filter(x=>list.includes(x)):allowed;
 return {v:2,services,resolutions:pick(raw.resolutions,RES_IDS),catalogs:pick(raw.catalogs,CAT_IDS)};
}
