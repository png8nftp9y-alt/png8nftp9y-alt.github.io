// D1_READ_ONLY: guarded. Copy only; no application cutover or D1 changes.
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
export const OPPONENT_ARCHIVE_DATABASE='cc3b23ac-7f90-4a4d-9ec3-44f0f22e6fda';
export const OPPONENT_ARCHIVE_CHECKPOINT='opponent-profiles/v1/progress/archive.json';
const fields=['circuit','source_player_id','normalized_name','display_name','payload','updated_at'];
const sha=text=>createHash('sha256').update(text).digest('hex');
function assertIdentity(circuit,id){if(typeof circuit!=='string'||!circuit||circuit.length>128||typeof id!=='string'||!id||id.length>1024)throw Error('opponent_archive_identity');}
export function profileArchiveKey(circuit,id,hash){
 assertIdentity(circuit,id);if(!/^[a-f0-9]{64}$/.test(hash))throw Error('opponent_archive_hash');
 return 'opponent-profiles/v1/'+hash+'/'+encodeURIComponent(circuit)+'/'+encodeURIComponent(id)+'.json';
}
function sourceText(row){
 if(!row||fields.some(k=>typeof row[k]!=='string'))throw Error('opponent_archive_row');
 assertIdentity(row.circuit,row.source_player_id);
 const payload=JSON.parse(row.payload);if(!payload||Array.isArray(payload)||typeof payload!=='object')throw Error('opponent_archive_payload');
 return JSON.stringify(Object.fromEntries(fields.map(k=>[k,row[k]])));
}
function verify(object,{row,text,hash}){
 if(object?.version!==1||object.table!=='opponent_entry_profiles'||object.circuit!==row.circuit||object.sourcePlayerId!==row.source_player_id||object.sha256!==hash||object.encoding!=='gzip-base64'||object.bytes!==Buffer.byteLength(text)||typeof object.encoded!=='string')throw Error('opponent_archive_object_identity');
 const bytes=gunzipSync(Buffer.from(object.encoded,'base64'),{maxOutputLength:object.bytes+1});
 if(bytes.length!==object.bytes||sha(bytes)!==hash||!bytes.equals(Buffer.from(text)))throw Error('opponent_archive_object_integrity');
 return object;
}
export async function archiveOpponentProfile({archive,row}){
 const text=sourceText(row),hash=sha(text),key=profileArchiveKey(row.circuit,row.source_player_id,hash),proof={row,text,hash};
 const prior=await archive.get(key);let copied=false;
 if(prior)verify(await prior.json(),proof);
 else{
  const object={version:1,table:'opponent_entry_profiles',circuit:row.circuit,sourcePlayerId:row.source_player_id,sha256:hash,bytes:Buffer.byteLength(text),encoding:'gzip-base64',encoded:gzipSync(Buffer.from(text)).toString('base64')};
  await archive.put(key,JSON.stringify(object));copied=true;
  const stored=await archive.get(key);if(!stored)throw Error('opponent_archive_readback_missing');verify(await stored.json(),proof);
 }
 return{copied,bytes:Buffer.byteLength(text),payloadBytes:Buffer.byteLength(row.payload),key};
}
const MAX_PENDING=1000;
function issue(error){
 const message=String(error?.message||'');
 if(/credentials_missing|http_40[13]/.test(message))return{fatal:true,code:'credentials_or_access_denied'};
 const code=message.match(/opponent_archive_[a-z_]+|runtime_private_r2_failed:[A-Z]+:http_\d+/)?.[0]||'profile_copy_or_integrity_failed';
 return{fatal:false,code};
}
function options({concurrency=4,maxAttempts=3,sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 if(!Number.isInteger(concurrency)||concurrency<1||concurrency>4||!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>3||typeof sleep!=='function')throw Error('opponent_archive_worker_options');
 return{concurrency,maxAttempts,sleep};
}
async function copyRows(rows,archive,settings){
 const {concurrency,maxAttempts,sleep}=options(settings),results=new Array(rows.length);let next=0,fatal=null;
 async function worker(){
  while(!fatal){const index=next++;if(index>=rows.length)return;const row=rows[index];
   for(let attempt=1;attempt<=maxAttempts;attempt++){
    try{results[index]={row,result:await archiveOpponentProfile({archive,row}),attempts:attempt};break;}
    catch(error){const info=issue(error);if(info.fatal){fatal=Error('opponent_archive_'+info.code);break;}
     if(attempt===maxAttempts){results[index]={row,error:info.code,attempts:attempt};break;}
     await sleep(1000*2**(attempt-1));
    }
   }
  }
 }
 // Always settle in-flight workers before returning or throwing. No background writes.
 await Promise.allSettled(Array.from({length:Math.min(concurrency,rows.length)},worker)).then(settled=>{for(const r of settled)if(r.status==='rejected')fatal??=r.reason;});
 if(fatal)throw fatal;
 return results;
}
export function validateProfileCheckpoint(prior){
 if(prior===null)return null;
 if(![1,2].includes(prior?.version)||prior.databaseId!==OPPONENT_ARCHIVE_DATABASE||prior.table!=='opponent_entry_profiles'||typeof prior.done!=='boolean'||!Array.isArray(prior.cursor)||prior.cursor.length!==2||prior.cursor.some(v=>typeof v!=='string')||!Number.isSafeInteger(prior.examined)||prior.examined<0||!Number.isSafeInteger(prior.totalAtStart)||prior.totalAtStart<0)throw Error('opponent_archive_checkpoint');
 if(prior.cursor[0]!==''||prior.cursor[1]!=='')assertIdentity(...prior.cursor);
 else if(prior.examined!==0)throw Error('opponent_archive_checkpoint');
 if(prior.version===2){
  if(typeof prior.scanDone!=='boolean'||!Array.isArray(prior.pending)||prior.pending.length>MAX_PENDING+20||prior.done!==(prior.scanDone&&prior.pending.length===0))throw Error('opponent_archive_checkpoint');
  const seen=new Set();for(const p of prior.pending){assertIdentity(p.circuit,p.source_player_id);const k=JSON.stringify([p.circuit,p.source_player_id]);if(seen.has(k)||typeof p.error!=='string'||p.error.length>128)throw Error('opponent_archive_checkpoint');seen.add(k);}
 }
 return prior;
}
export async function archiveOpponentBatch({query,archive,cursor=['',''],limit=10,tolerateErrors=false,...settings}){
 options(settings);
 if(!Array.isArray(cursor)||cursor.length!==2||cursor.some(v=>typeof v!=='string')||!Number.isInteger(limit)||limit<1||limit>20)throw Error('opponent_archive_cursor');
 const rows=await query('SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE (circuit,source_player_id)>(?,?) ORDER BY circuit,source_player_id LIMIT ?',[...cursor,limit]);
 if(!Array.isArray(rows)||rows.length>limit)throw Error('opponent_archive_page');
 const results=await copyRows(rows,archive,settings);let copied=0,bytes=0,payloadBytes=0;
 for(const r of results)if(r.result){copied+=Number(r.result.copied);bytes+=r.result.bytes;payloadBytes+=r.result.payloadBytes;}
 if(!tolerateErrors&&results.some(r=>r.error))throw Error(results.find(r=>r.error).error);
 const last=rows.at(-1),next=last?[last.circuit,last.source_player_id]:cursor;
 if(rows.length&&next[0]===cursor[0]&&next[1]===cursor[1])throw Error('opponent_archive_nonadvancing_page');
 return{cursor:next,examined:rows.length,copied,bytes,payloadBytes,done:rows.length<limit,results};
}
export async function runOpponentArchive({query,archive,reset=false,onProgress=async()=>{},...settings}){
 const config=options(settings);
 const object=await archive.get(OPPONENT_ARCHIVE_CHECKPOINT),prior=validateProfileCheckpoint(object?await object.json():null);
 const resuming=!reset&&prior&&!prior.done;
 let cursor=resuming?prior.cursor:['',''],examined=resuming?prior.examined:0,scanDone=resuming?(prior.scanDone??prior.done):false;
 // A reset never erases failures left by another partial pass.
 const key=r=>JSON.stringify([r.circuit,r.source_player_id]),pending=new Map((prior?.pending||[]).map(r=>[key(r),r]));
 const totals=await query('SELECT COUNT(*) AS total FROM opponent_entry_profiles');
 const currentTotal=Number(totals[0]?.total);if(!Number.isSafeInteger(currentTotal)||currentTotal<0)throw Error('opponent_archive_total');
 const totalAtStart=resuming?prior.totalAtStart:currentTotal;
 const report={status:'running',scope:'opponent_entry_profiles_copy_only',resumed:Boolean(resuming),currentTotal,totalAtStart,concurrency:config.concurrency,maxProfileAttempts:config.maxAttempts,examinedThisRun:0,copiedThisRun:0,verifiedBytesThisRun:0,verifiedPayloadBytesThisRun:0,verifiedThisRun:0,retriedProfilesThisRun:0,d1Writes:0,d1Deleted:0,readersChanged:false};
 function absorb(results){for(const r of results){if(r.attempts>1)report.retriedProfilesThisRun++;if(r.error)pending.set(key(r.row),{circuit:r.row.circuit,source_player_id:r.row.source_player_id,error:r.error});else{pending.delete(key(r.row));report.verifiedThisRun++;report.copiedThisRun+=Number(r.result.copied);report.verifiedBytesThisRun+=r.result.bytes;report.verifiedPayloadBytesThisRun+=r.result.payloadBytes;}}}
 function progress(){const verified=Math.max(0,examined-pending.size);Object.assign(report,{cursor,examined,verified,pendingCount:pending.size,remainingAtStart:Math.max(pending.size,totalAtStart-verified),percentOfInitialTotal:totalAtStart?Number((100*verified/totalAtStart).toFixed(2)):pending.size?0:100,scanDone,done:scanDone&&pending.size===0});}
 async function save(){
  progress();const checkpoint={version:2,databaseId:OPPONENT_ARCHIVE_DATABASE,table:'opponent_entry_profiles',cursor,examined,totalAtStart,scanDone,done:report.done,pending:[...pending.values()],updatedAt:new Date().toISOString()};
  validateProfileCheckpoint(checkpoint);
  // Queue and cursor are committed together; no failure can disappear behind cursor.
  await archive.put(OPPONENT_ARCHIVE_CHECKPOINT,JSON.stringify(checkpoint));await onProgress({...report});
  if(pending.size>=MAX_PENDING)throw Error('opponent_archive_too_many_pending');
 }
 async function retryPending(){
  const todo=[...pending.values()];
  for(let i=0;i<todo.length;i+=10){const wanted=todo.slice(i,i+10);
   const rows=await query('SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE (circuit,source_player_id) IN ('+wanted.map(()=>'(?,?)').join(',')+')',wanted.flatMap(r=>[r.circuit,r.source_player_id]));
   if(!Array.isArray(rows)||rows.length>wanted.length||rows.some(r=>!wanted.some(p=>key(p)===key(r)))||new Set(rows.map(key)).size!==rows.length)throw Error('opponent_archive_pending_lookup');
   for(const p of wanted)if(!rows.some(r=>key(p)===key(r)))pending.set(key(p),{...p,error:'opponent_archive_source_missing'});
   absorb(await copyRows(rows,archive,config));await save();
  }
 }
 progress();await onProgress({...report});
 if(pending.size)await retryPending();
 while(!scanDone){
  const batch=await archiveOpponentBatch({query,archive,cursor,tolerateErrors:true,...config});
  absorb(batch.results);cursor=batch.cursor;examined+=batch.examined;report.examinedThisRun+=batch.examined;scanDone=batch.done;
  await save();
 }
 // One bounded final recovery pass. Remaining failures persist for the next run.
 if(pending.size)await retryPending();
 progress();report.status=report.done?'verified_copy_pass':'pending_errors';
 report.pending=[...pending.values()];
 report.note='Mutable table, not a snapshot. Checkpoint v2 preserves cursor and unresolved profile IDs atomically; legacy v1 resumes. Failed profiles have bounded retries, others continue. Missing sources remain pending. A reset preserves pending IDs. Integrity and access failures never certify a copy; global access, D1 query or checkpoint failures stop. Retry reads the current source row; source versions changed since failure are not historical snapshots. Full rescans are still required for changes behind the cursor. No D1 writes, deletion or reader cutover.';
 return report;
}
