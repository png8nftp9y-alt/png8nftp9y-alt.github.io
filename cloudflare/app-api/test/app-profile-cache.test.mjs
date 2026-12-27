import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker from '../src/index.js';
import {database} from './search-sqlite-fixture.mjs';
import {archiveOpponentProfile} from '../lib/opponent-profile-r2-archive.mjs';
import {profileReference} from '../lib/opponent-profile-r2-format.mjs';
import {readOpponentProfilePayload} from '../lib/opponent-profile-r2-reader.mjs';
const source={circuit:'fitp',source_player_id:'0000123456',normalized_name:'test player',display_name:'Test Player',payload:JSON.stringify({tournaments:[{competitionId:'native',entryStatus:'iscritto',seed:4,acceptanceCode:'Q'}]}),updated_at:'2026-12-27T00:00:00Z'};
async function fixture(){
 const objects=new Map();let gets=0;
 const archive={get:async key=>{gets++;const value=objects.get(key);return value?{json:async()=>JSON.parse(value)}:null;},put:async(key,value)=>objects.set(key,value)};
 const save=async row=>{const copy=await archiveOpponentProfile({archive,row});return {...row,payload:profileReference(row,copy.key.split('/')[2],copy.bytes)};};
 const row=await save(source);gets=0;return {archive,row,save,objects,gets:()=>gets};
}
test('ten app reads reuse one verified exact payload; audits still perform physical reads',async()=>{
 const f=await fixture(),metrics={hits:0,gets:0,coalesced:0};
 for(let i=0;i<10;i++)assert.equal(await readOpponentProfilePayload(f.row,{archive:f.archive,warmMetrics:metrics}),source.payload);
 assert.deepEqual(metrics,{hits:9,gets:1,coalesced:0});assert.equal(f.gets(),1);
 await readOpponentProfilePayload(f.row,{archive:f.archive,requireR2:true});assert.equal(f.gets(),2);
 console.log('APP_PROFILE_CACHE_SAMPLE='+JSON.stringify({reads:10,classB:1,hits:9,physicalAuditClassB:1}));
});
test('changed reference immediately exposes cancellations, ranking and labels without waiting for TTL',async()=>{
 const f=await fixture(),metrics={hits:0,gets:0};
 await readOpponentProfilePayload(f.row,{archive:f.archive,warmMetrics:metrics});
 const changed={...source,payload:JSON.stringify({tournaments:[],withdrawnTournaments:[{competitionId:'native'}],ranking:123,seed:2,acceptanceCode:'LL'})};
 const next=await f.save(changed);
 assert.equal(await readOpponentProfilePayload(next,{archive:f.archive,warmMetrics:metrics}),changed.payload);
 assert.equal(await readOpponentProfilePayload(f.row,{archive:f.archive,warmMetrics:metrics}),source.payload);
 assert.equal(metrics.gets,2);
});
test('binding and metadata isolation hold on cache hits; mismatched identity still fails',async()=>{
 const f=await fixture(),metrics={hits:0,gets:0};await readOpponentProfilePayload(f.row,{archive:f.archive,warmMetrics:metrics});
 await assert.rejects(readOpponentProfilePayload(f.row,{archive:{get:async()=>null},warmMetrics:metrics}),/missing/);
 for(const field of ['source_player_id','display_name','updated_at'])await assert.rejects(readOpponentProfilePayload({...f.row,[field]:'wrong'},{archive:f.archive,warmMetrics:metrics}),/identity/);
});
test('concurrent app reads coalesce and failed reads are retried instead of cached',async()=>{
 const f=await fixture(),metrics={hits:0,gets:0,coalesced:0};
 const result=await Promise.all(Array.from({length:20},()=>readOpponentProfilePayload(f.row,{archive:f.archive,warmMetrics:metrics})));
 assert.deepEqual(result,Array(20).fill(source.payload));assert.equal(f.gets(),1);assert.equal(metrics.coalesced,19);
 let calls=0;const archive={get:async()=>{calls++;throw Error('denied')}};
 for(let i=0;i<2;i++)await assert.rejects(readOpponentProfilePayload(f.row,{archive,warmMetrics:metrics}),/denied/);
 assert.equal(calls,2);
});
test('cache expires, invalid envelopes never warm it, and large payloads stay uncached',async t=>{
 const f=await fixture(),metrics={hits:0,gets:0};await readOpponentProfilePayload(f.row,{archive:f.archive,warmMetrics:metrics});
 const now=Date.now();t.mock.method(Date,'now',()=>now+300001);
 f.objects.clear();await assert.rejects(readOpponentProfilePayload(f.row,{archive:f.archive,warmMetrics:metrics}),/missing/);
 let calls=0;const invalid={get:async()=>{calls++;return {json:async()=>({version:0})}}};
 for(let i=0;i<2;i++)await assert.rejects(readOpponentProfilePayload(f.row,{archive:invalid,warmMetrics:metrics}),/identity/);
 assert.equal(calls,2);
 const big=await fixture(),row=await big.save({...source,payload:JSON.stringify({value:'x'.repeat(300000)})}),before=big.gets();
 for(let i=0;i<2;i++)await readOpponentProfilePayload(row,{archive:big.archive,warmMetrics:metrics});
 assert.equal(big.gets()-before,2);
});

