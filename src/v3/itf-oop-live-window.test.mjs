import test from 'node:test';
import assert from 'node:assert/strict';
import {acquireLiveWindow,liveStatusKey} from './itf-oop-live-window.mjs';
import {OopPublisher} from './itf-oop-store.mjs';
import {oopBucketKey,oopBucket} from '../../cloudflare/app-api/lib/itf-oop.mjs';
import {renderOopAdmin} from '../../cloudflare/app-api/lib/admin-itf-oop.mjs';
const tournament={competitionId:'J-J30-NCA-2026-005',name:'Managua',sourceUrl:'https://www.world.tennis/en/tournament/j30-managua/nca/2026/j-j30-nca-2026-005/',startDate:'2026-12-14',endDate:'2026-12-19'};
const days=[13,14,15,16,17,18].map(n=>({orderOfPlayDayId:n,playDateString:`2026-12-${n}`}));
const raw=(day,time='09:00',score=false)=>[{courtName:'Court 2',matches:[{matchId:100+day,eventDesc:'Boys Singles',roundGroupDesc:'First Round',schedule:time,teams:[{players:[{playerId:'800602934',givenName:'Evan',familyName:'Palumbo'}],scores:score?[{score:6}]:[],isWinner:score},{players:[{playerId:'800855630',givenName:'Caiden',familyName:'Lin'}],scores:score?[{score:2}]:[],isWinner:false}]}]}];
const block=()=>Object.assign(Error('itf_oop_access_protected'),{diagnostic:{responseKind:'security_challenge'}});
function fixture(){const data=new Map(),puts=[];const store={get:async k=>structuredClone(data.get(k)||null),put:async(k,v)=>{puts.push(k);data.set(k,structuredClone(v));}};return {data,puts,store,publisher:new OopPublisher(store,'live',null,{defer:true})};}
const source=(url)=>url.includes('GetOrderOfPlayDays')?days:raw(Number(new URL(url).searchParams.get('orderOfPlayDayId')));
const run=(f,options={})=>acquireLiveWindow({selected:[tournament],publisher:f.publisher,store:f.store,get:source,today:'2026-12-16',retryDelays:[],...options});
test('live reads only D-2 through D+1, current/future first; all are reread on the next run',async()=>{
 const f=fixture(),calls=[];await run(f,{get:async url=>{calls.push(url);return source(url);}});
 assert.deepEqual(calls.slice(1).map(u=>Number(new URL(u).searchParams.get('orderOfPlayDayId'))),[16,17,14,15]);
 const count=f.puts.filter(k=>k.includes('/players/')).length;
 f.publisher=new OopPublisher(f.store,'live',await f.store.get('itf/oop-v1/live/checkpoint.json'),{defer:true});
 await run(f,{get:async url=>{calls.push(url);return source(url);}});
 assert.equal(calls.length,10);assert.equal(f.puts.filter(k=>k.includes('/players/')).length,count);
});
test('past Incapsula is a visible warning; current partial publication remains usable',async()=>{
 const f=fixture(),calls=[];const result=await run(f,{get:async u=>{calls.push(u);if(u.endsWith('=14'))throw block();return source(u);},retryDelays:[0],sleep:async()=>{}});
 assert.equal(result.status,'partial');assert.equal(result.failures.length,0);assert.equal(result.warnings[0].date,'2026-12-14');assert.equal(result.pending.length,0);
 assert.equal(calls.filter(u=>u.endsWith('=14')).length,1);assert.equal(result.processed[0].matches,3);
 assert.equal(f.data.get(oopBucketKey('live',oopBucket('800602934'))).players['800602934'].length,3);
});
test('today protection is retried after every other first-pass day, without rereading successes',async()=>{
 const f=fixture(),calls=[];let failed=false;const result=await run(f,{get:async u=>{calls.push(u);if(u.endsWith('=16')&&!failed){failed=true;throw block();}return source(u);},retryDelays:[0],sleep:async()=>{}});
 assert.equal(result.status,'green');assert.ok(calls.indexOf(calls.find(u=>u.endsWith('=15')))<calls.lastIndexOf(calls.find(u=>u.endsWith('=16'))));
 assert.equal(calls.filter(u=>u.endsWith('=17')).length,1);assert.equal(result.coverage[`${tournament.competitionId}|16`].attempts,2);
});
test('persistent protection is bounded, stays red and retained in the monitoring queue',async()=>{
 const f=fixture();let calls=0;const result=await run(f,{get:async u=>{if(u.endsWith('=17')){calls++;throw block();}return source(u);},retryDelays:[0,0],sleep:async()=>{}});
 assert.equal(calls,3);assert.equal(result.status,'red');assert.equal(result.pending[0].date,'2026-12-17');assert.equal(result.processed[0].matches,3);assert.equal(f.data.get(liveStatusKey).pending.length,1);
});
test('inventory protection is critical because it cannot be assigned to a past date',async()=>{
 const f=fixture();let calls=0;const result=await run(f,{get:async()=>{calls++;throw block();},retryDelays:[0],sleep:async()=>{}});
 assert.equal(calls,2);assert.equal(result.failures[0].stage,'days_inventory');assert.equal(result.pending.length,1);assert.equal(result.processed.length,0);
});
test('incomplete day is skipped, never certified or confused with official empty data',async()=>{
 const f=fixture();let calls=0;const result=await run(f,{get:async u=>{if(u.endsWith('=16')){calls++;return {status:'incomplete'};}return source(u);},retryDelays:[0],sleep:async()=>{}});
 assert.equal(calls,1);assert.equal(result.status,'red');assert.equal(result.processed[0].days,3);assert.equal(result.coverage[`${tournament.competitionId}|16`].status,'incomplete');
});
test('later results, court/time changes replace native matches and older days survive a rolling window',async()=>{
 const f=fixture();await run(f);f.publisher=new OopPublisher(f.store,'live',await f.store.get('itf/oop-v1/live/checkpoint.json'),{defer:true});
 await run(f,{today:'2026-12-17',get:async u=>u.includes('GetOrderOfPlayDays')?days:raw(Number(new URL(u).searchParams.get('orderOfPlayDayId')),'14:00',true)});
 const rows=f.data.get(oopBucketKey('live',oopBucket('800602934'))).players['800602934'];
 assert.equal(rows.filter(r=>r.sourceMatchId==='116').length,1);assert.equal(rows.find(r=>r.sourceMatchId==='116').score,'6-2');assert.equal(rows.find(r=>r.sourceMatchId==='116').time,'14:00');assert.ok(rows.some(r=>r.date==='2026-12-14'));
});
test('monitoring escapes names and can inspect native Palumbo rows without a D1 scan',async()=>{
 const f=fixture();await run(f);const archive={get:async k=>f.data.has(k)?{json:()=>f.store.get(k)}:null};
 const html=await renderOopAdmin(archive,new URL('https://test/admin/itf-oop?playerId=800602934'));
 assert.match(html,/Evan Palumbo/);assert.match(html,/1183810181|Caiden Lin/);assert.match(html,/2026-12-16/);
 f.data.get(liveStatusKey).coverage.x={competitionId:'evil',name:'<script>alert(1)</script>',status:'blocked'};
 assert.doesNotMatch(await renderOopAdmin(archive,new URL('https://test/admin/itf-oop')),/<script>alert/);
});
test('an ambiguous missing match is retained and marked incomplete rather than erased',async()=>{
 const f=fixture();await run(f);f.publisher=new OopPublisher(f.store,'live',await f.store.get('itf/oop-v1/live/checkpoint.json'),{defer:true});
 const result=await run(f,{get:async u=>u.endsWith('=16')?[]:source(u)});
 assert.equal(result.status,'red');assert.ok(result.failures.some(f=>f.reason==='itf_oop_match_missing_from_reread_day'));
 assert.ok(f.data.get(oopBucketKey('live',oopBucket('800602934'))).players['800602934'].some(r=>r.sourceMatchId==='116'));
});
test('deadline prevents a deferred retry and preserves unresolved priority in diagnostics',async()=>{
 const f=fixture();let calls=0;const result=await run(f,{deadline:Date.now()+1000,get:async()=>{calls++;throw block();},retryDelays:[60000],sleep:()=>{throw Error('Must not wait past deadline');}});
 assert.equal(calls,1);assert.equal(result.status,'red');assert.equal(result.pending.length,1);
});
test('an empty inventory cannot certify a previously nonempty tournament as unpublished',async()=>{
 const f=fixture();await run(f);f.publisher=new OopPublisher(f.store,'live',await f.store.get('itf/oop-v1/live/checkpoint.json'),{defer:true});
 const result=await run(f,{get:async()=>[]});assert.equal(result.status,'red');assert.equal(result.unpublished.length,0);assert.equal(result.failures[0].reason,'itf_oop_inventory_disappeared');
});
