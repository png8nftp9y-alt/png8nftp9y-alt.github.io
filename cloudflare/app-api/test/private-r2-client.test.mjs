import test from 'node:test';import assert from 'node:assert/strict';import {privateR2Client} from '../lib/private-r2-client.mjs';
const env={R2_ACCOUNT_ID:'a'.repeat(32),R2_BUCKET:'courtwatch-archive',R2_ACCESS_KEY_ID:'key',R2_SECRET_ACCESS_KEY:'secret'};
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
