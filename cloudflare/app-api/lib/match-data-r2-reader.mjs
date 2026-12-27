// Workers-compatible immutable reader: no D1 client, lookup or fallback.
import {matchTable,matchRowIdentity,matchDataRowText} from './match-data-r2-format.mjs';
const utf8=new TextEncoder();
export const matchContentHash=async text=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',typeof text==='string'?utf8.encode(text):text))].map(x=>x.toString(16).padStart(2,'0')).join('');
export const validMatchPack=(table,key)=>typeof key==='string'&&new RegExp('^match-data/v2/packs/'+table+'/[a-f0-9]{64}\\.json$').test(key);
export function validateMatchReference(ref){
 if(!ref||ref.kind!=='courtwatch-match-r2'||ref.version!==1)throw Error('match_r2_reference');const d=matchTable(ref.table);
 if(typeof ref.sha256!=='string'||!/^[a-f0-9]{64}$/.test(ref.sha256)||!Number.isSafeInteger(ref.bytes)||ref.bytes<1||ref.bytes>64*1024*1024||!Array.isArray(ref.keys)||ref.keys.length!==d.keys.length||ref.keys.some(k=>typeof k!=='string'||!k||k.length>4096)||!(ref.pack===null||validMatchPack(ref.table,ref.pack))||Object.keys(ref).some(k=>!['kind','version','table','sha256','bytes','keys','pack'].includes(k)))throw Error('match_r2_reference');return ref;
}
export async function matchReference(table,row,{pack=null}={}){const text=matchDataRowText(table,row);return validateMatchReference({kind:'courtwatch-match-r2',version:1,table,sha256:await matchContentHash(text),bytes:utf8.encode(text).length,keys:matchRowIdentity(table,row),pack});}
async function inflate(value,max){
 if(value?.encoding!=='gzip-base64'||typeof value.encoded!=='string'||value.encoded.length>100*1024*1024||!Number.isSafeInteger(value.bytes)||value.bytes<1||value.bytes>max)throw Error('match_r2_encoding');
 const compressed=Uint8Array.from(atob(value.encoded),c=>c.charCodeAt(0)),reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value:part}=await reader.read();if(done)break;size+=part.length;if(size>value.bytes)throw Error('match_r2_size');chunks.push(part);}}catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
 if(size!==value.bytes)throw Error('match_r2_size');const out=new Uint8Array(size);let offset=0;for(const c of chunks){out.set(c,offset);offset+=c.length;}
 if(await matchContentHash(out)!==value.sha256)throw Error('match_r2_integrity');return new TextDecoder('utf-8',{fatal:true}).decode(out);
}
// Per-isolate, per-binding. Never retain promises, handles, user responses or mutable lookups.
const warmBuckets=new WeakMap();
function warmRows(archive,metrics){
 let pool=warmBuckets.get(archive);
 if(!pool){pool={entries:new Map(),bytes:0};warmBuckets.set(archive,pool);}
 const drop=key=>{const old=pool.entries.get(key);if(old){pool.bytes-=old.size;pool.entries.delete(key);}};
 return {
  get(key){
   const entry=pool.entries.get(key);
   if(!entry)return;
   if(Date.now()>=entry.expires){drop(key);return;}
   pool.entries.delete(key);pool.entries.set(key,entry);
   metrics.hits++;return entry.text;
  },
  save(key,text){
   const size=2*(text.length+key.length)+128;
   if(size>256*1024)return;
   drop(key);
   while(pool.bytes+size>6*1024*1024||pool.entries.size>=4096)drop(pool.entries.keys().next().value);
   pool.entries.set(key,{text,size,expires:Date.now()+300000});pool.bytes+=size;
  }
 };
}
export function createMatchR2Reader(archive,{onStorage,warmMetrics}={}){
 const shared=warmMetrics&&archive?.get?warmRows(archive,warmMetrics):null;
 const fetchObject=key=>{if(warmMetrics)warmMetrics.gets++;return archive.get(key);};
 const cache=new Map(),pending=new Map();let cacheBytes=0;
 function pack(table,key){
  if(cache.has(key))return Promise.resolve(cache.get(key).value);
  if(pending.has(key))return pending.get(key);
  const task=loadPack(table,key);pending.set(key,task);
  task.then(()=>pending.delete(key),()=>pending.delete(key));return task;
 }
 async function loadPack(table,key){
  if(cache.has(key))return cache.get(key).value;const object=await fetchObject(key);if(!object)throw Error('match_r2_missing');const envelope=await object.json();
  if(envelope?.version!==2||envelope.table!==table||key!==`match-data/v2/packs/${table}/${envelope.sha256}.json`)throw Error('match_r2_identity');
  const text=await inflate(envelope,70*1024*1024),data=JSON.parse(text);
  if(data.version!==2||data.table!==table||!(data.previous===null||validMatchPack(table,data.previous))||!Array.isArray(data.rowTexts)||data.rowTexts.length<1||data.rowTexts.length>50||JSON.stringify(data)!==text)throw Error('match_r2_pack');
  const rows=new Map(),identities=new Set();for(const text of data.rowTexts){if(typeof text!=='string')throw Error('match_r2_pack');const item=JSON.parse(text);if(item.table!==table||matchDataRowText(table,item.row)!==text)throw Error('match_r2_identity');const id=JSON.stringify(matchRowIdentity(table,item.row));if(identities.has(id))throw Error('match_r2_duplicate');identities.add(id);rows.set(await matchContentHash(text),{row:item.row,text});}
  // Request-local decoded cache: small packs only, up to 4 MiB total.
  if(envelope.bytes<=1024*1024){while(cacheBytes+envelope.bytes>4*1024*1024&&cache.size){const first=cache.keys().next().value;cacheBytes-=cache.get(first).bytes;cache.delete(first);}cache.set(key,{value:rows,bytes:envelope.bytes});cacheBytes+=envelope.bytes;}return rows;
 }
 return{
  async read(reference){return resolve(reference,false);},
  async readShort(token){return resolve(decodeShort(token),true);}
 };
 async function resolve(reference,short){
  const ref=short?reference:validateMatchReference(reference);if(!archive?.get)throw Error('match_r2_required');let item;
  const cacheKey=shared&&JSON.stringify([ref.table,ref.pack||null,ref.sha256]);
  const saved=shared?.get(cacheKey);
  if(saved)item={text:saved,row:JSON.parse(saved).row};
  else if(ref.pack){item=(await pack(ref.table,ref.pack)).get(ref.sha256);if(!item)throw Error('match_r2_row_missing');}
  else{const object=await fetchObject(`match-data/v1/objects/${ref.table}/${ref.sha256}.json`);if(!object)throw Error('match_r2_missing');const value=await object.json();if(value?.version!==1||value.table!==ref.table||value.sha256!==ref.sha256||value.bytes!==ref.bytes)throw Error('match_r2_identity');const text=await inflate(value,64*1024*1024),stored=JSON.parse(text);if(stored.table!==ref.table||matchDataRowText(ref.table,stored.row)!==text)throw Error('match_r2_identity');item={text,row:stored.row};}
  if(utf8.encode(item.text).length!==ref.bytes||!short&&JSON.stringify(matchRowIdentity(ref.table,item.row))!==JSON.stringify(ref.keys))throw Error('match_r2_identity');if(!saved)shared?.save(cacheKey,item.text);onStorage?.(ref.pack?'r2-pack':'r2-single');return structuredClone(item.row);
 }
}
// The canonical SHA-256 binds all columns, including the native keys.
const codes={matches:'m',results:'r',schedules:'s',match_participants:'p'};
const encodeHash=h=>btoa(String.fromCharCode(...h.match(/../g).map(x=>parseInt(x,16)))).replace(/=$/,'');
function decodeHash(s){
 if(!/^[A-Za-z0-9+/]{43}$/.test(s))throw Error('match_short_hash');
 const h=Array.from(atob(s+'='),c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
 if(encodeHash(h)!==s)throw Error('match_short_hash');
 return h;
}
export function shortToken(reference){
 const r=validateMatchReference(reference);
 return '2'+codes[r.table]+r.bytes+'.'+encodeHash(r.sha256)+(r.pack?'.'+encodeHash(r.pack.slice(-69,-5)):'');
}
function decodeShort(token){
 if(typeof token!=='string'||token.length>100)throw Error('match_short_invalid');
 const m=/^2([mrsp])([1-9][0-9]{0,7})[.]([A-Za-z0-9+/]{43})(?:[.]([A-Za-z0-9+/]{43}))?$/.exec(token);
 if(!m||Number(m[2])>67108864)throw Error('match_short_invalid');
 const table=Object.keys(codes).find(k=>codes[k]===m[1]);
 return {table,bytes:Number(m[2]),sha256:decodeHash(m[3]),pack:m[4]?'match-data/v2/packs/'+table+'/'+decodeHash(m[4])+'.json':null};
}
export async function matchR2ReadResponse(request,env,{authorized=false}={}){
 const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(!env.ADMIN_TOKEN)return response({error:'admin_not_configured'},503);if(!authorized)return response({error:'authentication_required'},401);if(request.method!=='POST')return response({error:'method_not_allowed'},405);
 let reference;const reader=request.body?.getReader();if(!reader)return response({error:'reference_required'},400);let size=0,bytes=[];
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>16384){await reader.cancel();return response({error:'reference_too_large'},413);}bytes.push(...part.value);}reference=validateMatchReference(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(bytes))));}catch{return response({error:'invalid_reference'},400);}finally{reader.releaseLock();}
 try{return response({storage:'r2',table:reference.table,row:await createMatchR2Reader(env.ARCHIVE).read(reference)});}catch{return response({error:'match_r2_read_failed'},503);}
}
