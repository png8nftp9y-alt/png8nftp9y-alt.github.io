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
function textFor(table,row){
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
 const text=textFor(table,row),sha=hash(text),key=`match-data/v1/objects/${table}/${sha}.json`,prior=await archive.get(key);let copied=false;
 if(prior)verify(await prior.json(),table,text,sha);
 else{
  await archive.put(key,JSON.stringify({version:1,table,sha256:sha,bytes:Buffer.byteLength(text),encoding:'gzip-base64',encoded:gzipSync(Buffer.from(text)).toString('base64')}));copied=true;
  const stored=await archive.get(key);if(!stored)throw Error('match_archive_readback_missing');verify(await stored.json(),table,text,sha);
 }
 return{copied,bytes:Buffer.byteLength(text),payloadBytes:Buffer.byteLength(row.payload),key};
}
export function matchDataPage(table,cursor=[],limit=50){
 const d=definition(table);if(!Array.isArray(cursor)||(cursor.length!==0&&cursor.length!==d.keys.length)||cursor.some(v=>typeof v!=='string'||!v)||!Number.isInteger(limit)||limit<1||limit>50)throw Error('match_archive_cursor');
 const where=cursor.length?(d.keys.length===1?`${d.keys[0]}>?`:`(${d.keys.join(',')})>(${d.keys.map(()=>'?').join(',')})`):'';
 return{sql:`SELECT ${d.columns.join(',')} FROM ${table}${where?' WHERE '+where:''} ORDER BY ${d.keys.join(',')} LIMIT ?`,params:[...cursor,limit]};
}
function validateCheckpoint(value){
 if(value===null)return null;
 if(value?.version!==1||value.databaseId!==MATCH_ARCHIVE_DATABASE||!value.tables||typeof value.done!=='boolean'||Object.keys(value.tables).sort().join(',')!==tables.slice().sort().join(','))throw Error('match_archive_checkpoint');
 let done=true;
 for(const table of tables){const state=value.tables[table];if(!Array.isArray(state?.cursor))throw Error('match_archive_checkpoint');matchDataPage(table,state.cursor);if(typeof state.scanDone!=='boolean'||!Number.isSafeInteger(state.examined)||state.examined<0||!Array.isArray(state.pending)||state.pending.length>250)throw Error('match_archive_checkpoint');const seen=new Set();for(const p of state.pending){matchDataPage(table,p.keys);if(p.keys.length!==definition(table).keys.length||typeof p.error!=='string'||p.error.length>128||seen.has(JSON.stringify(p.keys)))throw Error('match_archive_checkpoint');seen.add(JSON.stringify(p.keys));}done&&=state.scanDone&&state.pending.length===0;}
 if(done!==value.done)throw Error('match_archive_checkpoint');return value;
}
const transient=error=>error?.retryable===true||['TimeoutError','AbortError'].includes(error?.name)||(error instanceof TypeError&&error.message==='fetch failed')||/runtime_private_r2_failed:(GET|PUT):http_(408|429|500|502|503|504)/.test(error?.message||'');
const accessError=error=>/credentials_missing|http_40[13]/.test(error?.message||'');
export async function runMatchDataArchive({query,archive,reset=false,onProgress=async()=>{},sleep=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>Date.now(),budgetMs=300*60*1000}){
 if(typeof reset!=='boolean'||!Number.isFinite(budgetMs)||budgetMs<0)throw Error('match_archive_options');
 const start=now(),object=await archive.get(MATCH_ARCHIVE_CHECKPOINT),prior=validateCheckpoint(object?await object.json():null),resumed=Boolean(prior&&!prior.done&&!reset);
 const states={};for(const table of tables){const old=prior?.tables[table];states[table]=resumed?structuredClone(old):{cursor:[],scanDone:false,examined:0,pending:structuredClone(old?.pending||[])};}
 const report={status:'running',scope:tables,resumed,concurrency:4,pageSize:50,examinedThisRun:0,verifiedThisRun:0,copiedThisRun:0,verifiedBytesThisRun:0,payloadBytesThisRun:0,retryAttempts:0,d1Writes:0,d1Deleted:0,readersChanged:false,tables:{}};
 for(const table of tables){const total=Number((await query(`SELECT COUNT(*) AS total FROM ${table}`))[0]?.total);if(!Number.isSafeInteger(total)||total<0)throw Error('match_archive_total');report.tables[table]={totalAtStart:total};}
 const expired=()=>now()-start>=budgetMs;
 function progress(){for(const table of tables){const s=states[table],r=report.tables[table];Object.assign(r,{examined:s.examined,pending:s.pending.length,scanDone:s.scanDone,cursor:s.cursor,percentOfInitialTotal:r.totalAtStart?Number((100*Math.max(0,s.examined-s.pending.length)/r.totalAtStart).toFixed(2)):100});}report.pendingCount=tables.reduce((n,t)=>n+states[t].pending.length,0);report.done=tables.every(t=>states[t].scanDone&&states[t].pending.length===0);}
 async function save(){progress();const checkpoint={version:1,databaseId:MATCH_ARCHIVE_DATABASE,tables:states,done:report.done,updatedAt:new Date(now()).toISOString()};validateCheckpoint(checkpoint);await archive.put(MATCH_ARCHIVE_CHECKPOINT,JSON.stringify(checkpoint));await onProgress(structuredClone(report));}
 async function copy(table,rows){
  const state=states[table],pending=new Map(state.pending.map(p=>[JSON.stringify(p.keys),p]));let next=0,fatal;
  async function worker(){while(!fatal){const index=next++;if(index>=rows.length)return;const row=rows[index],keys=identity(table,row),id=JSON.stringify(keys);let result,error;
   for(let attempt=0;attempt<3;attempt++){try{result=await archiveMatchDataRow({table,row,archive});break;}catch(e){if(accessError(e)){fatal=Error('match_archive_access_denied');return;}error=e;if(!transient(e)||attempt===2)break;report.retryAttempts++;await sleep(1000*2**attempt);}}
   if(result){pending.delete(id);report.verifiedThisRun++;report.copiedThisRun+=Number(result.copied);report.verifiedBytesThisRun+=result.bytes;report.payloadBytesThisRun+=result.payloadBytes;}
   else pending.set(id,{keys,error:/match_archive_[a-z_]+/.exec(error?.message||'')?.[0]||'copy_or_readback_failed'});
  }}
  const outcomes=await Promise.allSettled(Array.from({length:Math.min(4,rows.length)},worker));for(const r of outcomes)if(r.status==='rejected')fatal??=r.reason;
  state.pending=[...pending.values()];if(fatal)throw fatal;
 }
 async function retryPending(table){const state=states[table],d=definition(table),todo=state.pending.slice();for(const p of todo){if(expired())return;const rows=await query(`SELECT ${d.columns.join(',')} FROM ${table} WHERE ${d.keys.map(k=>k+'=?').join(' AND ')}`,p.keys);if(!Array.isArray(rows)||rows.length>1)throw Error('match_archive_pending_lookup');if(rows.length){if(JSON.stringify(identity(table,rows[0]))!==JSON.stringify(p.keys))throw Error('match_archive_pending_lookup');await copy(table,rows);}await save();}}
 progress();await onProgress(structuredClone(report));
 for(const table of tables){
  await retryPending(table);const state=states[table];
  while(!state.scanDone&&!expired()){
   const request=matchDataPage(table,state.cursor),rows=await query(request.sql,request.params);if(!Array.isArray(rows)||rows.length>50)throw Error('match_archive_page');
   // Reject duplicate/nonadvancing primary keys before any R2 copy.
   const seen=new Set();let previous=state.cursor;for(const row of rows){const keys=identity(table,row),key=JSON.stringify(keys);const compare=(a,b)=>{for(let i=0;i<a.length;i++){const c=Buffer.compare(Buffer.from(a[i]),Buffer.from(b[i]));if(c)return c;}return 0;};if(seen.has(key)||(previous.length&&compare(keys,previous)<=0))throw Error('match_archive_page');seen.add(key);previous=keys;}
   await copy(table,rows);if(rows.length)state.cursor=identity(table,rows.at(-1));state.examined+=rows.length;report.examinedThisRun+=rows.length;state.scanDone=rows.length<50;
   // Never advance beyond an unbounded error queue; prior checkpoint safely replays this page.
   if(state.pending.length>200)throw Error('match_archive_too_many_pending');await save();
  }
  if(expired())break;
 }
 if(!expired())for(const table of tables)await retryPending(table);
 progress();report.status=report.done?'verified_copy_pass':expired()?'checkpointed_time_budget':'pending_errors';
 report.note='Immutable full-row copies for matches/results/schedules/match_participants only. Mutable source, not a snapshot. Changes behind a cursor require another completed pass. All readers and producers still use D1; no cutover, reference replacement or removal is authorized by this copy. No physical space reclaimed. Resume unfinished passes with reset=false; completed passes rescan. Reset preserves pending IDs.';
 await onProgress(structuredClone(report));return report;
}
