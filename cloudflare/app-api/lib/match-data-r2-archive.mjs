// D1_READ_ONLY: guarded. Immutable verified copies only; never a cutover/removal authority.
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
export const MATCH_ARCHIVE_DATABASE='cc3b23ac-7f90-4a4d-9ec3-44f0f22e6fda';
export const MATCH_ARCHIVE_CHECKPOINT='match-data/v1/progress/archive.json';
export const MATCH_TABLES=Object.freeze({
 matches:{keys:['id'],columns:['id','tournament_id','circuit','played_date','payload']},
 results:{keys:['id'],columns:['id','tournament_id','match_id','circuit','played_date','payload']},
 schedules:{keys:['id'],columns:['id','tournament_id','match_id','circuit','local_date','payload']},
 match_participants:{keys:['match_id','participant_key'],columns:['match_id','participant_key','source_player_id','display_name','normalized_name','nationality','team_index','is_winner','payload']}
});
const tables=Object.keys(MATCH_TABLES),hash=x=>createHash('sha256').update(x).digest('hex');
function definition(table){const d=MATCH_TABLES[table];if(!Object.hasOwn(MATCH_TABLES,table)||!d)throw Error('match_archive_table');return d;}
function identity(table,row){return definition(table).keys.map(k=>{if(typeof row[k]!=='string'||!row[k])throw Error('match_archive_identity');return row[k]});}
export function matchDataRowText(table,row){
 const d=definition(table);identity(table,row);const ordered={};
 for(const field of d.columns){const value=row[field];if(value===undefined||!(value===null||typeof value==='string'||(typeof value==='number'&&Number.isFinite(value))))throw Error('match_archive_row');ordered[field]=value;}
 if(typeof row.payload!=='string')throw Error('match_archive_payload');JSON.parse(row.payload);
 const text=JSON.stringify({table,row:ordered});if(Buffer.byteLength(text)>64*1024*1024)throw Error('match_archive_row_too_large');return text;
}
function verify(value,table,text,sha){
 const bytes=Buffer.byteLength(text);
 if(value?.version!==1||value.table!==table||value.sha256!==sha||value.bytes!==bytes||value.encoding!=='gzip-base64'||typeof value.encoded!=='string')throw Error('match_archive_object_identity');
 const decoded=gunzipSync(Buffer.from(value.encoded,'base64'),{maxOutputLength:bytes+1});
 if(decoded.length!==bytes||hash(decoded)!==sha||!decoded.equals(Buffer.from(text)))throw Error('match_archive_object_integrity');
}
export async function archiveMatchDataRow({table,row,archive}){
 const text=matchDataRowText(table,row),sha=hash(text),key=`match-data/v1/objects/${table}/${sha}.json`,prior=await archive.get(key);let copied=false;
 if(prior)verify(await prior.json(),table,text,sha);
 else{
  await archive.put(key,JSON.stringify({version:1,table,sha256:sha,bytes:Buffer.byteLength(text),encoding:'gzip-base64',encoded:gzipSync(Buffer.from(text)).toString('base64')}));copied=true;
  const stored=await archive.get(key);if(!stored)throw Error('match_archive_readback_missing');verify(await stored.json(),table,text,sha);
 }
 return{copied,bytes:Buffer.byteLength(text),payloadBytes:Buffer.byteLength(row.payload),key};
}
const PACK_BYTES=70*1024*1024;
function packKey(table,sha){definition(table);return `match-data/v2/packs/${table}/${sha}.json`;}
function validPackKey(table,key){return typeof key==='string'&&new RegExp('^match-data/v2/packs/'+table+'/[a-f0-9]{64}\\.json$').test(key);}
export async function readMatchDataPack({archive,table,key}){
 if(!validPackKey(table,key))throw Error('match_archive_pack_key');
 const stored=await archive.get(key);if(!stored)throw Error('match_archive_pack_missing');
 const value=await stored.json();
 if(value?.version!==2||value.table!==table||!Number.isSafeInteger(value.bytes)||value.bytes<1||value.bytes>PACK_BYTES||value.encoding!=='gzip-base64'||typeof value.encoded!=='string'||packKey(table,value.sha256)!==key)throw Error('match_archive_pack_identity');
 const bytes=gunzipSync(Buffer.from(value.encoded,'base64'),{maxOutputLength:value.bytes+1});
 if(bytes.length!==value.bytes||hash(bytes)!==value.sha256)throw Error('match_archive_pack_integrity');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),data=JSON.parse(text);
 if(data.version!==2||data.table!==table||!(data.previous===null||validPackKey(table,data.previous))||!Array.isArray(data.rowTexts)||!data.rowTexts.length||data.rowTexts.length>50)throw Error('match_archive_pack_content');
 const seen=new Set(),rows=data.rowTexts.map(rowText=>{if(typeof rowText!=='string')throw Error('match_archive_pack_content');const source=JSON.parse(rowText);if(source.table!==table||matchDataRowText(table,source.row)!==rowText)throw Error('match_archive_pack_content');const id=JSON.stringify(identity(table,source.row));if(seen.has(id))throw Error('match_archive_pack_content');seen.add(id);return{row:source.row,sha256:hash(rowText)};});
 if(JSON.stringify(data)!==text)throw Error('match_archive_pack_content');return{previous:data.previous,rows,text};
}
export async function archiveMatchDataPack({table,rowTexts,previous,archive}){
 const text=JSON.stringify({version:2,table,previous,rowTexts}),sha=hash(text),key=packKey(table,sha);
 if(Buffer.byteLength(text)>PACK_BYTES)throw Error('match_archive_pack_too_large');
 let copied=false;const prior=await archive.get(key);
 if(!prior){await archive.put(key,JSON.stringify({version:2,table,sha256:sha,bytes:Buffer.byteLength(text),encoding:'gzip-base64',encoded:gzipSync(Buffer.from(text)).toString('base64')}));copied=true;}
 const proof=await readMatchDataPack({archive,table,key});if(proof.text!==text)throw Error('match_archive_pack_integrity');return{key,copied,rows:proof.rows};
}
export function matchDataPage(table,cursor=[],limit=50){
 const d=definition(table);if(!Array.isArray(cursor)||(cursor.length!==0&&cursor.length!==d.keys.length)||cursor.some(v=>typeof v!=='string'||!v)||!Number.isInteger(limit)||limit<1||limit>500)throw Error('match_archive_cursor');
 const where=cursor.length?(d.keys.length===1?`${d.keys[0]}>?`:`(${d.keys.join(',')})>(${d.keys.map(()=>'?').join(',')})`):'';
 return{sql:`SELECT ${d.columns.join(',')} FROM ${table}${where?' WHERE '+where:''} ORDER BY ${d.keys.join(',')} LIMIT ?`,params:[...cursor,limit]};
}
function validateCheckpoint(value){
 if(value===null)return null;
 if(![1,2].includes(value?.version)||value.databaseId!==MATCH_ARCHIVE_DATABASE||!value.tables||typeof value.done!=='boolean'||Object.keys(value.tables).sort().join(',')!==tables.slice().sort().join(','))throw Error('match_archive_checkpoint');
 let done=true;
 for(const table of tables){const state=value.tables[table];if(value.version===2&&!(state?.packHead===null||validPackKey(table,state?.packHead)))throw Error('match_archive_checkpoint');if(!Array.isArray(state?.cursor))throw Error('match_archive_checkpoint');matchDataPage(table,state.cursor);if(typeof state.scanDone!=='boolean'||!Number.isSafeInteger(state.examined)||state.examined<0||!Array.isArray(state.pending)||state.pending.length>250)throw Error('match_archive_checkpoint');const seen=new Set();for(const p of state.pending){matchDataPage(table,p.keys);if(p.keys.length!==definition(table).keys.length||typeof p.error!=='string'||p.error.length>128||seen.has(JSON.stringify(p.keys)))throw Error('match_archive_checkpoint');seen.add(JSON.stringify(p.keys));}done&&=state.scanDone&&state.pending.length===0;}
 if(done!==value.done)throw Error('match_archive_checkpoint');return value;
}
const transient=error=>error?.retryable===true||['TimeoutError','AbortError'].includes(error?.name)||(error instanceof TypeError&&error.message==='fetch failed')||/runtime_private_r2_failed:(GET|PUT):http_(408|429|500|502|503|504)/.test(error?.message||'');
const accessError=error=>/credentials_missing|http_40[13]/.test(error?.message||'');
export async function runMatchDataArchive({query,archive,reset=false,onProgress=async()=>{},sleep=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>Date.now(),budgetMs=300*60*1000,storage='packed',pageSize=50,readConcurrency=4}){
 if(!Number.isInteger(pageSize)||pageSize<1||pageSize>500||!Number.isInteger(readConcurrency)||readConcurrency<1||readConcurrency>32||(storage==='rows'&&(pageSize!==50||readConcurrency!==4))||!['rows','packed'].includes(storage)||typeof reset!=='boolean'||!Number.isFinite(budgetMs)||budgetMs<0)throw Error('match_archive_options');
 const start=now(),object=await archive.get(MATCH_ARCHIVE_CHECKPOINT),prior=validateCheckpoint(object?await object.json():null),resumed=Boolean(prior&&!prior.done&&!reset);
 if(storage==='rows'&&prior?.version===2)throw Error('match_archive_checkpoint_downgrade');
 let legacyCheckpointBackup=null;
 if(storage==='packed'&&prior?.version===1){
  const text=JSON.stringify(prior);legacyCheckpointBackup='match-data/v2/checkpoints/legacy-'+hash(text)+'.json';
  const previous=await archive.get(legacyCheckpointBackup);if(!previous)await archive.put(legacyCheckpointBackup,text);
  const saved=await archive.get(legacyCheckpointBackup);if(!saved||JSON.stringify(await saved.json())!==text)throw Error('match_archive_legacy_checkpoint_backup');
 }

 const states={};for(const table of tables){const old=prior?.tables[table];states[table]=resumed?structuredClone(old):{cursor:[],scanDone:false,examined:0,pending:structuredClone(old?.pending||[]),...(storage==='packed'?{packHead:old?.packHead??null}:{})};if(storage==='packed')states[table].packHead??=null;}
 const report={status:'running',storage,legacyCheckpointBackup,packObjectsWritten:0,checkpointWritesThisRun:0,packRowsReused:0,legacyRowsReused:0,scope:tables,resumed,concurrency:readConcurrency,pageSize,examinedThisRun:0,verifiedThisRun:0,copiedThisRun:0,verifiedBytesThisRun:0,payloadBytesThisRun:0,retryAttempts:0,d1Writes:0,d1Deleted:0,readersChanged:false,tables:{}};
 for(const table of tables){const total=Number((await query(`SELECT COUNT(*) AS total FROM ${table}`))[0]?.total);if(!Number.isSafeInteger(total)||total<0)throw Error('match_archive_total');report.tables[table]={totalAtStart:total};}
 const expired=()=>now()-start>=budgetMs;
 function progress(){for(const table of tables){const s=states[table],r=report.tables[table];Object.assign(r,{examined:s.examined,pending:s.pending.length,scanDone:s.scanDone,cursor:s.cursor,percentOfInitialTotal:r.totalAtStart?Number((100*Math.max(0,s.examined-s.pending.length)/r.totalAtStart).toFixed(2)):100});}report.pendingCount=tables.reduce((n,t)=>n+states[t].pending.length,0);report.done=tables.every(t=>states[t].scanDone&&states[t].pending.length===0);}
 async function save(){progress();const checkpoint={version:storage==='packed'?2:1,databaseId:MATCH_ARCHIVE_DATABASE,tables:states,done:report.done,updatedAt:new Date(now()).toISOString()};validateCheckpoint(checkpoint);await archive.put(MATCH_ARCHIVE_CHECKPOINT,JSON.stringify(checkpoint));report.checkpointWritesThisRun++;await onProgress(structuredClone(report));}
 async function copyRows(table,rows){
  const state=states[table],pending=new Map(state.pending.map(p=>[JSON.stringify(p.keys),p]));let next=0,fatal;
  async function worker(){while(!fatal){const index=next++;if(index>=rows.length)return;const row=rows[index],keys=identity(table,row),id=JSON.stringify(keys);let result,error;
   for(let attempt=0;attempt<3;attempt++){try{result=await archiveMatchDataRow({table,row,archive});break;}catch(e){if(accessError(e)){fatal=Error('match_archive_access_denied');return;}error=e;if(!transient(e)||attempt===2)break;report.retryAttempts++;await sleep(1000*2**attempt);}}
   if(result){pending.delete(id);report.verifiedThisRun++;report.copiedThisRun+=Number(result.copied);report.verifiedBytesThisRun+=result.bytes;report.payloadBytesThisRun+=result.payloadBytes;}
   else pending.set(id,{keys,error:/match_archive_[a-z_]+/.exec(error?.message||'')?.[0]||'copy_or_readback_failed'});
  }}
  const outcomes=await Promise.allSettled(Array.from({length:Math.min(4,rows.length)},worker));for(const r of outcomes)if(r.status==='rejected')fatal??=r.reason;
  state.pending=[...pending.values()];if(fatal)throw fatal;
 }
 const knownByTable=new Map();
 async function knownPacks(table){
  if(knownByTable.has(table))return knownByTable.get(table);
  const known=new Set(),seen=new Set();let key=states[table].packHead;
  while(key){if(seen.has(key))throw Error('match_archive_pack_cycle');seen.add(key);const data=await readMatchDataPack({archive,table,key});for(const r of data.rows)known.add(r.sha256);key=data.previous;}
  const {liveMatchHashes}=await import('./match-data-live-r2.mjs');
  for(const sha of await liveMatchHashes({archive,table}))known.add(sha);
  knownByTable.clear();knownByTable.set(table,known);return known;
 }
 async function copyPacked(table,rows){
  if(!rows.length)return;
  const state=states[table],known=await knownPacks(table),pending=new Map(state.pending.map(p=>[JSON.stringify(p.keys),p])),candidates=new Array(rows.length);let next=0,fatal;
  const verified=(row,text)=>{report.verifiedThisRun++;report.verifiedBytesThisRun+=Buffer.byteLength(text);report.payloadBytesThisRun+=Buffer.byteLength(row.payload);pending.delete(JSON.stringify(identity(table,row)));};
  async function worker(){while(!fatal){const index=next++;if(index>=rows.length)return;const row=rows[index],id=JSON.stringify(identity(table,row));
   try{
    const text=matchDataRowText(table,row),sha=hash(text);
    if(known.has(sha)){report.packRowsReused++;verified(row,text);continue;}
    // Keep and verify v1 singles, including a page uploaded before an interrupted checkpoint.
    const prior=await archive.get(`match-data/v1/objects/${table}/${sha}.json`);
    if(prior){verify(await prior.json(),table,text,sha);report.legacyRowsReused++;verified(row,text);}else candidates[index]={row,text,sha};
   }catch(error){if(accessError(error)){fatal=Error('match_archive_access_denied');return;}if(transient(error)){fatal=error;return;}pending.set(id,{keys:identity(table,row),error:/match_archive_[a-z_]+/.exec(error?.message||'')?.[0]||'copy_or_readback_failed'});}
  }}
  const settled=await Promise.allSettled(Array.from({length:Math.min(readConcurrency,rows.length)},worker));for(const r of settled)if(r.status==='rejected')fatal??=r.reason;if(fatal)throw fatal;
  // Typical pages use one pack. Large rows split at 1 MiB; a large single remains intact.
  const groups=[];let group=[],size=0;for(const item of candidates.filter(Boolean)){const bytes=Buffer.byteLength(JSON.stringify(item.text));if(group.length&&(group.length>=50||size+bytes>1024*1024)){groups.push(group);group=[];size=0;}group.push(item);size+=bytes;}if(group.length)groups.push(group);
  for(const items of groups){
   let result;for(let attempt=0;;attempt++){try{result=await archiveMatchDataPack({table,rowTexts:items.map(r=>r.text),previous:state.packHead,archive});break;}catch(error){if(!transient(error)||attempt>=2)throw error;report.retryAttempts++;await sleep(1000*2**attempt);}}
   // A missing/corrupt pack or checkpoint never authorizes advancing the persisted cursor.
   state.packHead=result.key;report.packObjectsWritten+=Number(result.copied);
   for(const item of items){known.add(item.sha);verified(item.row,item.text);if(result.copied)report.copiedThisRun++;}
  }
  state.pending=[...pending.values()];
 }
 async function retryPending(table){const state=states[table],d=definition(table),todo=state.pending.slice();for(const p of todo){if(expired())return;const rows=await query(`SELECT ${d.columns.join(',')} FROM ${table} WHERE ${d.keys.map(k=>k+'=?').join(' AND ')}`,p.keys);if(!Array.isArray(rows)||rows.length>1)throw Error('match_archive_pending_lookup');if(rows.length){if(JSON.stringify(identity(table,rows[0]))!==JSON.stringify(p.keys))throw Error('match_archive_pending_lookup');await copyRows(table,rows);}await save();}}
 progress();await onProgress(structuredClone(report));
 for(const table of tables){
  await retryPending(table);const state=states[table];
  while(!state.scanDone&&!expired()){
   const request=matchDataPage(table,state.cursor,pageSize),rows=await query(request.sql,request.params);if(!Array.isArray(rows)||rows.length>pageSize)throw Error('match_archive_page');
   // Reject duplicate/nonadvancing primary keys before any R2 copy.
   const seen=new Set();let previous=state.cursor;for(const row of rows){const keys=identity(table,row),key=JSON.stringify(keys);const compare=(a,b)=>{for(let i=0;i<a.length;i++){const c=Buffer.compare(Buffer.from(a[i]),Buffer.from(b[i]));if(c)return c;}return 0;};if(seen.has(key)||(previous.length&&compare(keys,previous)<=0))throw Error('match_archive_page');seen.add(key);previous=keys;}
   if(storage==='packed')await copyPacked(table,rows);else await copyRows(table,rows);if(rows.length)state.cursor=identity(table,rows.at(-1));state.examined+=rows.length;report.examinedThisRun+=rows.length;state.scanDone=rows.length<pageSize;
   // Never advance beyond an unbounded error queue; prior checkpoint safely replays this page.
   if(state.pending.length>200)throw Error('match_archive_too_many_pending');await save();
  }
  if(expired())break;
 }
 if(!expired())for(const table of tables)await retryPending(table);
 progress();report.status=report.done?'verified_copy_pass':expired()?'checkpointed_time_budget':'pending_errors';
 report.note='V2 packs preserve v1 singles and checkpoint cursor. Pack heads retain a verified immutable chain, including prior passes; full rescans reuse previously verified row hashes. Pending v1 identities can still recover as singles. No deletion or rewriting of acquired objects. Immutable full-row copies for matches/results/schedules/match_participants only. Mutable source, not a snapshot. Changes behind a cursor require another completed pass. All readers and producers still use D1; no cutover, reference replacement or removal is authorized by this copy. No physical space reclaimed. Resume unfinished passes with reset=false; completed passes rescan. Reset preserves pending IDs.';
 await onProgress(structuredClone(report));return report;
}
