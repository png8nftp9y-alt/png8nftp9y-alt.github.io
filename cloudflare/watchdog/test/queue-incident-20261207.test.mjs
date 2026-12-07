import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {excludeKnownStuckD1Run as exclude} from '../src/scheduler.mjs';
const incidents = [{"id": 47900118515, "name": "Court Watch Tennis Europe OOP and results live", "workflow_id": 346026581, "created_at": "2026-12-07T19:20:32Z", "target": "tennis-europe-oop"}, {"id": 47899889743, "name": "Court Watch acquired player search index", "workflow_id": 377954613, "created_at": "2026-12-07T19:17:09Z", "target": "acquired-search"}, {"id": 47899890134, "name": "Court Watch ITF Junior rankings", "workflow_id": 419152580, "created_at": "2026-12-07T19:17:09Z", "target": "itf-junior-recovery"}, {"id": 47899786358, "name": "Court Watch v3 ITF known labels fast", "workflow_id": 344257856, "created_at": "2026-12-07T19:15:19Z", "target": "itf-known-labels"}, {"id": 47899786119, "name": "Court Watch v3 ITF acceptance discovery 42d", "workflow_id": 341604274, "created_at": "2026-12-07T19:15:19Z", "target": "itf-acceptance-42d"}, {"id": 47899708607, "name": "Court Watch v3 ITF T-1 complete draws", "workflow_id": 344258130, "created_at": "2026-12-07T19:14:06Z", "target": "itf-t-minus-one"}, {"id": 47899521129, "name": "Court Watch Cloudflare D1 and app API", "workflow_id": 345481055, "created_at": "2026-12-07T19:12:14Z", "target": "d1"}, {"id": 37655517484, "name": "Court Watch Cloudflare D1 and app API", "workflow_id": 345481055, "created_at": "2026-10-07T16:54:44Z", "target": "d1"}, {"id": 35662602222, "name": "Court Watch v3 FITP player entries", "workflow_id": 329960816, "created_at": "2026-09-21T22:25:40Z", "target": "fitp"}];
const empty = async()=>({total_count:0,jobs:[]});
test('all reviewed watchdog incidents need exact identity and a fresh zero-job response',async()=>{
 for(const row of incidents){
  const run={...row,status:'queued'};
  assert.deepEqual(await exclude({id:row.target},[run],empty),[]);
  for(const changed of [{id:1},{workflow_id:1},{created_at:'other'},{name:'other'},{status:'in_progress'},{status:'pending'}]){
   assert.deepEqual(await exclude({id:row.target},[{...run,...changed}],empty),[{...run,...changed}]);
  }
  assert.deepEqual(await exclude({id:'unrelated'},[run],empty),[run]);
  for(const jobs of [{total_count:1,jobs:[{id:1}]},{total_count:0,jobs:[{id:1}]},{jobs:[]},{total_count:0}])assert.deepEqual(await exclude({id:row.target},[run],async()=>jobs),[run]);
  await assert.rejects(exclude({id:row.target},[run],async()=>{throw Error('503')}),/503/);
 }
});
test('hourly junior and search dispatch resume but pause, active jobs and failed reads still block',async()=>{
 const original=globalThis.fetch;
 try{
  for(const mode of ['resume','paused','real-run','jobs-exist','api-error']){
   const posts=[],pending=[];
   globalThis.fetch=async(url,init={})=>{
    const u=String(url);
    if(u.includes('/runs?')){
     const row=incidents.find(x=>u.includes(x.target==='acquired-search'?'courtwatch-acquired-player-search.yml':x.target==='itf-junior-recovery'?'courtwatch-itf-junior-rankings.yml':'NEVER'));
     const runs=row?[{...row,status:'queued'}]:[];
     if(row&&mode==='real-run')runs.unshift({id:1,status:'in_progress'});
     return Response.json({workflow_runs:runs});
    }
    if(u.includes('/jobs?'))return mode==='api-error'?new Response('',{status:503}):Response.json(mode==='jobs-exist'?{total_count:1,jobs:[{id:1}]}:{total_count:0,jobs:[]});
    if(init.method==='POST'){posts.push(u);return new Response(null,{status:204});}
    return Response.json({state:mode==='paused'?'disabled_manually':'active'});
   };
   await worker.scheduled({cron:'17 * * * *',scheduledTime:Date.parse('2026-12-08T10:17:00Z')},{COURTWATCH_GITHUB_TOKEN:'test'},{waitUntil:p=>pending.push(p)});
   const results=(await Promise.all(pending))[0];
   assert.equal(posts.length,mode==='resume'?2:0);
   assert.ok(results.every(x=>x.action===({resume:'dispatched',paused:'paused','real-run':'active','jobs-exist':'active','api-error':'error'}[mode])));
  }
 }finally{globalThis.fetch=original;}
});
