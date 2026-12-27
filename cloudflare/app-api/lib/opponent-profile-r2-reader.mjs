import {profileArchiveKey,profileSourceText,parseProfileReference} from './opponent-profile-r2-format.mjs';
async function decodeGzip(encoded,expected){
 const compressed=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
 const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')),reader=stream.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>expected)throw Error('opponent_profile_r2_size');chunks.push(value);}}
 catch(error){await reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
 if(size!==expected)throw Error('opponent_profile_r2_size');
 const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}return bytes;
}
const digest=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
// App reads opt in. Audits and publication always use the physical reader below.
// A D1-selected reference (including its metadata) selects the exact cached version.
const warmProfiles=new WeakMap();
export async function readOpponentProfilePayload(row,{archive,requireR2=false,onStorage,warmMetrics}={}){
 if(!warmMetrics||!archive?.get||!parseProfileReference(row.payload))return readPhysicalProfile(row,{archive,requireR2,onStorage});
 const key=JSON.stringify(['circuit','source_player_id','normalized_name','display_name','updated_at','payload'].map(field=>[Object.hasOwn(row,field),row[field]]));
 if(key.length>8192)return readPhysicalProfile(row,{archive,requireR2,onStorage});
 let pool=warmProfiles.get(archive);
 if(!pool){pool={entries:new Map(),pending:new Map(),bytes:0};warmProfiles.set(archive,pool);}
 const drop=k=>{const entry=pool.entries.get(k);if(entry){pool.bytes-=entry.size;pool.entries.delete(k);}};
 const saved=pool.entries.get(key);
 if(saved&&saved.expires>Date.now()){
  pool.entries.delete(key);pool.entries.set(key,saved);warmMetrics.hits++;onStorage?.('r2');return saved.payload;
 }
 if(saved)drop(key);
 let task=pool.pending.get(key);
 if(task)warmMetrics.coalesced=(warmMetrics.coalesced||0)+1;
 else{
  warmMetrics.gets++;
  task=readPhysicalProfile(row,{archive,requireR2}).then(payload=>{
   const size=2*(key.length+payload.length)+128;
   if(size<=512*1024){
    while(pool.bytes+size>6*1024*1024||pool.entries.size>=512)drop(pool.entries.keys().next().value);
    pool.entries.set(key,{payload,size,expires:Date.now()+300000});pool.bytes+=size;
   }
   return payload;
  });
  pool.pending.set(key,task);
 }
 try{const payload=await task;onStorage?.('r2');return payload;}
 finally{if(pool.pending.get(key)===task)pool.pending.delete(key);}
}
async function readPhysicalProfile(row,{archive,requireR2=false,onStorage}={}){
 const reference=parseProfileReference(row.payload);
 if(reference){
  if(!archive)throw Error('opponent_profile_r2_required');
  for(const field of ['circuit','source_player_id'])if(row[field]!==undefined&&row[field]!==reference[field])throw Error('opponent_profile_r2_identity');
  const object=await archive.get(profileArchiveKey(reference.circuit,reference.source_player_id,reference.sha256));if(!object)throw Error('opponent_profile_r2_missing');
  const value=await object.json();
  if(value?.version!==1||value.table!=='opponent_entry_profiles'||value.circuit!==reference.circuit||value.sourcePlayerId!==reference.source_player_id||value.sha256!==reference.sha256||value.bytes!==reference.bytes||value.encoding!=='gzip-base64'||typeof value.encoded!=='string')throw Error('opponent_profile_r2_identity');
  const bytes=await decodeGzip(value.encoded,reference.bytes);if(await digest(bytes)!==reference.sha256)throw Error('opponent_profile_r2_integrity');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),stored=JSON.parse(text);if(profileSourceText(stored)!==text||parseProfileReference(stored.payload))throw Error('opponent_reference_nested');
  for(const field of ['circuit','source_player_id','normalized_name','display_name','updated_at'])if(row[field]!==undefined&&row[field]!==stored[field])throw Error('opponent_profile_r2_identity');
  if(stored.circuit!==reference.circuit||stored.source_player_id!==reference.source_player_id)throw Error('opponent_profile_r2_identity');
  onStorage?.('r2');return stored.payload;
 }
 const text=profileSourceText(row),expected=new TextEncoder().encode(text),hash=await digest(expected);
 if(!archive){if(requireR2)throw Error('opponent_profile_r2_required');onStorage?.('d1');return row.payload;}
 const object=await archive.get(profileArchiveKey(row.circuit,row.source_player_id,hash));
 // Temporary legacy path only for an absent object. Access/corruption never fall back.
 if(!object){if(requireR2)throw Error('opponent_profile_r2_missing');onStorage?.('d1');return row.payload;}
 const value=await object.json();
 if(value?.version!==1||value.table!=='opponent_entry_profiles'||value.circuit!==row.circuit||value.sourcePlayerId!==row.source_player_id||value.sha256!==hash||value.bytes!==expected.length||value.encoding!=='gzip-base64'||typeof value.encoded!=='string')throw Error('opponent_profile_r2_identity');
 const bytes=await decodeGzip(value.encoded,expected.length);
 if(await digest(bytes)!==hash||bytes.some((v,i)=>v!==expected[i]))throw Error('opponent_profile_r2_integrity');
 const decoded=new TextDecoder('utf-8',{fatal:true}).decode(bytes),stored=JSON.parse(decoded);
 onStorage?.('r2');return stored.payload;
}
