// D1_WRITE_POLICY: incremental. buildIncrementalSyncPlan is enforced by the exact removal helper.
import fs from 'node:fs/promises';
import {createReadOnlyD1Client} from '../lib/read-only-d1-client.mjs';
import {runtimeArchiveD1Query} from '../lib/runtime-archive-d1-query.mjs';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {archiveDrawProgress} from '../lib/itf-draw-r2-archive.mjs';
import {ITF_PRUNE_DATABASE,MAX_PRUNE_PAYLOAD,planItfDrawRemoval,assertItfPrunePlan,removeItfDrawBatch} from '../lib/itf-draw-r2-prune.mjs';
const action=process.env.ITF_PRUNE_ACTION,runId=process.env.GITHUB_RUN_ID;
const metrics={rowsRead:0,rowsWritten:0},report={scope:'itf_draw_document_chunks_only',action,startedAt:new Date().toISOString(),status:'running',examined:0,eligible:0,removedVersions:0,removedContentBytes:0,skipped:{},metrics,headersModified:0,associationsModified:0,r2Writes:0};
const output='itf-r2-prune-report.json';
async function save(){await fs.writeFile(output,JSON.stringify(report,null,2)+'\n');console.log('ITF_R2_PRUNE_PROGRESS='+JSON.stringify(report));}
try{
 if(!['prepare','remove'].includes(action)||!runId)throw Error('itf_prune_explicit_action_and_run_required');
 const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
 if(!account||!token)throw Error('itf_prune_credentials_missing');
 async function databaseSize(){try{const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${ITF_PRUNE_DATABASE}`,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)}),data=await r.json();return r.ok&&data.success&&Number.isFinite(data.result?.file_size)?data.result.file_size:null;}catch{return null;}}
 const execute=runtimeArchiveD1Query({account,token,id:ITF_PRUNE_DATABASE,metrics});
 const query=createReadOnlyD1Client(execute).query,client=privateR2Client(),archive={get:key=>client.get(key)};
 if(action==='prepare'){
  const initial=await archiveDrawProgress(query,['','']);report.totalAtStart=initial.total;
  const candidates=[];let cursor=['',''];
  for(;;){
   const rows=await query('SELECT draw_key,content_sha256 FROM itf_draw_document_chunks WHERE (draw_key,content_sha256)>(?,?) GROUP BY draw_key,content_sha256 ORDER BY draw_key,content_sha256 LIMIT 10',cursor);
   for(const row of rows){const result=await planItfDrawRemoval({query,archive,drawKey:row.draw_key,hash:row.content_sha256});report.examined++;
    if(result.candidate){candidates.push(result.candidate);report.eligible++;}else report.skipped[result.skip]=(report.skipped[result.skip]||0)+1;
   }
   report.remainingAtStart=Math.max(0,initial.total-report.examined);report.percentOfInitialTotal=initial.total?Number((100*report.examined/initial.total).toFixed(2)):100;
   await save();if(rows.length<10)break;const last=rows.at(-1);cursor=[last.draw_key,last.content_sha256];
  }
  const plan={version:1,databaseId:ITF_PRUNE_DATABASE,runId,complete:true,verifiedAt:new Date().toISOString(),candidates};assertItfPrunePlan(plan,{runId});
  await fs.writeFile('itf-r2-prune-plan.json',JSON.stringify(plan)+'\n');report.status='verified_plan_no_deletion';
 }else{
  const plan=JSON.parse(await fs.readFile('itf-r2-prune-plan.json','utf8'));assertItfPrunePlan(plan,{runId});report.total=plan.candidates.length;report.databaseSizeBefore=await databaseSize();
  let batch=[];async function flush(){if(!batch.length)return;
   // Recheck freshness immediately before each bounded atomic mutation. Writes are never retried.
   assertItfPrunePlan({...plan,candidates:batch},{runId});
   const result=await removeItfDrawBatch({query:execute,archive,candidates:batch});
   report.removedVersions+=result.removedVersions;report.removedContentBytes+=result.removedContentBytes;report.blocked=result.blocked;
   report.processed=(report.processed||0)+batch.length;report.remaining=report.total-report.processed;report.percent=report.total?Number((100*report.processed/report.total).toFixed(2)):100;
   await save();batch=[];
   if(result.blocked.length)throw Error('itf_prune_atomic_guard_blocked_changed_versions');
  }
  for(const candidate of plan.candidates){
   // Fresh full application-reader verification of R2 before deletion; never D1 fallback.
   if(batch.length&&(batch.length===10||batch.reduce((n,c)=>n+c.payloadBytes+1,2)+candidate.payloadBytes+1>MAX_PRUNE_PAYLOAD))await flush();
   batch.push(candidate);
  }
  await flush();const remaining=await archiveDrawProgress(query,['','']);report.remainingD1Versions=remaining.total;report.databaseSizeAfter=await databaseSize();report.observedSizeDeltaBytes=report.databaseSizeBefore!==null&&report.databaseSizeAfter!==null?report.databaseSizeBefore-report.databaseSizeAfter:null;
  report.status='verified_exact_content_removal';
 }
 report.note='Only ITF chunk contents are eligible. Headers and participation remain in D1. No R2 writes. Content bytes are not a physical-space guarantee; database sizes are single API observations and may be delayed. Inventory is not an atomic snapshot. A failed/interrupted run can be restarted with a new plan over remaining chunks; no automatic restart or mutation retry.';
}catch(error){report.status='failed';report.error=error.message;process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await save();}
