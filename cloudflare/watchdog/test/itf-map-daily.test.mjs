import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker,{itfMapSlot} from '../src/scheduler.mjs';
const workflow='courtwatch-v3-itf-tournaments-sharded.yml',cron='37 7,8 * * *',maintenance='3,13,23,33,43,53 * * * *';
async function tick(at,{runs=[],state='active',timer=cron,dispatchStatus=204,runReadError=false}={}){
 const now=Date.parse(at),fetchBefore=globalThis.fetch,nowBefore=Date.now,posts=[],pending=[];
 Date.now=()=>now;
 globalThis.fetch=async(url,init={})=>{
  const map=String(url).includes(workflow);
  if(init.method==='POST'){if(map)posts.push(String(url));return new Response(null,{status:dispatchStatus});}
  if(String(url).includes('/runs?')){if(map&&runReadError)return new Response('',{status:503});return Response.json({workflow_runs:map?runs:[{status:'completed',conclusion:'success',created_at:at,updated_at:at}]});}
  if(String(url).includes('/actions/workflows/'))return Response.json({state});
  return Response.json({generatedAt:at});
 };
 try{await worker.scheduled({cron:timer,scheduledTime:now},{COURTWATCH_GITHUB_TOKEN:'fixture'},{waitUntil:p=>pending.push(p)});await Promise.all(pending);return posts;}
 finally{globalThis.fetch=fetchBefore;Date.now=nowBefore;}
}
test('Rome slot tracks winter and summer and starts at 09:37',()=>{
 for(const [at,due] of [['2026-12-07T08:36:00Z',false],['2026-12-07T08:37:00Z',true],['2027-07-07T07:36:00Z',false],['2027-07-07T07:37:00Z',true]])assert.equal(itfMapSlot(Date.parse(at)).due,due);
});
test('daily timer dispatches at 09:37 winter and summer but not at the other UTC slot',async()=>{
 for(const [at,count] of [['2026-12-07T07:37:00Z',0],['2026-12-07T08:37:00Z',1],['2027-07-07T07:37:00Z',1]])assert.equal((await tick(at)).length,count);
 const runs=[{id:1,status:'completed',created_at:'2027-07-07T07:37:00Z'}];assert.equal((await tick('2027-07-07T08:37:00Z',{runs})).length,0);
});
test('maintenance recovers a missed daily dispatch but never duplicates a daily run',async()=>{
 assert.equal((await tick('2026-12-07T08:43:00Z',{timer:maintenance})).length,1);
 for(const status of ['completed','queued','pending','in_progress'])assert.equal((await tick('2026-12-07T08:53:00Z',{timer:maintenance,runs:[{id:1,status,conclusion:'failure',created_at:'2026-12-07T08:40:00Z'}]})).length,0);
 assert.equal((await tick('2026-12-07T08:33:00Z',{timer:maintenance})).length,0);
});
test('previous day does not suppress today; active old run and operator pause do',async()=>{
 assert.equal((await tick('2026-12-07T08:43:00Z',{runs:[{status:'completed',created_at:'2026-12-06T08:37:00Z'}]})).length,1);
 assert.equal((await tick('2026-12-07T08:43:00Z',{runs:[{status:'in_progress',created_at:'2026-12-06T08:37:00Z'}]})).length,0);
 for(const state of ['disabled_manually','disabled_inactivity'])assert.equal((await tick('2026-12-07T08:43:00Z',{state})).length,0);
 assert.equal((await tick('2026-12-07T08:43:00Z',{runReadError:true})).length,0);
});
test('one scheduler owns the daily map and deploy runs the new tests',()=>{
 const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url)));assert.ok(config.triggers.crons.includes(cron));
 const yaml=readFileSync(new URL('../../../.github/workflows/'+workflow,import.meta.url),'utf8');assert.doesNotMatch(yaml.split('permissions:')[0],/^  schedule:/m);assert.match(yaml,/workflow_dispatch:/);
 assert.match(readFileSync(new URL('../../../.github/workflows/courtwatch-cloudflare-watchdog-deploy.yml',import.meta.url),'utf8'),/itf-map-daily.test.mjs/);
});
