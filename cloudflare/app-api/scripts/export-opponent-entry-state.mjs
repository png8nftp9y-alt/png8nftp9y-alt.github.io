import {writeOpponentEntryStateFile} from '../lib/opponent-entry-state-file.mjs';
import {bucketSql,bucketKey,desiredBucketHashes,entryBucket} from '../lib/opponent-entry-buckets.mjs';
import {opponentEntryPageQuery} from '../lib/opponent-entry-page.mjs';
import {openReadOnlyD1} from '../lib/read-only-d1-client.mjs';
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
// D1_READ_ONLY: guarded
// Preserve indexed pages and complete payloads without starting a CLI per page.
export async function exportOpponentEntryState(query,{pageSize=5000,onProgress=()=>{}}={}){
 const rows=[],seen=new Set();let cursor=null;
 for(;;){
  const page=await query(opponentEntryPageQuery(cursor,pageSize));
  if(!Array.isArray(page)||page.length>pageSize)throw Error('Invalid opponent entry page');
  for(const row of page){
   if(!row||typeof row.circuit!=='string'||typeof row.source_player_id!=='string'||typeof row.payload!=='string')throw Error('Invalid opponent entry row');
   const key=JSON.stringify([row.circuit,row.source_player_id]);
   if(seen.has(key))throw Error('Opponent page cursor did not advance');
   seen.add(key);rows.push(row);
  }
  onProgress({phase:'legacy_page',profiles:rows.length});
  if(page.length<pageSize)break;
  const last=page.at(-1);cursor={circuit:last.circuit,source_player_id:last.source_player_id};
 }
 return{rows};
}
export async function exportChangedOpponentEntries(query,desired,{force=false,onProgress=()=>{},bucketBatchSize=1,bucketPageSize=1000}={}){
 if(!desired.complete||!Array.isArray(desired.rows)||!['fitp','itf','tennis-europe'].every(c=>desired.rows.some(r=>r.circuit===c)))throw Error('Opponent entry source incomplete');
 const schema=await query("SELECT name FROM sqlite_master WHERE type='table' AND name='opponent_entry_bucket_checks'");
 if(!schema.length)return exportOpponentEntryState(query,{onProgress});
 const previous=await query('SELECT circuit,bucket,digest FROM opponent_entry_bucket_checks');
 const hashes=desiredBucketHashes(desired.rows),known=new Map(previous.map(r=>[bucketKey(r.circuit,r.bucket),r]));
 // Unknown legacy circuits are preserved; their buckets still get checked.
 for(const r of previous)if(!hashes.has(bucketKey(r.circuit,r.bucket)))hashes.set(bucketKey(r.circuit,r.bucket),'legacy-preserved-v1');
 if(!Number.isInteger(bucketBatchSize)||bucketBatchSize<1||bucketBatchSize>8||!Number.isInteger(bucketPageSize)||bucketPageSize<1||bucketPageSize>1000)throw Error('Invalid opponent bucket batch');
 const rows=[],scopeBuckets=[],tasks=[];
 for(const [key,hash] of hashes){
  const [circuit,bucket]=JSON.parse(key);
  if(force||known.get(key)?.digest!==hash)tasks.push({circuit,bucket,hash,last:null});
 }
 const quote=v=>"'"+String(v).replaceAll("'","''")+"'";
 for(let start=0;start<tasks.length;start+=bucketBatchSize){
  let pending=tasks.slice(start,start+bucketBatchSize);
  while(pending.length){
   // Each branch retains the existing expression-index seek and bounded page.
   const sql=pending.map(t=>`SELECT * FROM (SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at,${t.bucket} AS _export_bucket FROM opponent_entry_profiles WHERE circuit=${quote(t.circuit)} AND ${bucketSql()}=${t.bucket} ${t.last===null?'':`AND source_player_id>${quote(t.last)}`} ORDER BY source_player_id LIMIT ${bucketPageSize})`).join(' UNION ALL ');
   const page=await query(sql);
   if(!Array.isArray(page)||page.length>pending.length*bucketPageSize)throw Error('Invalid opponent bucket');
   const grouped=new Map(pending.map(t=>[bucketKey(t.circuit,t.bucket),[]]));
   for(const row of page){
    const group=row&&grouped.get(bucketKey(row.circuit,row._export_bucket));
    if(!group||typeof row.source_player_id!=='string'||typeof row.payload!=='string'||entryBucket(row.source_player_id)!==row._export_bucket)throw Error('Invalid opponent bucket');
    group.push(row);
   }
   const next=[];
   for(const t of pending){
    const part=grouped.get(bucketKey(t.circuit,t.bucket));
    if(part.length>bucketPageSize)throw Error('Invalid opponent bucket');
    let last=t.last;
    for(const {_export_bucket,...row} of part){
     if(last!==null&&row.source_player_id<=last)throw Error('Opponent bucket cursor did not advance');
     last=row.source_player_id;rows.push(row);
    }
    if(part.length===bucketPageSize)next.push({...t,last});
    else{scopeBuckets.push({circuit:t.circuit,bucket:t.bucket,hash:t.hash});onProgress({phase:'bucket',buckets:scopeBuckets.length,profiles:rows.length});}
   }
   pending=next;
  }
 }
 return {rows,scopeBuckets};
}
async function main(){
 const metrics={queries:0,rowsRead:0,rowsWritten:0};
 const {query}=await openReadOnlyD1({hydrateProfiles:process.env.D1_FULL_VERIFICATION==='1',onMetrics:results=>{for(const r of results){if(!Number.isFinite(r.meta?.rows_read)||!Number.isFinite(r.meta?.rows_written))throw Error('opponent_export_metrics_unavailable');metrics.queries++;metrics.rowsRead+=r.meta.rows_read;metrics.rowsWritten+=r.meta.rows_written;}}});
 let desired;try{desired=JSON.parse(await fs.readFile('tmp/opponent-entry-desired.json','utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
 const onProgress=progress=>console.log('OPPONENT_ENTRY_EXPORT_PROGRESS='+JSON.stringify({...progress,...metrics}));
 const profileStorageMode=(await query("SELECT value FROM app_state WHERE key='opponentProfileStorage'"))[0]?.value||'legacy';
 const bucketBatchSize=profileStorageMode==='r2-reference-v1'&&process.env.D1_FULL_VERIFICATION!=='1'?8:1;
 console.log('OPPONENT_ENTRY_EXPORT_MODE='+JSON.stringify({profileStorageMode,bucketBatchSize}));
 const state=desired?await exportChangedOpponentEntries(query,desired,{force:process.env.D1_FULL_VERIFICATION==='1',onProgress,bucketBatchSize}):await exportOpponentEntryState(query,{onProgress});
 state.profileStorageMode=profileStorageMode;
 const output='tmp/opponent-entry-remote.json';
 await fs.mkdir('tmp',{recursive:true});await writeOpponentEntryStateFile(output,state);
 console.log(JSON.stringify({status:'opponent_entry_remote_state_ready',profiles:state.rows.length,output,metrics}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
