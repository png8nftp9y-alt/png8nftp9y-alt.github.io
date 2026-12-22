import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const source=await readFile(new URL('../scripts/export-all-app-ranking-input.mjs',import.meta.url),'utf8');
for(const scenario of ['success','missing','corrupt','http'])test('ranking export with private R2: '+scenario,async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cw-ranking-r2-'));
 try{
  for(const p of ['scripts','lib','src'])await mkdir(join(dir,p));
  await writeFile(join(dir,'scripts/export.mjs'),source);
  await writeFile(join(dir,'lib/private-r2-client.mjs'),await readFile(new URL('../lib/private-r2-client.mjs',import.meta.url)));
  await writeFile(join(dir,'lib/read-only-d1-client.mjs'),`export async function openReadOnlyD1(){return{db:{},query:async()=>[{email:'first@example.invalid'},{email:'second@example.invalid'}]}}`);
  await writeFile(join(dir,'src/index.js'),`export default {async fetch(request,env){if(env.ARCHIVE.put||env.ARCHIVE.delete)throw Error('write_binding_exposed');const object=await env.ARCHIVE.get('runtime/test.json');if(!object)throw Error('missing_object');const data=await object.json();const group=request.headers.get('X-CourtWatch-Group');return Response.json({group,players:[{id:group}],matches:[{playerId:group,matchId:group,circuit:'tennis-europe'},{playerId:group,matchId:'exclude',circuit:'fitp'}]});}}`);
  await writeFile(join(dir,'package.json'),'{"type":"module"}');
  await writeFile(join(dir,'fetch.mjs'),`globalThis.fetch=async(url,init)=>{if(init.method!=='GET'||!init.headers.Authorization)throw Error('unsigned_or_mutating_request');return ${scenario==='missing'?"new Response('',{status:404})":scenario==='corrupt'?"new Response('invalid')":scenario==='http'?"new Response('',{status:403})":"Response.json({ok:true})"};};`);
  for(const file of ['te-ranking-app-projections.json','te-ranking-matches.json'])await writeFile(join(dir,file),'stale');
  const result=spawnSync(process.execPath,['--import',join(dir,'fetch.mjs'),join(dir,'scripts/export.mjs')],{cwd:dir,encoding:'utf8',env:{...process.env,R2_ACCOUNT_ID:'a'.repeat(32),R2_BUCKET:'fixture-bucket',R2_ACCESS_KEY_ID:'fixture',R2_SECRET_ACCESS_KEY:'fixture'}});
  assert.equal(result.status,scenario==='success'?0:1,result.stderr);
  if(scenario==='success'){
   const data=JSON.parse(await readFile(join(dir,'te-ranking-app-projections.json'),'utf8'));assert.equal(data.complete,true);assert.equal(data.players.length,2);assert.equal(data.matches.length,2);assert.ok(data.matches.every(m=>m.circuit==='tennis-europe'));
   const matches=JSON.parse(await readFile(join(dir,'te-ranking-matches.json'),'utf8'));assert.equal(matches[0].results.length,2);
  }else for(const file of ['te-ranking-app-projections.json','te-ranking-matches.json'])await assert.rejects(access(join(dir,file)));
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('ranking jobs stay on the supported Ubuntu version and inherit R2 secrets',async()=>{
 const workflow=await readFile(new URL('../../../.github/workflows/courtwatch-tennis-europe-rankings.yml',import.meta.url),'utf8');
 assert.doesNotMatch(workflow,/runs-on: ubuntu-latest/);assert.ok((workflow.match(/runs-on: ubuntu-24.04/g)||[]).length>=2);assert.doesNotMatch(workflow,/runs-on: (?!ubuntu-24.04)/);
 const globalEnv=workflow.split('\nenv:\n')[1].split('\njobs:')[0];for(const key of ['R2_ACCOUNT_ID','R2_BUCKET','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY'])assert.ok(globalEnv.includes(key+': ${{ secrets.'+key+' }}'));
});
