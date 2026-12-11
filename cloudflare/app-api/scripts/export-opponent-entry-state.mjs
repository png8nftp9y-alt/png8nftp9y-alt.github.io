import {writeOpponentEntryStateFile} from '../lib/opponent-entry-state-file.mjs';
import {bucketSql,bucketKey,desiredBucketHashes} from '../lib/opponent-entry-buckets.mjs';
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
export async function exportChangedOpponentEntries(query,desired,{force=false,onProgress=()=>{},compactCircuitPages=false,circuitPageSize=1000}={}){
 if(!desired.complete||!Array.isArray(desired.rows)||!['fitp','itf','tennis-europe'].every(c=>desired.rows.some(r=>r.circuit===c)))throw Error('Opponent entry source incomplete');
 const schema=await query("SELECT name FROM sqlite_master WHERE type='table' AND name='opponent_entry_bucket_checks'");
 if(!schema.length)return exportOpponentEntryState(query,{onProgress});
 const previous=await query('SELECT circuit,bucket,digest FROM opponent_entry_bucket_checks');
 const hashes=desiredBucketHashes(desired.rows),known=new Map(previous.map(r=>[bucketKey(r.circuit,r.bucket),r]));
 // Unknown legacy circuits are preserved; their buckets still get checked.
 for(const r of previous)if(!hashes.has(bucketKey(r.circuit,r.bucket)))hashes.set(bucketKey(r.circuit,r.bucket),'legacy-preserved-v1');
 if(!Number.isInteger(circuitPageSize)||circuitPageSize<1||circuitPageSize>1000)throw Error('Invalid opponent circuit page');
 const rows=[],scopeBuckets=[],pagedCircuits=new Set();
 // Only when every partition needs comparison, contiguous native-key pages
 // replace 128 separate seeks. Compact mode keeps each response bounded.
 if(compactCircuitPages){
  const circuits=[...new Set(desired.rows.map(r=>r.circuit))];
  for(const circuit of circuits){
   const tasks=[];
   for(const [key,hash] of hashes){const [c,bucket]=JSON.parse(key);if(c===circuit&&(force||known.get(key)?.digest!==hash))tasks.push({circuit,bucket,hash});}
   if(tasks.length!==128||new Set(tasks.map(t=>t.bucket)).size!==128||desired.rows.filter(r=>r.circuit===circuit).length>=100000)continue;
   const quote=v=>"'"+String(v).replaceAll("'","''")+"'";
   let last=null;const seen=new Set();
   for(;;){
    const page=await query(`SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE circuit=${quote(circuit)} ${last===null?'':`AND source_player_id>${quote(last)}`} ORDER BY source_player_id LIMIT ${circuitPageSize}`);
    if(!Array.isArray(page)||page.length>circuitPageSize)throw Error('Invalid opponent circuit page');
    for(const row of page){
     if(!row||row.circuit!==circuit||typeof row.source_player_id!=='string'||typeof row.payload!=='string'||seen.has(row.source_player_id))throw Error('Invalid opponent circuit row');
     seen.add(row.source_player_id);rows.push(row);
    }
    onProgress({phase:'circuit_page',circuit,profiles:rows.length});
    if(page.length<circuitPageSize)break;
    const next=page.at(-1).source_player_id;if(next===last)throw Error('Opponent circuit cursor did not advance');last=next;
   }
   scopeBuckets.push(...tasks.map(t=>({circuit,bucket:t.bucket,hash:t.hash})));pagedCircuits.add(circuit);
  }
 }
 for(const [key,hash] of hashes){
  const [circuit,bucket]=JSON.parse(key);if(pagedCircuits.has(circuit))continue;if(!force&&known.get(key)?.digest===hash)continue;
  const quote=v=>"'"+String(v).replaceAll("'","''")+"'";
  let last=null;
  for(;;){
   const page=await query(`SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE circuit=${quote(circuit)} AND ${bucketSql()}=${bucket} ${last===null?'':`AND source_player_id>${quote(last)}`} ORDER BY source_player_id LIMIT 1000`);
   if(!Array.isArray(page)||page.some(r=>r.circuit!==circuit||typeof r.source_player_id!=='string'||typeof r.payload!=='string'))throw Error('Invalid opponent bucket');
   rows.push(...page);if(page.length<1000)break;
   const next=page.at(-1).source_player_id;if(last!==null&&next<=last)throw Error('Opponent bucket cursor did not advance');last=next;
  }
  scopeBuckets.push({circuit,bucket,hash});
  onProgress({phase:"bucket",buckets:scopeBuckets.length,profiles:rows.length});
 }
 return {rows,scopeBuckets};
}
async function main(){
 const metrics={queries:0,rowsRead:0,rowsWritten:0};
 const {query}=await openReadOnlyD1({hydrateProfiles:process.env.D1_FULL_VERIFICATION==='1',onMetrics:results=>{for(const r of results){if(!Number.isFinite(r.meta?.rows_read)||!Number.isFinite(r.meta?.rows_written))throw Error('opponent_export_metrics_unavailable');metrics.queries++;metrics.rowsRead+=r.meta.rows_read;metrics.rowsWritten+=r.meta.rows_written;}}});
 let desired;try{desired=JSON.parse(await fs.readFile('tmp/opponent-entry-desired.json','utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
 const onProgress=progress=>console.log('OPPONENT_ENTRY_EXPORT_PROGRESS='+JSON.stringify({...progress,...metrics}));
 const profileStorageMode=(await query("SELECT value FROM app_state WHERE key='opponentProfileStorage'"))[0]?.value||'legacy';
 const compactCircuitPages=profileStorageMode==='r2-reference-v1'&&process.env.D1_FULL_VERIFICATION!=='1';
 console.log('OPPONENT_ENTRY_EXPORT_MODE='+JSON.stringify({profileStorageMode,compactCircuitPages,maxProfilesPerRequest:1000}));
 const state=desired?await exportChangedOpponentEntries(query,desired,{force:process.env.D1_FULL_VERIFICATION==='1',onProgress,compactCircuitPages}):await exportOpponentEntryState(query,{onProgress});
 state.profileStorageMode=profileStorageMode;
 const output='tmp/opponent-entry-remote.json';
 await fs.mkdir('tmp',{recursive:true});await writeOpponentEntryStateFile(output,state);
 console.log(JSON.stringify({status:'opponent_entry_remote_state_ready',profiles:state.rows.length,output,metrics}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
