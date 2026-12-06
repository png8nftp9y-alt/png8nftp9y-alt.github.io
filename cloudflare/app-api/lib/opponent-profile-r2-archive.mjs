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
export function validateProfileCheckpoint(prior){
 if(prior===null)return null;
 if(prior?.version!==1||prior.databaseId!==OPPONENT_ARCHIVE_DATABASE||prior.table!=='opponent_entry_profiles'||typeof prior.done!=='boolean'||!Array.isArray(prior.cursor)||prior.cursor.length!==2||prior.cursor.some(v=>typeof v!=='string')||!Number.isSafeInteger(prior.examined)||prior.examined<0||!Number.isSafeInteger(prior.totalAtStart)||prior.totalAtStart<0)throw Error('opponent_archive_checkpoint');
 if(prior.cursor[0]!==''||prior.cursor[1]!=='')assertIdentity(...prior.cursor);
 else if(prior.examined!==0)throw Error('opponent_archive_checkpoint');
 return prior;
}
export async function archiveOpponentBatch({query,archive,cursor=['',''],limit=10}){
 if(!Array.isArray(cursor)||cursor.length!==2||cursor.some(v=>typeof v!=='string')||!Number.isInteger(limit)||limit<1||limit>20)throw Error('opponent_archive_cursor');
 const rows=await query('SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE (circuit,source_player_id)>(?,?) ORDER BY circuit,source_player_id LIMIT ?',[...cursor,limit]);
 if(!Array.isArray(rows)||rows.length>limit)throw Error('opponent_archive_page');
 let copied=0,bytes=0,payloadBytes=0;
 for(const row of rows){const result=await archiveOpponentProfile({archive,row});copied+=Number(result.copied);bytes+=result.bytes;payloadBytes+=result.payloadBytes;}
 const last=rows.at(-1),next=last?[last.circuit,last.source_player_id]:cursor;
 if(rows.length&&next[0]===cursor[0]&&next[1]===cursor[1])throw Error('opponent_archive_nonadvancing_page');
 return{cursor:next,examined:rows.length,copied,bytes,payloadBytes,done:rows.length<limit};
}
export async function runOpponentArchive({query,archive,reset=false,onProgress=async()=>{}}){
 const object=await archive.get(OPPONENT_ARCHIVE_CHECKPOINT),prior=validateProfileCheckpoint(object?await object.json():null);
 const resuming=!reset&&prior&&!prior.done;
 let cursor=resuming?prior.cursor:['',''],examined=resuming?prior.examined:0;
 const totals=await query('SELECT COUNT(*) AS total FROM opponent_entry_profiles');
 const currentTotal=Number(totals[0]?.total);if(!Number.isSafeInteger(currentTotal)||currentTotal<0)throw Error('opponent_archive_total');
 const totalAtStart=resuming?prior.totalAtStart:currentTotal;
 const report={status:'running',scope:'opponent_entry_profiles_copy_only',resumed:Boolean(resuming),currentTotal,totalAtStart,examinedThisRun:0,copiedThisRun:0,verifiedBytesThisRun:0,verifiedPayloadBytesThisRun:0,d1Writes:0,d1Deleted:0,readersChanged:false};
 await onProgress({...report,cursor,examined});
 for(;;){
  const batch=await archiveOpponentBatch({query,archive,cursor});
  cursor=batch.cursor;examined+=batch.examined;
  report.examinedThisRun+=batch.examined;report.copiedThisRun+=batch.copied;report.verifiedBytesThisRun+=batch.bytes;report.verifiedPayloadBytesThisRun+=batch.payloadBytes;
  Object.assign(report,{cursor,examined,remainingAtStart:Math.max(0,totalAtStart-examined),percentOfInitialTotal:totalAtStart?Number((100*examined/totalAtStart).toFixed(2)):100,done:batch.done});
  // Checkpoint follows full readback of every row in the batch; failed batches replay.
  await archive.put(OPPONENT_ARCHIVE_CHECKPOINT,JSON.stringify({version:1,databaseId:OPPONENT_ARCHIVE_DATABASE,table:'opponent_entry_profiles',cursor,examined,totalAtStart,done:batch.done,updatedAt:new Date().toISOString()}));
  await onProgress({...report});if(batch.done)break;
 }
 report.status='verified_copy_pass';
 report.note='Mutable table, not a snapshot. Resume can miss earlier-key changes; reset=true or the next run after completion rescans all current rows. Immutable copies are not a current-profile pointer. All application readers, writers, metadata and relations stay in D1. No deletion or cutover authorized by this copy report. Other profile stores and later categories remain outside this stage.';
 return report;
}
