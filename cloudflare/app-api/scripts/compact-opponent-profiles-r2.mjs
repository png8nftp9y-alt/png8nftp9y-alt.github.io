// D1_WRITE_POLICY: incremental. Uses buildIncrementalSyncPlan in exact helper.
import fs from 'node:fs/promises';
import {runtimeArchiveD1Query} from '../lib/runtime-archive-d1-query.mjs';
import {createReadOnlyD1Client} from '../lib/read-only-d1-client.mjs';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {OPPONENT_ARCHIVE_DATABASE} from '../lib/opponent-profile-r2-archive.mjs';
import {planCompactProfile,applyCompactProfile,activateProfileReferences,LEGACY_PROFILES_SQL} from '../lib/opponent-profile-r2-compact.mjs';
const metrics={rowsRead:0,rowsWritten:0},report={status:'running',startedAt:new Date().toISOString(),examined:0,compacted:0,sourceBytes:0,referenceBytes:0,metrics};
const checkpointKey='opponent-profiles/v1/progress/compact.json';
async function save(){await fs.writeFile('opponent-profiles-r2-compact.json',JSON.stringify(report,null,2)+'\n');console.log('OPPONENT_PROFILES_R2_COMPACT='+JSON.stringify(report));}
try{
 const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN,action=process.env.PROFILE_REFERENCE_ACTION;
 if(!account||!token||!['compact','activate'].includes(action))throw Error('opponent_compact_explicit_action_required');
 const execute=runtimeArchiveD1Query({account,token,id:OPPONENT_ARCHIVE_DATABASE,metrics}),read=createReadOnlyD1Client(execute,{hydrateProfiles:false}).query;
 if(action==='activate')Object.assign(report,await activateProfileReferences({query:execute}));
 else{
  const archive=privateR2Client(),object=await archive.get(checkpointKey),prior=object?await object.json():null;
  if(prior&&(prior.version!==1||prior.databaseId!==OPPONENT_ARCHIVE_DATABASE||typeof prior.done!=='boolean'||!Array.isArray(prior.cursor)||prior.cursor.length!==2||prior.cursor.some(v=>typeof v!=='string')))throw Error('opponent_compact_checkpoint');
  let cursor=prior&&!prior.done?prior.cursor:['',''];report.remainingAtStart=Number((await read(LEGACY_PROFILES_SQL))[0].remaining);
  for(;;){
   const rows=await read(`SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE (circuit,source_player_id)>(?,?) AND payload NOT LIKE '{"$courtwatchProfileR2":1,%' ORDER BY circuit,source_player_id LIMIT 10`,cursor);
   for(let i=0;i<rows.length;i+=4){
    const results=await Promise.allSettled(rows.slice(i,i+4).map(async row=>applyCompactProfile(await planCompactProfile(row,{archive}),{query:execute,archive})));
    for(const result of results)if(result.status==='fulfilled'){report.examined++;if(result.value.changed){report.compacted++;report.sourceBytes+=result.value.sourceBytes;report.referenceBytes+=result.value.referenceBytes;}}
    const failed=results.find(r=>r.status==='rejected');if(failed)throw failed.reason;
   }
   if(rows.length){const last=rows.at(-1),next=[last.circuit,last.source_player_id];if(JSON.stringify(next)===JSON.stringify(cursor))throw Error('opponent_compact_cursor');cursor=next;}
   const done=rows.length<10;await archive.put(checkpointKey,JSON.stringify({version:1,databaseId:OPPONENT_ARCHIVE_DATABASE,cursor,done,updatedAt:new Date().toISOString()}));
   report.cursor=cursor;report.percentOfInitialTotal=report.remainingAtStart?Number((100*report.compacted/report.remainingAtStart).toFixed(2)):100;await save();if(done)break;
  }
  report.remainingLegacy=Number((await read(LEGACY_PROFILES_SQL))[0].remaining);if(report.remainingLegacy)throw Error('opponent_compact_reconciliation_required');
  report.status='compacted_verified_versions';
 }
}catch(error){report.status='failed';report.error=error.message;process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await save();}
