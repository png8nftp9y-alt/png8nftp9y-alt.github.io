// D1_READ_ONLY: guarded. Explicit copy operation only.
import fs from 'node:fs/promises';
import {createReadOnlyD1Client} from '../lib/read-only-d1-client.mjs';
import {runtimeArchiveD1Query} from '../lib/runtime-archive-d1-query.mjs';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {runOpponentArchive,OPPONENT_ARCHIVE_DATABASE} from '../lib/opponent-profile-r2-archive.mjs';
const metrics={rowsRead:0,rowsWritten:0};
let report={status:'running',databaseId:OPPONENT_ARCHIVE_DATABASE,startedAt:new Date().toISOString(),metrics};
async function save(){await fs.writeFile('opponent-profiles-r2-report.json',JSON.stringify(report,null,2)+'\n');console.log('OPPONENT_PROFILES_R2='+JSON.stringify(report));}
try{
 const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
 if(!account||!token)throw Error('opponent_archive_credentials_missing');
 const query=createReadOnlyD1Client(runtimeArchiveD1Query({account,token,id:OPPONENT_ARCHIVE_DATABASE,metrics}),{hydrateProfiles:false,hydrateMatches:false}).query;
 const result=await runOpponentArchive({query,archive:privateR2Client(),reset:process.env.OPPONENT_ARCHIVE_RESET==='true',onProgress:async progress=>{Object.assign(report,progress);await save();}});
 Object.assign(report,result);
 if(result.status!=='verified_copy_pass')process.exitCode=1;
}catch(error){report.status='failed';report.error=error.message;process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await save();}
