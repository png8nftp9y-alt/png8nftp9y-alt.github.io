// D1_READ_ONLY: guarded. R2 copy only; no cutover or D1 deletion.
import fs from 'node:fs/promises';
import {createReadOnlyD1Client} from '../lib/read-only-d1-client.mjs';
import {runtimeArchiveD1Query} from '../lib/runtime-archive-d1-query.mjs';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {archiveDrawBatch,archiveDrawProgress,ITF_DRAW_ARCHIVE_CHECKPOINT} from '../lib/itf-draw-r2-archive.mjs';
const databaseId='cc3b23ac-7f90-4a4d-9ec3-44f0f22e6fda';
const metrics={rowsRead:0,rowsWritten:0};
const report={status:'running',scope:'itf_draw_documents_copy_only',databaseId,startedAt:new Date().toISOString(),examinedThisRun:0,copiedThisRun:0,verifiedContentBytesThisRun:0,withoutHeaderThisRun:0,metrics,d1Deleted:0,readersChanged:false};
try{
 const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
 if(!account||!token)throw Error('itf_archive_credentials_missing');
 const query=createReadOnlyD1Client(runtimeArchiveD1Query({account,token,id:databaseId,metrics})).query,archive=privateR2Client();
 const saved=await archive.get(ITF_DRAW_ARCHIVE_CHECKPOINT),prior=saved?await saved.json():null;
 if(prior&&(prior.version!==1||prior.databaseId!==databaseId||!Array.isArray(prior.cursor)||prior.cursor.length!==2||typeof prior.cursor[0]!=='string'||typeof prior.cursor[1]!=='string'||prior.cursor[0].length>512||(!/^[a-f0-9]{64}$/.test(prior.cursor[1])&&prior.cursor[1]!=='')))throw Error('itf_archive_checkpoint_invalid');
 let cursor=prior&&!prior.done?prior.cursor:['',''];
 let progress=await archiveDrawProgress(query,cursor),completedAtStart=progress.completed;
 console.log('ITF_DRAW_R2_PROGRESS='+JSON.stringify({...progress,resumed:completedAtStart>0,metrics}));
 for(;;){
  const batch=await archiveDrawBatch({query,archive,cursor});
  report.examinedThisRun+=batch.examined;report.copiedThisRun+=batch.copied;report.verifiedContentBytesThisRun+=batch.bytes;report.withoutHeaderThisRun+=batch.withoutHeader;
  cursor=batch.cursor;
  const completed=completedAtStart+report.examinedThisRun;
  progress={totalAtStart:progress.totalAtStart??progress.total,completed,remainingAtStart:Math.max(0,(progress.totalAtStart??progress.total)-completed),percentOfInitialTotal:(progress.totalAtStart??progress.total)?Number((100*completed/(progress.totalAtStart??progress.total)).toFixed(2)):100};
  Object.assign(report,{cursor,done:batch.done,progress,updatedAt:new Date().toISOString()});
  // Cursor advances only after every object in the batch passed a full R2 readback.
  await archive.put(ITF_DRAW_ARCHIVE_CHECKPOINT,JSON.stringify({version:1,databaseId,cursor,done:batch.done,updatedAt:report.updatedAt,progress}));
  await fs.writeFile('itf-draw-r2-archive-report.json',JSON.stringify(report,null,2)+'\n');
  console.log('ITF_DRAW_R2_PROGRESS='+JSON.stringify({...progress,examinedThisRun:report.examinedThisRun,copiedThisRun:report.copiedThisRun,done:batch.done,metrics}));
  if(batch.done)break;
 }
 report.status='verified_copy_pass';
 report.note='Progress counts are from a changing D1 dataset, not an atomic snapshot. Existing completed passes are rescanned on the next explicit run. Missing headers are reported separately. This copy pass does not authorize removal; readers and all writers must be migrated and verified first.';
}catch(error){report.status='failed';report.error=error.message;process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await fs.writeFile('itf-draw-r2-archive-report.json',JSON.stringify(report,null,2)+'\n');console.log('ITF_DRAW_R2_ARCHIVE='+JSON.stringify(report));}
