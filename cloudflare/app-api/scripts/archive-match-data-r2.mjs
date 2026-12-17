// D1_READ_ONLY: guarded. Explicit copy only, no mutation or application cutover.
import fs from 'node:fs/promises';
import {createReadOnlyD1Client} from '../lib/read-only-d1-client.mjs';
import {runtimeArchiveD1Query} from '../lib/runtime-archive-d1-query.mjs';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {runMatchDataArchive,MATCH_ARCHIVE_DATABASE} from '../lib/match-data-r2-archive.mjs';
const metrics={rowsRead:0,rowsWritten:0},report={status:'running',startedAt:new Date().toISOString(),databaseId:MATCH_ARCHIVE_DATABASE,metrics};
async function save(){await fs.writeFile('match-data-r2-report.json',JSON.stringify(report,null,2)+'\n');console.log('MATCH_DATA_R2='+JSON.stringify(report));}
try{
 const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
 if(!account||!token)throw Error('match_archive_credentials_missing');
 const mode=process.env.MATCH_ARCHIVE_MODE||'copy';if(!['copy','reconcile'].includes(mode))throw Error('match_archive_mode');report.mode=mode;
 const archive=privateR2Client();
 const query=createReadOnlyD1Client(runtimeArchiveD1Query({account,token,id:MATCH_ARCHIVE_DATABASE,metrics}),{hydrateProfiles:false,hydrateMatches:true,archive}).query;
 Object.assign(report,await runMatchDataArchive({query,archive,storage:'packed',...(mode==='reconcile'?{pageSize:500,readConcurrency:32}:{}),reset:process.env.MATCH_ARCHIVE_RESET==='true',onProgress:async p=>{Object.assign(report,p);await save();}}));
 if(report.status!=='verified_copy_pass')process.exitCode=2;
}catch(error){report.status='failed';report.error=error.message;process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await save();}
