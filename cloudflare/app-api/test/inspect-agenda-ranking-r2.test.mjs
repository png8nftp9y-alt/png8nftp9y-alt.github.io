import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const source=await readFile(new URL('../scripts/inspect-agenda-ranking-link.mjs',import.meta.url),'utf8');
for(const scenario of ['success','missing-object','invalid-json','denied','missing-ranking'])test('Agenda ranking verification via R2: '+scenario,async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cw-agenda-r2-'));
 try{
  for(const p of ['scripts','lib','src'])await mkdir(join(dir,p));
  await writeFile(join(dir,'package.json'),'{"type":"module"}');
  await writeFile(join(dir,'scripts/check.mjs'),source);
  await writeFile(join(dir,'lib/private-r2-client.mjs'),await readFile(new URL('../lib/private-r2-client.mjs',import.meta.url)));
  await writeFile(join(dir,'lib/read-only-d1-client.mjs'),`export async function openReadOnlyD1(){return {db:{},query:async()=>[]}}`);
  await writeFile(join(dir,'src/index.js'),`const account={email:'fixture@example.invalid'};export default{async fetch(request,env){if(env.ARCHIVE.put||env.ARCHIVE.delete)throw Error('write_binding_exposed');const obj=await env.ARCHIVE.get('runtime/fixture.json');if(!obj)throw Error('missing_r2_object');await obj.json();const url=new URL(request.url);if(url.pathname.endsWith('/player-ranking'))return Response.json({rankings:[{category:'B14',ranking:42}],latestRankingDates:{B14:'2026-11-24'}});return Response.json({players:[{id:'p1',name:'Test Cereghini'},{id:'p2',name:'Test Arginelli'}],matches:[{playerId:'p1',id:'m1',date:'2026-11-29',event:'B14',playerTeRanking:${scenario==='missing-ranking'?'null':'42'}}]});}}`);
  await writeFile(join(dir,'fetch.mjs'),`globalThis.fetch=async(url,init)=>{if(init.method!=='GET'||!init.headers.Authorization)throw Error('unsigned_or_mutating_request');return ${scenario==='missing-object'?"new Response('',{status:404})":scenario==='invalid-json'?"new Response('invalid')":scenario==='denied'?"new Response('',{status:403})":"Response.json({ok:true})"};};`);
  const result=spawnSync(process.execPath,['--import',join(dir,'fetch.mjs'),join(dir,'scripts/check.mjs')],{cwd:dir,encoding:'utf8',env:{...process.env,CW_REQUIRE_COMPLETE:'1',CW_DIAGNOSTIC_DATE:'2026-11-29',R2_ACCOUNT_ID:'a'.repeat(32),R2_BUCKET:'fixture-bucket',R2_ACCESS_KEY_ID:'fixture',R2_SECRET_ACCESS_KEY:'fixture'}});
  assert.equal(result.status,scenario==='success'?0:1,result.stderr);
  if(scenario==='success'){const line=result.stdout.split('\n').find(x=>x.startsWith('AGENDA_RANKING_LINK_DIAGNOSIS='));const d=JSON.parse(line.split('=')[1]);assert.equal(d.cases.length,4);assert.ok(d.cases.every(x=>x.playersFound===1));assert.equal(d.cases[0].profiles[0].matches[0].displayedRankingEqualsCurrent,true);}
  if(scenario==='missing-ranking')assert.match(result.stderr,/agenda_current_rank_missing/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
