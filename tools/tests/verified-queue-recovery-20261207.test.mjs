import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {verifyQueueRecovery as verify} from '../verified-queue-recovery-20261207.mjs';
const lanes={oop:{id:47899930714,workflow_id:443366813,created_at:'2026-12-07T19:17:48Z'},index:{id:47899889743,workflow_id:377954613,created_at:'2026-12-07T19:17:09Z'}};
test('only the exact incident with fresh zero-job verification permits recovery',async()=>{
 for(const [lane,identity] of Object.entries(lanes)){
  const calls=[];const request=async path=>{calls.push(path);return path.includes('/jobs')?{total_count:0,jobs:[]}:{...identity,status:'queued'};};
  assert.equal((await verify(lane,request)).state,'verified_zero_job_incident');assert.equal(calls.length,2);
  for(const changed of [{id:1},{workflow_id:1},{created_at:'other'},{status:'in_progress'},{status:'pending'}])await assert.rejects(verify(lane,async()=>({...identity,status:'queued',...changed})));
  for(const jobs of [{total_count:1,jobs:[{}]},{jobs:[]},{total_count:0},{total_count:0,jobs:[{}]}])await assert.rejects(verify(lane,async path=>path.includes('/jobs')?jobs:{...identity,status:'queued'}));
 }
});
test('API errors stop, completed/deleted incidents do not block and unknown lanes fail',async()=>{
 await assert.rejects(verify('oop',async()=>{throw Error('403')}),/403/);
 assert.equal((await verify('oop',async()=>null)).state,'deleted');
 assert.equal((await verify('index',async()=>({...lanes.index,status:'completed'}))).state,'completed');
 await assert.rejects(verify('other',async()=>null),/unknown/);
});
test('only outer lanes rotate, the shared D1 writer lease and OOP resume remain',async()=>{
 const read=name=>fs.readFile(new URL('../../.github/workflows/'+name,import.meta.url),'utf8');
 const oop=await read('courtwatch-tennis-europe-designations.yml'),index=await read('courtwatch-acquired-player-search.yml');
 assert.match(oop,/group: courtwatch-tennis-europe-designations-recovery-20261207/);
 assert.match(index,/group: courtwatch-acquired-search-recovery-20261207/);
 assert.match(index,/group: courtwatch-d1-writes\n      cancel-in-progress: false\n      queue: max/);
 assert.match(oop,/TE_LABEL_MODE: \$\{\{ inputs.mode \|\| 'continuous' \}\}/);
 assert.match(oop,/tennis-europe-designation-recovery.mjs continue/);
 for(const [text,lane] of [[oop,'oop'],[index,'index']]){assert.ok(text.includes('verified-queue-recovery-20261207.mjs '+lane));assert.match(text,/actions: read/);}
});
