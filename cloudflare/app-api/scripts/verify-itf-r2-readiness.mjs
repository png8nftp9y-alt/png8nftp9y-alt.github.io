// D1_READ_ONLY: guarded. No writes to D1 or R2; never authorizes deletion alone.
import fs from 'node:fs/promises';
import {createReadOnlyD1Client} from '../lib/read-only-d1-client.mjs';
import {runtimeArchiveD1Query} from '../lib/runtime-archive-d1-query.mjs';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {headerTables,verifyItfR2Page} from '../lib/verify-itf-r2-readiness.mjs';
const databaseId='cc3b23ac-7f90-4a4d-9ec3-44f0f22e6fda',metrics={rowsRead:0,rowsWritten:0};
const report={status:'running',databaseId,startedAt:new Date().toISOString(),verified:0,bytes:0,tables:{},metrics,d1ContentReads:0,remoteWrites:0,limitations:['Header inventory changes during verification; not an atomic snapshot.','Verifies the application document reader, not every screen or live browser interaction.','No removal is performed or authorized by this report alone.']};
try{
 const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
 if(!account||!token)throw Error('itf_readiness_credentials_missing');
 const query=createReadOnlyD1Client(runtimeArchiveD1Query({account,token,id:databaseId,metrics})).query,client=privateR2Client(),archive={get:key=>client.get(key)};
 for(const table of headerTables){
  const [{total}]=await query(`SELECT COUNT(*) AS total FROM ${table}`);
  let cursor=['',''];const state=report.tables[table]={totalAtStart:Number(total),verified:0,done:false};
  for(;;){
   const page=await verifyItfR2Page({query,archive,table,cursor});cursor=page.cursor;
   state.verified+=page.verified;state.done=page.done;report.verified+=page.verified;report.bytes+=page.bytes;
   state.remainingAtStart=Math.max(0,state.totalAtStart-state.verified);state.percentOfInitialTotal=state.totalAtStart?Number((100*state.verified/state.totalAtStart).toFixed(2)):100;
   report.updatedAt=new Date().toISOString();await fs.writeFile('itf-r2-readiness.json',JSON.stringify(report,null,2)+'\n');
   console.log('ITF_R2_READINESS_PROGRESS='+JSON.stringify({table,...state,metrics}));
   if(page.done)break;
  }
 }
 if(!report.verified)throw Error('itf_readiness_empty_inventory');
 report.status='verified_r2_without_d1_content';
}catch(error){report.status='failed';report.error=error.message;process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await fs.writeFile('itf-r2-readiness.json',JSON.stringify(report,null,2)+'\n');console.log('ITF_R2_READINESS='+JSON.stringify(report));}