test('real authenticated snapshot keeps identical data and rejects unauthenticated callers after warming',async()=>{
 const f=await fixture(),d=database({identityMapping:true});let profileGets=0;
 const archive={get:async key=>{if(key.startsWith('opponent-profiles/'))profileGets++;return f.archive.get(key)}};
 try{
  await d.query(readFileSync(new URL('../migrations/0022_opponent_entry_profiles.sql',import.meta.url),'utf8'));
  const owner='user-federico-181099',p={id:'cache-player',name:source.display_name,userAdded:true,sourceKey:'fitp|'+source.source_player_id,sourceCircuit:'fitp',sourcePlayerId:source.source_player_id,membershipCard:source.source_player_id};
  d.execute('INSERT INTO user_app_player_additions VALUES(?,?,?,?,?)',[owner,p.id,p.sourceKey,JSON.stringify(p),source.updated_at]);
  d.execute('INSERT INTO user_app_other_players VALUES(?,?,?)',[owner,p.id,source.updated_at]);
  d.execute('INSERT INTO opponent_entry_profiles VALUES(?,?,?,?,?,?)',[f.row.circuit,f.row.source_player_id,f.row.normalized_name,f.row.display_name,f.row.payload,f.row.updated_at]);
  const request=async(off=false)=>{
   const response=await worker.fetch(new Request('https://example.test/app/api/app-snapshot',{headers:{'Cf-Access-Authenticated-User-Email':'federico181099@gmail.com','X-CourtWatch-Group':'others'}}),{DB:d.db,ARCHIVE:archive,PROFILE_WARM_CACHE:off?'off':undefined},{waitUntil(){}});
   assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'no-store');return response.json();
  };
  const writes=d.writes(),baseline=await request(true);assert(baseline.tournaments.some(t=>t.competitionId==='native'));
  const before=profileGets,first=await request(),second=await request();
  for(const field of ['players','tournaments','matches']){assert.deepEqual(first[field],baseline[field]);assert.deepEqual(second[field],baseline[field]);}
  assert.equal(profileGets-before,1);assert.equal(d.writes(),writes);
  const opponent=async off=>{
   const url=new URL('https://example.test/app/api/opponent-profile');url.searchParams.set('profileId',source.source_player_id);url.searchParams.set('name',source.display_name);
   const response=await worker.fetch(new Request(url,{headers:{'Cf-Access-Authenticated-User-Email':'federico181099@gmail.com'}}),{DB:d.db,ARCHIVE:archive,PROFILE_WARM_CACHE:off?'off':undefined},{waitUntil(){}});
   assert.equal(response.status,200);return response.json();
  };
  const expected=await opponent(true),start=profileGets,actual=await opponent(false);
  assert.deepEqual(actual,expected);assert.equal(profileGets,start,'opponent route reuses the already verified snapshot profile');
  const unauthorized=await worker.fetch(new Request('https://example.test/app/api/app-snapshot'),{DB:d.db,ARCHIVE:archive},{waitUntil(){}});
  assert.equal(unauthorized.status,401);assert.equal(profileGets,start);
 }finally{d.close()}
});
