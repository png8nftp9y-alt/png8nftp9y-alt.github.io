// D1_WRITE_POLICY: incremental. buildIncrementalSyncPlan is enforced by runMatchReferenceCanary.
import fs from 'node:fs/promises';import {pathToFileURL} from 'node:url';
import {runMatchReferenceCanary} from './lib/match-reference-canary.mjs';
import {privateR2Client} from '../cloudflare/app-api/lib/private-r2-client.mjs';
import {createReadOnlyD1Client} from '../cloudflare/app-api/lib/read-only-d1-client.mjs';
import {MATCH_ARCHIVE_DATABASE} from '../cloudflare/app-api/lib/match-data-r2-archive.mjs';
import worker from '../cloudflare/app-api/src/index.js';
// One mutation attempt. A lost response is reconciled by an indexed read in the helper.
export function canaryD1Query({account,token,fetcher=globalThis.fetch,metrics={rowsRead:0,rowsWritten:0,requests:0}}){
 if(!/^[a-f0-9]{32}$/i.test(account||'')||!token)throw Error('match_canary_credentials');
 return async(sql,params=[])=>{
  metrics.requests++;let response;
  try{response=await fetcher(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${MATCH_ARCHIVE_DATABASE}/query`,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({sql,params}),signal:AbortSignal.timeout(20000)});}catch{throw Error('match_canary_transport_failed');}
  let body;try{body=await response.json();}catch{throw Error('match_canary_response_failed');}
  if(!response.ok||body?.success!==true||!Array.isArray(body.result)||!body.result.length||body.result.some(r=>r.success!==true))throw Error('match_canary_d1_failed:http_'+response.status);
  for(const r of body.result){if(!Number.isFinite(r.meta?.rows_read)||!Number.isFinite(r.meta?.rows_written))throw Error('match_canary_metrics');metrics.rowsRead+=r.meta.rows_read;metrics.rowsWritten+=r.meta.rows_written;}
  return body.result.flatMap(r=>r.results||[]);
 };
}
export function applicationProbe({query,archive,email}){
 const raw=createReadOnlyD1Client(query,{hydrateProfiles:false,hydrateMatches:false}).db;
 return async(id,{requireR2})=>{
  let reads=0;const actual={get:async key=>{reads++;return archive.get(key);}};
  const request=()=>new Request('https://canary.invalid/app/api/known-match-results',{method:'POST',headers:{'Cf-Access-Authenticated-User-Email':email,'X-CourtWatch-Group':'others','Content-Type':'application/json',Origin:'https://canary.invalid'},body:JSON.stringify({matchIds:[id]})});
  const response=await worker.fetch(request(),{DB:raw,ARCHIVE:actual},{}),body=await response.json();if(response.status!==200||!Array.isArray(body.matches)||body.matches.length!==1||body.matches[0].matchId!==id)throw Error('match_canary_application_response');
  if(requireR2){if(!reads)throw Error('match_canary_application_skipped_r2');const log=console.error;let failed;console.error=(...args)=>{if(args[0]?.message!=='match_canary_expected_r2_unavailable')log(...args);};try{failed=await worker.fetch(request(),{DB:raw,ARCHIVE:{get:async()=>{throw Error('match_canary_expected_r2_unavailable');}}},{});}finally{console.error=log;}if(failed.status<500)throw Error('match_canary_application_fallback');}
  return body;
 };
}
async function main(){
 const metrics={rowsRead:0,rowsWritten:0,requests:0};let report={status:'running',metrics};
 const save=async partial=>{report={...partial,metrics};await fs.writeFile('match-reference-canary-report.json',JSON.stringify(report,null,2)+'\n');console.log('MATCH_REFERENCE_CANARY='+JSON.stringify(report));};
 try{
  const query=canaryD1Query({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,metrics});
  const archive=privateR2Client({fetcher:async(url,init)=>{try{const response=await fetch(url,{...init,signal:AbortSignal.timeout(15000)});if(!response.ok&&response.status!==404){await response.body?.cancel();throw Error('match_canary_r2_failed');}return response;}catch{throw Error('match_canary_r2_failed');}}});
  const source=await fs.readFile(new URL('../cloudflare/app-api/src/index.js',import.meta.url),'utf8'),email=source.match(/const ACCESS_OWNER=\{[^}]*email:'([^']+)'/)?.[1];if(!email)throw Error('match_canary_owner_configuration');
  await save(await runMatchReferenceCanary({query,archive,applicationProbe:applicationProbe({query,archive,email}),onProgress:save}));
 }catch(error){await save(error.report||{status:'failed',error:String(error?.message||'match_canary_failed').startsWith('match_')?error.message:'match_canary_failed'});process.exitCode=1;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
