import test from 'node:test';import assert from 'node:assert/strict';import {privateR2Client} from '../lib/private-r2-client.mjs';
const env={R2_ACCOUNT_ID:'a'.repeat(32),R2_BUCKET:'courtwatch-archive',R2_ACCESS_KEY_ID:'key',R2_SECRET_ACCESS_KEY:'secret'};
test('transient PUT retries preserve exact object/body and refresh the signature',async()=>{
 const calls=[],delays=[];let clock=0;
 const client=privateR2Client({env,now:()=>new Date(1795910400000+1000*clock++),sleep:async ms=>delays.push(ms),fetcher:async(url,init)=>{calls.push({url,init});return new Response('',{status:calls.length<3?503:200});}});
 await client.put('runtime/document','same payload');
 assert.deepEqual(delays,[1000,2000]);assert.equal(calls.length,3);
 assert.equal(new Set(calls.map(x=>x.url)).size,1);assert.deepEqual(calls.map(x=>x.init.body),Array(3).fill('same payload'));
 assert.notEqual(calls[0].init.headers.Authorization,calls[1].init.headers.Authorization);
});
test('persistent temporary failures stop after seven attempts',async()=>{
 let calls=0;const delays=[];
 const client=privateR2Client({env,sleep:async ms=>delays.push(ms),fetcher:async()=>{calls++;return new Response('',{status:503});}});
 await assert.rejects(client.get('x'),/GET:http_503/);assert.equal(calls,7);assert.deepEqual(delays,[1000,2000,4000,8000,16000,30000]);
});
test('GET transport failures retry, permanent errors and corrupt JSON do not',async()=>{
 let calls=0;const client=privateR2Client({env,sleep:async()=>{},fetcher:async()=>{if(++calls===1)throw new TypeError('fetch failed');return new Response('broken',{status:200});}});
 const object=await client.get('x');await assert.rejects(object.json());assert.equal(calls,2);
 for(const status of [400,401,403,404]){
  let attempts=0;const denied=privateR2Client({env,sleep:async()=>assert.fail('permanent error retried'),fetcher:async()=>{attempts++;return new Response('',{status});}});
  await assert.rejects(denied.put('x','data'));assert.equal(attempts,1);
 }
});
test('all explicitly temporary HTTP statuses recover for GET',async()=>{
 for(const status of [408,429,500,502,503,504]){
  let calls=0;const client=privateR2Client({env,sleep:async()=>{},fetcher:async()=>new Response('{}',{status:++calls===1?status:200})});
  assert.deepEqual(await(await client.get('x')).json(),{});assert.equal(calls,2);
 }
});
test('private S3 requests sign exact bucket/object, payload and timestamp without exposing credentials in URLs',async()=>{
 const seen=[],client=privateR2Client({env,now:()=>new Date('2026-11-28T12:00:00Z'),fetcher:async(url,init)=>{seen.push({url,init});return new Response(init.method==='GET'?'{}':'',{status:200});}});
 await client.put('runtime/a b.json','payload');await client.get('runtime/a b.json');
 assert.equal(seen[0].url,'https://'+'a'.repeat(32)+'.r2.cloudflarestorage.com/courtwatch-archive/runtime/a%20b.json');
 assert.equal(seen[0].init.headers['x-amz-date'],'20261128T120000Z');assert.match(seen[0].init.headers.Authorization,/Credential=key\/20261128\/auto\/s3\/aws4_request/);assert.notEqual(seen[0].init.headers.Authorization,seen[1].init.headers.Authorization);assert.equal(seen[0].init.redirect,'error');assert.doesNotMatch(seen[0].url,/secret|key/);
});
test('missing credentials, denied requests, redirects and unknown errors never become empty successful data',async()=>{
 await assert.rejects(privateR2Client({env:{}}).get('x'),/credentials_missing/);
 const missing=privateR2Client({env,fetcher:async()=>new Response('',{status:404})});assert.equal(await missing.get('a'),null);await assert.rejects(missing.put('a','x'),/PUT:http_404/);
 const denied=privateR2Client({env,fetcher:async()=>new Response('',{status:403})});await assert.rejects(denied.get('a'),/GET:http_403/);
});

test('operation metrics count actual GET/PUT attempts and retries without exposing credentials',async()=>{
 let calls=0;const c=privateR2Client({env,sleep:async()=>{},fetcher:async()=>new Response('{}',{status:++calls===1?503:200})});
 await c.get('object');await c.put('object','value');assert.deepEqual(c.metrics(),{classA:1,classB:2,total:3,retries:1});
 const changed=c.metrics();changed.classA=99;assert.equal(c.metrics().classA,1);assert.doesNotMatch(JSON.stringify(c.metrics()),/secret|bucket|access|object/);
});
