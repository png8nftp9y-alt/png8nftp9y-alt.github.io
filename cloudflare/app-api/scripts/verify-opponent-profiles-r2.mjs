// D1_READ_ONLY: guarded. No R2/D1 writes, reconciliation proof only.
import fs from 'node:fs/promises';
import {createReadOnlyD1Client} from '../lib/read-only-d1-client.mjs';
import {runtimeArchiveD1Query} from '../lib/runtime-archive-d1-query.mjs';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {OPPONENT_ARCHIVE_DATABASE} from '../lib/opponent-profile-r2-archive.mjs';
import {verifyOpponentProfilesR2} from '../lib/verify-opponent-profiles-r2.mjs';
const metrics={rowsRead:0,rowsWritten:0},report={status:'running',startedAt:new Date().toISOString(),metrics};
async function save(){await fs.writeFile('opponent-profiles-r2-readiness.json',JSON.stringify(report,null,2)+'\n');console.log('OPPONENT_PROFILES_R2_READINESS='+JSON.stringify(report));}
try{
 const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;if(!account||!token)throw Error('opponent_verify_credentials_missing');
 const query=createReadOnlyD1Client(runtimeArchiveD1Query({account,token,id:OPPONENT_ARCHIVE_DATABASE,metrics}),{hydrateProfiles:false,hydrateMatches:false}).query;
 Object.assign(report,await verifyOpponentProfilesR2({query,archive:privateR2Client(),onProgress:async p=>{Object.assign(report,p);await save();}}));
 if(process.env.OPPONENT_REQUIRE_REFERENCES==='1'&&report.legacyProfiles!==0)throw Error('opponent_verify_legacy_dependency');
}catch(error){report.status='failed';report.error=error.message;process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await save();}
