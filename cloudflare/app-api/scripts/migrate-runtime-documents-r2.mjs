// D1_WRITE_POLICY: incremental. Uses buildIncrementalSyncPlan through activation;
// exact content-addressed archive batches are immutable and replay-safe.
import {buildIncrementalSyncPlan} from '../lib/d1-incremental-sync.mjs';
import {createReadOnlyD1Client} from '../lib/read-only-d1-client.mjs';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {activateRuntimeR2,archiveRuntimeBatch,removeArchivedRuntimeBatch,assertArchivedRuntimeCandidates} from '../lib/runtime-r2-migration.mjs';
import fs from 'node:fs/promises';
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN,id='cc3b23ac-7f90-4a4d-9ec3-44f0f22e6fda';
if(!account||!token)throw Error('runtime_archive_d1_credentials_missing');
const metrics={rowsRead:0,rowsWritten:0};
async function query(sql,params=[]){const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${id}/query`,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({sql,params}),signal:AbortSignal.timeout(60000)});const v=await response.json();if(!response.ok||!v.success||!v.result?.every(x=>x.success))throw Error('runtime_archive_d1_failed:http_'+response.status);for(const x of v.result){metrics.rowsRead+=Number(x.meta?.rows_read||0);metrics.rowsWritten+=Number(x.meta?.rows_written||0);}return v.result.flatMap(x=>x.results||[]);}
async function databaseSize(){try{const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${id}`,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});const value=await response.json();return response.ok&&value.success&&Number.isFinite(value.result?.file_size)?value.result.file_size:null;}catch{return null;}}
const report={status:'running',scope:'runtime_documents_only',startedAt:new Date().toISOString(),copied:0,removedVersions:0,removedContentBytes:0,metrics};
const action=process.env.RUNTIME_ARCHIVE_ACTION||'archive';if(!['activate','archive','prune','remove'].includes(action))throw Error('runtime_archive_action_invalid');
const output='runtime-r2-migration-report.json';
try{
 const response=await fetch('https://courtwatch-app-api.ckrk9ggvrb.workers.dev/health',{redirect:'error',signal:AbortSignal.timeout(30000)}),health=await response.json();if(!response.ok||health.service!=='courtwatch-app-api'||health.runtimeStorageReader!=='r2-v1')throw Error('Deploy the R2-compatible Worker first; no migration started');
 const archive=privateR2Client(),db=createReadOnlyD1Client(query).db,read=createReadOnlyD1Client(query).query;
 if(action==='activate'){
  report.activation=await activateRuntimeR2({query,db,archive,workerCapability:health.runtimeStorageReader});report.status='verified';
 }else if(action==='remove'){
  const plan=JSON.parse(await fs.readFile('runtime-r2-prune-plan.json','utf8'));
  if(plan.version!==1||plan.databaseId!==id||!Array.isArray(plan.candidates)||!Number.isFinite(Date.parse(plan.verifiedAt))||(Date.now()-Date.parse(plan.verifiedAt)>6*60*60*1000||Date.parse(plan.verifiedAt)>Date.now()))throw Error('runtime_prune_plan_invalid_or_stale');
  if((await read("SELECT value FROM app_state WHERE key='runtimeDocumentStorage'"))[0]?.value!=='r2-v1')throw Error('runtime_prune_mode_not_active');
  report.databaseSizeBefore=await databaseSize();
  assertArchivedRuntimeCandidates(plan.candidates);
  buildIncrementalSyncPlan({current:[],incoming:plan.candidates,keyOf:r=>r.path+'|'+r.hash,sourceComplete:true});
  for(let i=0;i<plan.candidates.length;i+=20){const r=await removeArchivedRuntimeBatch({query,candidates:plan.candidates.slice(i,i+20)});report.removedVersions+=r.removedVersions;report.removedContentBytes+=r.removedContentBytes;console.log('RUNTIME_R2_REMOVED='+JSON.stringify(report));}
  report.databaseSizeAfter=await databaseSize();report.observedSizeDeltaBytes=report.databaseSizeBefore!==null&&report.databaseSizeAfter!==null?report.databaseSizeBefore-report.databaseSizeAfter:null;
  report.note='Database sizes are single API observations, possibly delayed; content bytes removed are not a physical-space guarantee.';report.status='verified';
 }else{
 if((await read("SELECT value FROM app_state WHERE key='runtimeDocumentStorage'"))[0]?.value!=='r2-v1')throw Error('runtime_r2_activate_first');
 const key='runtime/documents/v1/progress/'+action+'.json',saved=await archive.get(key),prior=saved?await saved.json():null;
 let cursor=prior?.cursor||['',''];const candidates=action==='prune'?(prior?.candidates||[]):[];
 for(;;){
  const batch=await archiveRuntimeBatch({query:read,archive,cursor,prune:action==='prune'});
  report.copied+=batch.copied;report.cursor=batch.cursor;report.done=batch.done;candidates.push(...batch.candidates);
  // Completed passes restart on the next explicit invocation: new versions are
  // published straight to R2; no recurring migration engine is introduced.
  await archive.put(key,JSON.stringify({cursor:batch.done?['','']:batch.cursor,candidates:batch.done?[]:candidates}));
  await fs.writeFile(output,JSON.stringify(report,null,2)+'\n');console.log('RUNTIME_R2_PROGRESS='+JSON.stringify({...batch,metrics}));
  if(batch.done)break;cursor=batch.cursor;
 }
 if(action==='prune')await fs.writeFile('runtime-r2-prune-plan.json',JSON.stringify({version:1,databaseId:id,verifiedAt:new Date().toISOString(),candidates},null,2)+'\n');
 report.status='verified';report.action=action;report.note=action==='archive'?'Legacy D1 copies retained; prune requires a separate explicit pass after at least 24 hours.':'Eligible verified versions older than 24 hours are listed in the prune plan; no D1 copies were removed during this read-only verification pass.';
 }
}catch(error){report.status='failed';report.error=error.message;process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await fs.writeFile(output,JSON.stringify(report,null,2)+'\n');console.log('RUNTIME_R2_MIGRATION='+JSON.stringify(report));}
