// D1_TEST_INITIAL_IMPORT / D1_TEST_IDENTICAL_ZERO_WRITES
// D1_TEST_REAL_DELTAS_ONLY / D1_TEST_INCOMPLETE_SOURCE_GUARD
import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';import {pathToFileURL} from 'node:url';import {execFileSync} from 'node:child_process';
import {database} from './search-sqlite-fixture.mjs';import {RUNTIME_DOCUMENT_FILES} from '../lib/runtime-document-plan.mjs';
test('actual ordinary publisher after activation writes only R2 bodies and one D1 pointer; replay writes zero and incomplete input cannot publish',async()=>{
 const root=await fs.mkdtemp(path.join(tmpdir(),'cw-runtime-publisher-')),f=database(),objects=new Map(),sqls=[];
 const beforeEnv={...process.env},oldFetch=globalThis.fetch,oldExit=process.exitCode;let puts=0;
 try{
  await fs.mkdir(root+'/cloudflare/app-api/scripts',{recursive:true});await fs.cp(new URL('../lib/',import.meta.url),root+'/cloudflare/app-api/lib',{recursive:true});
  await fs.copyFile(new URL('../scripts/sync-runtime-documents-d1.mjs',import.meta.url),root+'/cloudflare/app-api/scripts/sync-runtime-documents-d1.mjs');
  const fixture={status:'fixture_complete',players:[{id:'fixture'}],tournaments:[{competitionId:'FIXTURE'}]};
  for(const file of RUNTIME_DOCUMENT_FILES){await fs.mkdir(path.dirname(root+'/'+file),{recursive:true});await fs.writeFile(root+'/'+file,JSON.stringify(fixture));}
  execFileSync('git',['init','-q'],{cwd:root});execFileSync('git',['-c','user.name=test','-c','user.email=test@example.invalid','commit','--allow-empty','-qm','fixture'],{cwd:root});const sha=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  const release=JSON.parse(f.execute("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'")[0].value);release.sourceCommit=sha;
  f.execute("UPDATE app_state SET value=? WHERE key='runtimeDocumentRelease'",[JSON.stringify(release)]);f.execute("INSERT INTO app_state VALUES('runtimeDocumentStorage','r2-v1','now')");
  Object.assign(process.env,{CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_API_TOKEN:'fake',R2_ACCOUNT_ID:'a'.repeat(32),R2_BUCKET:'courtwatch-archive',R2_ACCESS_KEY_ID:'fake',R2_SECRET_ACCESS_KEY:'fake'});
  globalThis.fetch=async(url,init={})=>{
   const u=new URL(url);
   if(u.hostname==='api.cloudflare.com'){
    if(!init.body)return Response.json({success:true,result:[{name:'courtwatch-app',uuid:'test'}]});
    const {sql,params=[]}=JSON.parse(init.body);sqls.push(sql);const writes=f.writes(),results=f.execute(sql,params);
    return Response.json({success:true,result:[{success:true,results,meta:{rows_read:results.length,rows_written:f.writes()-writes}}]});
   }
   assert.equal(u.hostname,'a'.repeat(32)+'.r2.cloudflarestorage.com');
   if(init.method==='PUT'){puts++;objects.set(u.pathname,init.body);return new Response('',{status:200});}
   return objects.has(u.pathname)?new Response(objects.get(u.pathname),{status:200}):new Response('',{status:404});
  };
  const script=pathToFileURL(root+'/cloudflare/app-api/scripts/sync-runtime-documents-d1.mjs').href;
  await import(script+'?first');const report=JSON.parse(await fs.readFile(root+'/dist/v3/audits/runtime-documents-d1.json','utf8'));
  assert.equal(report.status,'verified');assert.equal(report.storage,'r2');assert.equal(puts,23);assert.ok(!sqls.some(sql=>/INSERT INTO runtime_document_chunks|SELECT seq,data FROM runtime_document_chunks/.test(sql)));
  const writes=f.writes();await import(script+'?replay');assert.equal(puts,23);assert.equal(f.writes(),writes);
  await fs.writeFile(root+'/dist/v3/diagnostics.json',JSON.stringify({...fixture,changed:true}));await import(script+'?delta');assert.equal(puts,24);assert.equal(f.writes(),writes+1);
  const pointer=f.execute("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'")[0].value;
  await fs.writeFile(root+'/dist/v3/players.json',JSON.stringify({players:[]}));await import(script+'?invalid');assert.equal(process.exitCode,1);assert.equal(puts,24);assert.equal(f.execute("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'")[0].value,pointer);
 }finally{globalThis.fetch=oldFetch;process.exitCode=oldExit;for(const k of Object.keys(process.env))if(!(k in beforeEnv))delete process.env[k];Object.assign(process.env,beforeEnv);f.close();await fs.rm(root,{recursive:true,force:true});}
});
