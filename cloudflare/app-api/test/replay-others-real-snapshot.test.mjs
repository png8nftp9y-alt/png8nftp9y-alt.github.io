// D1_TEST_READ_ONLY_TRANSPORT
// D1_TEST_MUTATIONS_REJECTED
import '../../../tools/tests/read-only-replay-db.test.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,mkdir,writeFile,rm,access} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const source=await readFile(new URL('../../../tools/replay-others-real-snapshot.mjs',import.meta.url),'utf8');
// Keep real evidence code and its transitive imports in the isolated replay fixture.
async function prepareEvidenceModules(directory){
 for(const [target,source] of [
  ['tools/read-only-replay-archive.mjs','../../../tools/read-only-replay-archive.mjs'],
  ['tools/lib/immutable-replay-cache.mjs','../../../tools/lib/immutable-replay-cache.mjs'],
  ['cloudflare/app-api/lib/private-r2-client.mjs','../lib/private-r2-client.mjs'],
  ['cloudflare/app-api/lib/runtime-document-reader.mjs','../lib/runtime-document-reader.mjs'],
  ['cloudflare/app-api/lib/runtime-r2-format.mjs','../lib/runtime-r2-format.mjs'],
  ['tools/lib/europe-draw-evidence.mjs','../../../tools/lib/europe-draw-evidence.mjs'],
  ...['player-circuit-profiles.mjs','player-identity-lookup.mjs','player-nationality.mjs'].map(name=>['cloudflare/app-api/lib/'+name,'../lib/'+name])
 ]){await mkdir(join(directory,target,'..'),{recursive:true});await writeFile(join(directory,target),await readFile(new URL(source,import.meta.url),'utf8'));}
}
for(const status of [200,500])test(`read-only replay exits correctly for ${status} and cannot reuse a stale snapshot`,async()=>{
 const directory=await mkdtemp(join(tmpdir(),'cw-replay-'));
 try{
  await prepareEvidenceModules(directory);
  await mkdir(join(directory,'cloudflare/app-api/src'),{recursive:true});
  await writeFile(join(directory,'cloudflare/app-api/src/index.js'),`const user={email:'fixture@example.invalid'}; export default {async fetch(request,env){await env.DB.prepare('SELECT payload FROM app_players').all();return Response.json(${status===200?"{group:'others',players:[],tournaments:[],matches:[]}":"{error:'internal_error'}"},{status:${status}})}};`);
  await writeFile(join(directory,'tools/read-only-replay-db.mjs'),await readFile(new URL('../../../tools/read-only-replay-db.mjs',import.meta.url),'utf8'));
  await writeFile(join(directory,'package.json'),'{"type":"module"}');
  await writeFile(join(directory,'tools/replay.mjs'),source);
  await writeFile(join(directory,'fetch.mjs'),`globalThis.fetch=async url=>Response.json({success:true,result:String(url).includes('/query')?[{success:true,results:[]}]:[{name:'courtwatch-app',uuid:'fixture-db'}]});`);
  const snapshot=join(directory,'snapshot.json');await writeFile(snapshot,'{"stale":true}');
  const result=spawnSync(process.execPath,['--import',join(directory,'fetch.mjs'),join(directory,'tools/replay.mjs')],{cwd:directory,encoding:'utf8',env:{...process.env,COURTWATCH_R2_REPLAY_CACHE_DIR:join(directory,'r2-cache'),COURTWATCH_OTHERS_SNAPSHOT_PATH:snapshot,CLOUDFLARE_ACCOUNT_ID:'fixture',CLOUDFLARE_API_TOKEN:'fixture'}});
  assert.equal(result.status,status===200?0:1,result.stderr);assert.match(result.stdout,new RegExp('"status":'+status));
  if(status===200)assert.deepEqual(JSON.parse(await readFile(snapshot,'utf8')),{group:'others',players:[],tournaments:[],matches:[]});
  else await assert.rejects(access(snapshot),{code:'ENOENT'});
 }finally{await rm(directory,{recursive:true,force:true});}
});
test('a caught 7500 cannot certify or export a successful snapshot',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'cw-replay-failure-'));
 try{
  await prepareEvidenceModules(directory);
  await mkdir(join(directory,'cloudflare/app-api/src'),{recursive:true});
  await writeFile(join(directory,'cloudflare/app-api/src/index.js'),"const user={email:'fixture@example.invalid'};export default{async fetch(request,env){try{await env.DB.prepare('SELECT payload FROM matches').all()}catch{}return Response.json({group:'others',players:[],tournaments:[],matches:[]})}};");
  await writeFile(join(directory,'package.json'),'{"type":"module"}');
  await writeFile(join(directory,'tools/replay.mjs'),source);
  await writeFile(join(directory,'tools/read-only-replay-db.mjs'),await readFile(new URL('../../../tools/read-only-replay-db.mjs',import.meta.url),'utf8'));
  await writeFile(join(directory,'fetch.mjs'),"globalThis.fetch=async url=>Response.json(String(url).includes('/query')?{success:false,errors:[{code:7500,message:'internal error'}]}:{success:true,result:[{name:'courtwatch-app',uuid:'fixture-db'}]});");
  const snapshot=join(directory,'snapshot.json');await writeFile(snapshot,'{"stale":true}');
  const result=spawnSync(process.execPath,['--import',join(directory,'fetch.mjs'),join(directory,'tools/replay.mjs')],{cwd:directory,encoding:'utf8',env:{...process.env,COURTWATCH_R2_REPLAY_CACHE_DIR:join(directory,'r2-cache'),COURTWATCH_OTHERS_SNAPSHOT_PATH:snapshot,CLOUDFLARE_ACCOUNT_ID:'fixture',CLOUDFLARE_API_TOKEN:'fixture'}});
  assert.equal(result.status,1,result.stderr);assert.match(result.stdout,/diagnostic_failed/);assert.match(result.stdout,/7500/);await assert.rejects(access(snapshot),{code:'ENOENT'});
 }finally{await rm(directory,{recursive:true,force:true});}
});
for(const group of ['main','others'])for(const outcome of ['valid','missing','denied','corrupt'])test(`real runtime R2 replay ${group}: ${outcome} cannot bypass integrity or reuse stale output`,async()=>{
 const directory=await mkdtemp(join(tmpdir(),'cw-replay-r2-'));
 try{
  await prepareEvidenceModules(directory);
  await mkdir(join(directory,'cloudflare/app-api/src'),{recursive:true});
  await writeFile(join(directory,'package.json'),'{"type":"module"}');
  await writeFile(join(directory,'tools/replay.mjs'),source);
  await writeFile(join(directory,'tools/read-only-replay-db.mjs'),await readFile(new URL('../../../tools/read-only-replay-db.mjs',import.meta.url),'utf8'));
  await writeFile(join(directory,'cloudflare/app-api/src/index.js'),`import {runtimeDocumentReader} from '../lib/runtime-document-reader.mjs';const user={email:'fixture@example.invalid'};export default {async fetch(request,env){if('put' in env.ARCHIVE||'delete' in env.ARCHIVE)throw Error('archive_writable');const data=await runtimeDocumentReader(env.DB,env.ARCHIVE).get('dist/v3/players.json');return Response.json({group:request.headers.get('X-CourtWatch-Group'),players:data.players,tournaments:[],matches:[]})}};`);
  await writeFile(join(directory,'fetch.mjs'),`import {createHash} from 'node:crypto';import {gzipSync} from 'node:zlib';
const text=JSON.stringify({players:[{id:'r2-player',name:'Fixture'}]}),hash=createHash('sha256').update(text).digest('hex'),path='dist/v3/players.json',key='runtime/documents/v1/'+hash+'/'+path;
const record={path,hash,bytes:Buffer.byteLength(text),storage:'r2',key};const manifest={version:1,documents:Array.from({length:23},()=>record)};
const object={version:1,path,hash,bytes:record.bytes,encoded:gzipSync(${JSON.stringify(outcome)}==='corrupt'?'{}':text).toString('base64')};
globalThis.fetch=async(url,init={})=>{
 if(String(url).includes('.r2.cloudflarestorage.com/')){if(init.method!=='GET')throw Error('unexpected_r2_mutation');return ${JSON.stringify(outcome)}==='missing'?new Response('',{status:404}):${JSON.stringify(outcome)}==='denied'?new Response('',{status:403}):Response.json(object);}
 if(String(url).includes('/query')){const {sql}=JSON.parse(init.body);if(!sql.includes('runtimeDocumentRelease'))throw Error('unexpected_D1_chunk_fallback');return Response.json({success:true,result:[{success:true,results:[{value:JSON.stringify(manifest)}]}]});}
 return Response.json({success:true,result:[{name:'courtwatch-app',uuid:'fixture-db'}]});
};`);
  const snapshot=join(directory,'snapshot.json');await writeFile(snapshot,'{"stale":true}');
  const result=spawnSync(process.execPath,['--import',join(directory,'fetch.mjs'),join(directory,'tools/replay.mjs')],{cwd:directory,encoding:'utf8',env:{...process.env,COURTWATCH_R2_REPLAY_CACHE_DIR:join(directory,'r2-cache'),COURTWATCH_REPLAY_GROUP:group,COURTWATCH_OTHERS_SNAPSHOT_PATH:snapshot,COURTWATCH_R2_REPLAY_CACHE_DIR:join(directory,'r2-replay-cache'),CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_API_TOKEN:'fixture',R2_BUCKET:'courtwatch-archive',R2_ACCOUNT_ID:'a'.repeat(32),R2_ACCESS_KEY_ID:'fixture',R2_SECRET_ACCESS_KEY:'fixture'}});
  assert.equal(result.status,outcome==='valid'?0:1,result.stderr+'\n'+result.stdout);
  if(outcome==='valid'){const saved=JSON.parse(await readFile(snapshot,'utf8'));assert.equal(saved.group,group);assert.equal(saved.players[0].id,'r2-player');}
  else {await assert.rejects(access(snapshot),{code:'ENOENT'});assert.match(result.stdout,/diagnostic_failed/);assert.match(result.stdout,outcome==='missing'?/runtime_r2_document_missing/:outcome==='denied'?/GET:http_403/:/runtime_document_corrupt/);}
 }finally{await rm(directory,{recursive:true,force:true});}
});
