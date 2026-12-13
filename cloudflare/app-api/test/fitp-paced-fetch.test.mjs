import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pacedFitpFetch} from '../lib/fitp-paced-fetch.mjs';
test('serializes requests, keeps response bodies and continues after failure',async()=>{
 const events=[];
 const fetcher=pacedFitpFetch(async url=>{events.push(url);if(url==='bad')throw Error('offline');return new Response(url);},{wait:async ms=>events.push(ms)});
 const results=await Promise.allSettled(['one','bad','two'].map(url=>fetcher(url)));
 assert.deepEqual(events,['one',2000,'bad',2000,'two']);
 assert.equal(await results[0].value.text(),'one');assert.equal(results[1].status,'rejected');assert.equal(await results[2].value.text(),'two');
});
test('retains empty 204 responses and respects an aborted queued request',async()=>{
 let calls=0;const controller=new AbortController();controller.abort();
 const fetcher=pacedFitpFetch(async()=>{calls++;return new Response(null,{status:204});},{wait:async()=>{}});
 assert.equal((await fetcher('one')).status,204);
 await assert.rejects(fetcher('two',{signal:controller.signal}));assert.equal(calls,1);
});

test('empty source response cools the shared queue before building the next request deadline',async()=>{
 const events=[],metrics={};let calls=0;
 const fetcher=pacedFitpFetch(async()=>++calls===1?new Response(null,{status:204}):Response.json({ok:true}),{pauseMs:5000,cooldownMs:60000,metrics,wait:async ms=>events.push(['wait',ms]),onResponse:row=>events.push(['response',row.status,row.bytes])});
 await fetcher('detail',()=>{events.push(['build',1]);return{};});
 const result=await fetcher('detail',()=>{events.push(['build',2]);return{signal:AbortSignal.timeout(1000)};});
 assert.deepEqual(events.slice(0,4),[['build',1],['response',204,0],['wait',60000],['build',2]]);
 assert.deepEqual(await result.json(),{ok:true});assert.equal(metrics.emptyResponses,1);assert.equal(metrics.cooldowns,1);
});
test('successful requests resume the ordinary pace after recovery',async()=>{
 const waits=[];let calls=0;const fetcher=pacedFitpFetch(async()=>++calls===1?new Response(''):Response.json({ok:true}),{pauseMs:5000,cooldownMs:60000,wait:async ms=>waits.push(ms)});
 await fetcher('detail');await fetcher('detail');await fetcher('phase');
 assert.deepEqual(waits,[60000,5000]);
});

test('native loader retries an empty detail through the shared cooldown request factory',async()=>{
 const {loadFitpDrawLinks}=await import('../lib/fitp-draw-links.mjs');
 const id='19022DB1-3EFF-416F-8939-695F3C1ED4E7',waits=[];let calls=0;
 const request=pacedFitpFetch(async(url,init)=>{assert.deepEqual(JSON.parse(init.body),{competitionUid:id});assert.equal(init.signal.aborted,false);return ++calls===1?new Response(null,{status:204}):Response.json({CompetitionUid:id,Tournaments:[]});},{cooldownMs:60000,wait:async ms=>waits.push(ms)});
 const result=await loadFitpDrawLinks(id,()=>{throw Error('must use request factory')},{request,wait:async()=>{}});
 assert.equal(calls,2);assert.deepEqual(waits,[60000]);assert.deepEqual(result.draws,[]);
});
