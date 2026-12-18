// D1_WRITE_POLICY: incremental. buildIncrementalSyncPlan is enforced by compactMatchData.
import fs from 'node:fs/promises';import {pathToFileURL} from 'node:url';
import {buildMatchCompactIndex,compactMatchData} from './lib/match-data-r2-compact.mjs';
import {privateR2Client} from '../cloudflare/app-api/lib/private-r2-client.mjs';
import {canaryD1Query,applicationProbe} from './match-reference-canary.mjs';
import {assertReadOnlyQuery} from '../cloudflare/app-api/lib/read-only-d1-query.mjs';
import {payloadHash} from '../cloudflare/app-api/lib/match-reference-import.mjs';
const clean=report=>({...report,tables:report.tables?Object.fromEntries(Object.entries(report.tables).map(([table,s])=>[table,{scanned:s.scanned,converted:s.converted,verified:s.verified,sourceBytes:s.sourceBytes,referenceBytes:s.referenceBytes,scanDone:s.scanDone,pending:s.pending.length,pendingReasons:s.pending.reduce((counts,p)=>(counts[p.error]=(counts[p.error]||0)+1,counts),{}),cursorHash:payloadHash(JSON.stringify(s.cursor))}])):undefined});
async function main(){
 const action=process.argv[2];if(!['index','compact'].includes(action))throw Error('match_compact_explicit_action_required');
 const budgetMs=Number(process.env.MATCH_COMPACT_BUDGET_MINUTES|| (action==='index'?10:15))*60000;if(!Number.isFinite(budgetMs)||budgetMs<60000||budgetMs>1800000)throw Error('match_compact_budget');
 const metrics={rowsRead:0,rowsWritten:0,requests:0},archive=privateR2Client();let report={status:'running',action,metrics};
 const save=async partial=>{report={...clean(partial),action,metrics};await fs.writeFile('match-data-r2-compact-report.json',JSON.stringify(report,null,2)+'\n');console.log('MATCH_DATA_R2_COMPACT='+JSON.stringify(report));};
 try{
  if(action==='index')await save(await buildMatchCompactIndex({archive,budgetMs,onProgress:save}));
  else{
   const execute=canaryD1Query({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,metrics});
   const query=async(sql,params=[])=>{let readOnly=false;try{assertReadOnlyQuery(sql);readOnly=true;}catch{}for(let attempt=0;;attempt++)try{return await execute(sql,params);}catch(error){if(!readOnly||attempt>=5||!/^match_canary_(transport_failed|response_failed|d1_failed:http_(200|408|429|500|502|503|504))$/.test(error.message))throw error;console.warn('MATCH_COMPACT_READ_RETRY attempt='+(attempt+2));await new Promise(r=>setTimeout(r,1000*2**attempt));}};
   const result=await compactMatchData({query,archive,budgetMs,onProgress:save});
   if(result.status==='historical_references_verified'){
    const source=await fs.readFile(new URL('../cloudflare/app-api/src/index.js',import.meta.url),'utf8'),email=source.match(/const ACCESS_OWNER=\{[^}]*email:'([^']+)'/)?.[1];if(!email)throw Error('match_compact_owner_configuration');
    const samples=await query("SELECT id FROM matches WHERE id>=? AND id<? ORDER BY id LIMIT 1",['te|','te}']);if(!samples.length)throw Error('match_compact_application_sample');
    await applicationProbe({query,archive,email})(samples[0].id,{requireR2:true});result.application='r2_read_verified';
   }
   await save(result);if(result.status==='pending_records')process.exitCode=2;
  }
  if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,`ready=${report.ready===true}\ncontinue=${report.continue===true}\ncomplete=${report.status==='historical_references_verified'}\n`);
 }catch(error){await save({status:'failed',error:/^(match_[a-z0-9_]+|match_canary_d1_failed:http_[0-9]{3}|runtime_private_r2_(credentials_missing|failed:(GET|PUT):http_[0-9]{3}))$/.test(error?.message||'')?error.message:'match_compact_operation_failed',continue:false});process.exitCode=1;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
