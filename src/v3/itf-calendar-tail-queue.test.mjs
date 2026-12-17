import test from 'node:test';import assert from 'node:assert/strict';import {collectCalendarAtTail} from './itf-calendar-tail-queue.mjs';
const response=(skip,total=350)=>({ok:true,status:200,json:{totalItems:total,items:Array.from({length:Math.min(100,total-skip)},(_,i)=>({tournamentKey:'J-'+(skip+i)}))}});
test('a failed page goes behind untouched pages; only the failure is retried and all successes are conserved',async()=>{
 const calls=[],waits=[];let failed=false;
 const result=await collectCalendarAtTail({requestPage:async skip=>{calls.push(skip);if(skip===100&&!failed){failed=true;throw Error('timeout');}return response(skip);},retryDelays:[60000],sleep:async n=>waits.push(n)});
 assert.deepEqual(calls,[0,100,200,300,100]);assert.deepEqual(waits,[60000]);assert.equal(result.complete,true);assert.equal(result.receivedItems,350);assert.deepEqual(result.pages.map(p=>p.skip),[0,100,200,300]);
});
test('an initial inventory failure is retried once then unlocks the rest of the pages',async()=>{
 const calls=[];let failure=true;const r=await collectCalendarAtTail({requestPage:async skip=>{calls.push(skip);if(failure){failure=false;throw Error('itf_protected');}return response(skip,150);},retryDelays:[0],sleep:async()=>{}});
 assert.deepEqual(calls,[0,0,100]);assert.equal(r.complete,true);
});
test('permanent source failure keeps successful pages visible and never certifies a partial acquisition',async()=>{
 const calls=[];const r=await collectCalendarAtTail({requestPage:async skip=>{calls.push(skip);if(skip===100)throw Error('itf_access_protected');return response(skip,250);},retryDelays:[0,0],sleep:async()=>{}});
 assert.deepEqual(calls,[0,100,200,100,100]);assert.equal(r.complete,false);assert.equal(r.receivedItems,150);assert.equal(r.pending[0].skip,100);assert.equal(r.pending[0].attempts,3);
});
test('deadline prevents a new retry round and retains unfinished pages',async()=>{
 let clock=0;const calls=[];const r=await collectCalendarAtTail({requestPage:async skip=>{calls.push(skip);if(skip===100)throw Error('timeout');return response(skip,250);},retryDelays:[100],deadline:100,now:()=>clock,sleep:async()=>assert.fail('retry would cross budget')});
 assert.deepEqual(calls,[0,100,200]);assert.equal(r.complete,false);assert.equal(r.pending.length,1);
});
test('a mid-pass deadline records queued pages without fetching or losing the successful page',async()=>{
 let clock=0;const calls=[];const r=await collectCalendarAtTail({requestPage:async skip=>{calls.push(skip);clock=100;return response(skip,350);},deadline:100,now:()=>clock,retryDelays:[]});
 assert.deepEqual(calls,[0]);assert.equal(r.receivedItems,100);assert.equal(r.complete,false);assert.deepEqual(r.pending.map(p=>p.skip),[100,200,300]);
});
test('changed totals and overlapping pages are structural errors that cannot be retried into false completeness',async()=>{
 for(const mode of ['changed','duplicate']){
  const calls=[];const r=await collectCalendarAtTail({requestPage:async skip=>{calls.push(skip);if(!skip)return response(skip,200);return mode==='changed'?response(skip,201):response(0,200);},retryDelays:[0,0],sleep:async()=>assert.fail('structural mismatch must not retry')});
  assert.deepEqual(calls,[0,100]);assert.equal(r.complete,false);assert.equal(r.pending[0].retryable,false);
 }
});
test('fully acquired pages need no retry wait, including a valid empty calendar',async()=>{
 for(const total of [0,100,250]){const r=await collectCalendarAtTail({requestPage:skip=>response(skip,total),sleep:()=>assert.fail('unnecessary wait')});assert.equal(r.complete,true);assert.equal(r.receivedItems,total);assert.equal(r.pending.length,0);}
});
