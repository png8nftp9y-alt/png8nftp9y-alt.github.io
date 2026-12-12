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
