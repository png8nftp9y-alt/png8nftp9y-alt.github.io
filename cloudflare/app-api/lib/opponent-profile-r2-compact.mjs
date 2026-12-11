// D1_WRITE_POLICY: incremental. Exact verified payload replacement; identities never change.
import {createHash} from 'node:crypto';
import {profileSourceText,profileReference,parseProfileReference} from './opponent-profile-r2-format.mjs';
import {readOpponentProfilePayload} from './opponent-profile-r2-reader.mjs';
import {buildIncrementalSyncPlan} from './d1-incremental-sync.mjs';
export const PROFILE_REFERENCE_MODE='r2-reference-v1';
const invalidReference=`CASE WHEN json_valid(payload) THEN
 json_extract(payload,'$."$courtwatchProfileR2"') IS NOT 1
 OR json_extract(payload,'$.circuit') IS NOT circuit OR json_extract(payload,'$.source_player_id') IS NOT source_player_id
 OR length(COALESCE(json_extract(payload,'$.sha256'),''))<>64 OR json_extract(payload,'$.sha256') GLOB '*[^a-f0-9]*'
 OR json_type(payload,'$.bytes') IS NOT 'integer' OR json_extract(payload,'$.bytes')<1 OR json_extract(payload,'$.bytes')>1000000000
 ELSE 1 END`;
export const LEGACY_PROFILES_SQL='SELECT COUNT(*) AS remaining FROM opponent_entry_profiles WHERE '+invalidReference;
export const PROFILE_COMPACT_SQL='UPDATE opponent_entry_profiles SET payload=? WHERE circuit=? AND source_player_id=? AND normalized_name=? AND display_name=? AND updated_at=? AND payload=? RETURNING circuit,source_player_id';
export async function planCompactProfile(row,{archive}){
 await readOpponentProfilePayload(row,{archive,requireR2:true});
 if(parseProfileReference(row.payload))return{row,reference:row.payload,alreadyCompact:true};
 const text=profileSourceText(row),hash=createHash('sha256').update(text).digest('hex'),reference=profileReference(row,hash,Buffer.byteLength(text));
 return{row,reference,alreadyCompact:false};
}
export async function compactProfile(row,options){
 // One complete immutable-object proof, followed immediately by the exact CAS.
 return replaceVerifiedProfile(await planCompactProfile(row,options),options);
}
export async function applyCompactProfile(plan,options){
 const {archive}=options;
 // A new readback immediately before the exact conditional replacement.
 const fresh=await planCompactProfile(plan.row,{archive});if(fresh.reference!==plan.reference)throw Error('opponent_compact_proof_changed');
 return replaceVerifiedProfile(fresh,options);
}
const transient=error=>error?.retryable===true||['TimeoutError','AbortError'].includes(error?.name)||(error instanceof TypeError&&error.message==='fetch failed')||/runtime_archive_d1_failed:http_(408|429|500|502|503|504):|runtime_archive_d1_failed:http_200:codes_(7429|7500)(?:,|$)/.test(error?.message||'');
async function replaceVerifiedProfile(fresh,{query,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),log=message=>console.warn(message),attempts=10}){
 const {row,reference}=fresh;
 const delta=buildIncrementalSyncPlan({current:[{key:row.circuit+'|'+row.source_player_id,payload:row.payload}],incoming:[{key:row.circuit+'|'+row.source_player_id,payload:reference}],keyOf:r=>r.key,sourceComplete:true});
 if(!delta.writes)return{changed:false};
 let reconcile=false;
 for(let attempt=0;;attempt++){
  try{
   if(reconcile){
    const current=(await query('SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE circuit=? AND source_player_id=?',[row.circuit,row.source_player_id]))[0];
    const metadata=['circuit','source_player_id','normalized_name','display_name','updated_at'];
    if(!current||metadata.some(key=>current[key]!==row[key]))throw Error('opponent_compact_concurrent_change');
    if(current.payload===reference)break; // Prior request committed; never repeat it.
    if(current.payload!==row.payload)throw Error('opponent_compact_concurrent_change');
   }
   const changed=await query(PROFILE_COMPACT_SQL,[reference,row.circuit,row.source_player_id,row.normalized_name,row.display_name,row.updated_at,row.payload]);
   if(changed.length!==1||changed[0].circuit!==row.circuit||changed[0].source_player_id!==row.source_player_id)throw Error('opponent_compact_concurrent_change');
   break;
  }catch(error){
   if(!transient(error)||attempt>=attempts-1)throw error;
   reconcile=true;
   const delay=Math.min(30000,2000*2**attempt);
   log('OPPONENT_COMPACT_RETRY attempt='+(attempt+2)+'/'+attempts+' delayMs='+delay);
   await sleep(delay);
  }
 }
 return{changed:true,sourceBytes:Buffer.byteLength(row.payload),referenceBytes:Buffer.byteLength(reference)};
}
export async function activateProfileReferences({query}){
 const count=await query(LEGACY_PROFILES_SQL);if(Number(count[0]?.remaining)!==0)throw Error('opponent_compact_legacy_rows_remain');
 const current=await query("SELECT value FROM app_state WHERE key='opponentProfileStorage'");
 const delta=buildIncrementalSyncPlan({current:current.length?[{key:'opponentProfileStorage',value:current[0].value}]:[],incoming:[{key:'opponentProfileStorage',value:PROFILE_REFERENCE_MODE}],keyOf:r=>r.key,sourceComplete:true});
 if(delta.writes)await query(`INSERT INTO app_state(key,value,updated_at) SELECT 'opponentProfileStorage',?,datetime('now') WHERE NOT EXISTS(SELECT 1 FROM opponent_entry_profiles WHERE ${invalidReference}) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE value IS NOT excluded.value`,[PROFILE_REFERENCE_MODE]);
 if((await query("SELECT value FROM app_state WHERE key='opponentProfileStorage'"))[0]?.value!==PROFILE_REFERENCE_MODE)throw Error('opponent_compact_activation_failed');
 return{status:'references_active'};
}
