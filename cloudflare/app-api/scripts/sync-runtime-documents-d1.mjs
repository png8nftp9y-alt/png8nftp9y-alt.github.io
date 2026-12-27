import {privateR2Client} from '../lib/private-r2-client.mjs';
import {ensureRuntimeR2Version} from '../lib/runtime-r2-publish.mjs';
import {ensureRuntimeDocumentVersion} from '../lib/verify-runtime-version.mjs';
import {assertRuntimeSourceOrder} from '../lib/runtime-source-order.mjs';
// D1_WRITE_POLICY: incremental; buildIncrementalSyncPlan in runtime-document-plan.mjs.
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {RUNTIME_DOCUMENT_FILES,encodeDocument,decodeDocument,versionStatements,releasePlan} from '../lib/runtime-document-plan.mjs';
const failureReport={status:'failed',stage:'preflight',verifiedDocuments:0,cutoverEnabled:false};
try{
const root=fileURLToPath(new URL('../../../',import.meta.url));
const sourceCommit=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
if(!account||!token)throw Error('runtime_d1_credentials_missing');
const endpoint=`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database`;
async function cf(path,body){const response=await fetch(endpoint+path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});const result=await response.json();if(!response.ok||!result.success)throw Object.assign(Error('runtime_d1_request_failed:'+response.status),{cloudflareCodes:(result.errors||[]).map(e=>e.code)});return result.result;}
const db=(await cf('?name=courtwatch-app&per_page=100')).find(d=>d.name==='courtwatch-app');
if(!db)throw Error('Existing database required; no database created');
const metrics={rowsRead:0,rowsWritten:0};
async function query(sql,params=[]){const results=await cf('/'+(db.uuid||db.id)+'/query',{sql,params});if(!results.every(r=>r.success))throw Error('runtime_d1_sql_failed');for(const r of results){metrics.rowsRead+=Number(r.meta?.rows_read||0);metrics.rowsWritten+=Number(r.meta?.rows_written||0);}return results.flatMap(r=>r.results||[]);}
const documents=[];
// Validate the ENTIRE scope before creating schema or writing content.
for(const path of RUNTIME_DOCUMENT_FILES)documents.push(encodeDocument(path,JSON.parse(await fs.readFile(root+path,'utf8'))));
const previous=(await query("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'"))[0]?.value||null;
if(previous)await assertRuntimeSourceOrder(JSON.parse(previous).sourceCommit,sourceCommit,{
 local:(old,current)=>{execFileSync('git',['merge-base','--is-ancestor',old,current],{cwd:root,stdio:'pipe'});return true;},
 compare:async(old,current)=>{
  const repository=process.env.GITHUB_REPOSITORY;if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository||'')||![old,current].every(x=>/^[a-f0-9]{40}$/.test(x)))throw Error('runtime_source_ancestry_unavailable');
  const response=await fetch(`https://api.github.com/repos/${repository}/compare/${old}...${current}`,{headers:{Accept:'application/vnd.github+json',...(process.env.GITHUB_TOKEN?{Authorization:'Bearer '+process.env.GITHUB_TOKEN}:{})},signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('runtime_source_comparison_failed:'+response.status);return(await response.json()).status;
 }
});
await query('CREATE TABLE IF NOT EXISTS runtime_document_chunks(path TEXT NOT NULL,content_hash TEXT NOT NULL,seq INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(path,content_hash,seq)) WITHOUT ROWID');
const mode=(await query("SELECT value FROM app_state WHERE key='runtimeDocumentStorage'"))[0]?.value;
if(mode&&mode!=='r2-v1')throw Error('runtime_storage_mode_unknown');
const storage=mode==='r2-v1'?'r2':'d1',archive=storage==='r2'?privateR2Client():null;
const plan=releasePlan(documents,sourceCommit,previous,{storage});
let insertedVersions=0,unchangedVersions=0;
failureReport.stage='content_verification';
for(const d of documents){
 if(await (archive?ensureRuntimeR2Version(archive,d):ensureRuntimeDocumentVersion(query,d)))insertedVersions++;else unchangedVersions++;
 failureReport.verifiedDocuments++;
}
// Publish one release pointer only AFTER every document's full-content readback.
failureReport.stage='release_publication';
for(const sql of plan.sql)await query(sql);
const actual=(await query("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'"))[0]?.value;
const expected=plan.changed?plan.value:previous;if(actual!==expected)throw Error('Runtime release pointer conflict');
const report={status:'verified',sourceCommit,verifiedDocuments:documents.length,insertedVersions,unchangedVersions,releaseChanged:plan.changed,storage,metrics,documents:plan.manifest,cutoverEnabled:false};
await fs.mkdir(root+'dist/v3/audits',{recursive:true});await fs.writeFile(root+'dist/v3/audits/runtime-documents-d1.json',JSON.stringify(report,null,2)+'\n');
console.log('RUNTIME_DOCUMENTS_D1='+JSON.stringify(report));
console.log('R2_OPERATIONS='+JSON.stringify({scope:'runtime-document-publication',...(archive?archive.metrics():{classA:0,classB:0,total:0,retries:0})}));

}catch(error){
 const report={...failureReport,error:error.message,cloudflareCodes:error.cloudflareCodes||[]};
 const folder=fileURLToPath(new URL('../../../dist/v3/audits/',import.meta.url));
 await fs.mkdir(folder,{recursive:true});await fs.writeFile(folder+'runtime-documents-d1.json',JSON.stringify(report,null,2)+'\n');
 console.error('RUNTIME_DOCUMENTS_D1_FAILED='+JSON.stringify(report));process.exitCode=1;
}
