import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import worker, {excludeKnownStuckD1Run} from '../src/scheduler.mjs';

const ghost = {id: 46317860308, status: 'queued', created_at: '2026-11-29T22:27:14Z'};
test('only the known queued D1 incident with verified zero jobs is excluded', async () => {
  const read = async () => ({total_count: 0, jobs: []});
  assert.deepEqual(await excludeKnownStuckD1Run({id:'d1'},[ghost],read),[]);
  for (const target of ['fitp','d1-daily-verification']) {
    assert.deepEqual(await excludeKnownStuckD1Run({id:target},[ghost],read),[ghost]);
  }
  for (const run of [{...ghost,id:123},{...ghost,status:'in_progress'},{...ghost,status:'pending'}]) {
    assert.deepEqual(await excludeKnownStuckD1Run({id:'d1'},[run],read),[run]);
  }
  for (const jobs of [{total_count:1,jobs:[{id:1}]},{jobs:[]},{total_count:0},{total_count:0,jobs:[{id:1}]}]) {
    assert.deepEqual(await excludeKnownStuckD1Run({id:'d1'},[ghost],async()=>jobs),[ghost]);
  }
  await assert.rejects(excludeKnownStuckD1Run({id:'d1'},[ghost],async()=>{throw Error('503')}),/503/);
});

test('D1 cron resumes once; real active runs and jobs API failures still prevent dispatch', async () => {
  const original = globalThis.fetch;
  const at = Date.parse('2026-12-01T01:12:00Z');
  async function tick(runs, fail=false) {
    const calls=[],pending=[];
    globalThis.fetch=async (url,init={})=>{
      calls.push({url:String(url),...init});
      if(String(url).includes('/jobs?'))return fail?new Response('',{status:503}):Response.json({total_count:0,jobs:[]});
      if(String(url).includes('/runs?'))return Response.json({workflow_runs:runs});
      if(init.method==='POST')return new Response(null,{status:204});
      return Response.json({state:'active'});
    };
    await worker.scheduled({cron:'12,27,42,57 * * * *',scheduledTime:at},{COURTWATCH_GITHUB_TOKEN:'test'},{waitUntil:p=>pending.push(p)});
    const result=(await Promise.all(pending))[0];
    return {calls,result};
  }
  try {
    const resumed=await tick([ghost]);
    const posts=resumed.calls.filter(c=>c.method==='POST');
    assert.equal(posts.length,1);
    assert.deepEqual(JSON.parse(posts[0].body),{ref:'main',inputs:{periodic:true}});
    assert.equal(resumed.result[0].action,'dispatched');
    for (const status of ['queued','in_progress']) {
      const blocked=await tick([{id:765,status,created_at:'2026-11-30T00:00:00Z'},ghost]);
      assert.equal(blocked.result[0].action,'active');
      assert.equal(blocked.calls.filter(c=>c.method==='POST').length,0);
    }
    const failed=await tick([ghost],true);
    assert.equal(failed.result[0].action,'error');
    assert.equal(failed.calls.filter(c=>c.method==='POST').length,0);
    assert.ok(resumed.calls.every(c=>!c.url.includes('/cancel')));
  } finally {globalThis.fetch=original;}
});

test('only the outer incident queue changes; the shared D1 writer remains serialized', async () => {
  const source=await fs.readFile(new URL('../../../.github/workflows/courtwatch-cloudflare-app-api.yml',import.meta.url),'utf8');
  assert.match(source,/group: courtwatch-app-refresh-recovery-20261201\$\{\{/);
  assert.match(source, /&& '-full' \|\| ''/);
  assert.match(source,/group: courtwatch-d1-writes\s+cancel-in-progress: false\s+queue: max/);
  assert.match(source,/cancel-in-progress: false\s+queue: single/);
});
