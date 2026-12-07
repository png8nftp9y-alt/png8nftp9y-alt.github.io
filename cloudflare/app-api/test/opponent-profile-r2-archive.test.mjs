import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {gunzipSync,gzipSync} from 'node:zlib';
import {createReadOnlyD1Client} from '../lib/read-only-d1-client.mjs';
import {archiveOpponentProfile,archiveOpponentBatch,runOpponentArchive,profileArchiveKey,validateProfileCheckpoint,OPPONENT_ARCHIVE_CHECKPOINT} from '../lib/opponent-profile-r2-archive.mjs';
function fixture(n=3){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../migrations/0022_opponent_entry_profiles.sql',import.meta.url),'utf8'));
 const objects=new Map(),puts=[],calls=[];
 const archive={get:async k=>objects.has(k)?{json:async()=>JSON.parse(objects.get(k))}:null,put:async(k,v)=>{puts.push(k);objects.set(k,v)}};
 const query=createReadOnlyD1Client(async(sql,params)=>{calls.push(sql);return db.prepare(sql).all(...params)}).query;
 const row=i=>({circuit:i%2?'fitp':'tennis-europe',source_player_id:String(i).padStart(3,'0')+"/'🎾",normalized_name:'RIZZI GIACOMO',display_name:'Giacomo Rizzi',payload:JSON.stringify({name:'Giacomo 🎾',tournaments:[{competitionId:'native-'+i,entryStatus:'Q',ranking:null}],note:'è'}),updated_at:'2026-12-06T15:00:00Z'});
 for(let i=0;i<n;i++){const r=row(i);db.prepare('INSERT INTO opponent_entry_profiles VALUES(?,?,?,?,?,?)').run(...Object.values(r));}
 const snapshot=()=>JSON.stringify(db.prepare('SELECT * FROM opponent_entry_profiles ORDER BY circuit,source_player_id').all());
 return{db,objects,puts,calls,archive,query,row,snapshot,sleep:async()=>{}};
}
test('copy preserves exact payload, native IDs, timestamps and all D1 rows; replay writes no objects',async()=>{
 const f=fixture();try{const before=f.snapshot(),row=f.row(1),result=await archiveOpponentProfile({...f,row});assert.equal(result.copied,true);
 const object=JSON.parse(f.objects.get(result.key)),saved=JSON.parse(gunzipSync(Buffer.from(object.encoded,'base64')));assert.deepEqual(saved,row);assert.equal(saved.payload,row.payload);assert.equal(f.snapshot(),before);
 const writes=f.puts.length;assert.equal((await archiveOpponentProfile({...f,row})).copied,false);assert.equal(f.puts.length,writes);
 }finally{f.db.close()}
});
test('changed profile has a distinct immutable version; prior object stays intact',async()=>{
 const f=fixture();try{const a=await archiveOpponentProfile({...f,row:f.row(1)}),old=f.objects.get(a.key),b=await archiveOpponentProfile({...f,row:{...f.row(1),payload:'{"tournaments":[]}'}});assert.notEqual(a.key,b.key);assert.equal(f.objects.get(a.key),old);}finally{f.db.close()}
});
test('corrupt objects, wrong identity, missing readback and invalid source fail closed',async()=>{
 for(const fault of ['hash','identity','missing','json','source']){const f=fixture();try{
  const row=f.row(1);if(fault==='source'){await assert.rejects(archiveOpponentProfile({...f,row:{...row,payload:'null'}}),/payload/);continue;}
  if(fault==='missing'){f.archive.put=async()=>{};await assert.rejects(archiveOpponentProfile({...f,row}),/readback_missing/);continue;}
  const result=await archiveOpponentProfile({...f,row}),o=JSON.parse(f.objects.get(result.key));
  if(fault==='hash')o.encoded=gzipSync('x'.repeat(o.bytes)).toString('base64');
  if(fault==='identity')o.sourcePlayerId='someone else';f.objects.set(result.key,fault==='json'?'broken':JSON.stringify(o));
  await assert.rejects(archiveOpponentProfile({...f,row}));
 }finally{f.db.close()}}
});
test('indexed pagination covers both circuits and exact page boundary with read-only SQL',async()=>{
 const f=fixture(20);try{const before=f.snapshot();let cursor=['',''],count=0,batch;
 do{batch=await archiveOpponentBatch({...f,cursor});count+=batch.examined;cursor=batch.cursor;}while(!batch.done);
 assert.equal(count,20);assert.equal(f.objects.size,20);assert.equal(f.snapshot(),before);assert(f.calls.every(s=>s.startsWith('SELECT')));
 const plan=f.db.prepare('EXPLAIN QUERY PLAN '+f.calls[0]).all('','',10).map(r=>r.detail).join(' ');assert.match(plan,/SEARCH.*INDEX/);
 await assert.rejects(f.query('DELETE FROM opponent_entry_profiles'),/read_only/);
 }finally{f.db.close()}
});
test('interrupted batch does not advance checkpoint and resumes without rewriting verified objects',async()=>{
 const f=fixture(23);try{const before=f.snapshot(),basePut=f.archive.put;let dataWrites=0;
 f.archive.put=async(k,v)=>{if(k!==OPPONENT_ARCHIVE_CHECKPOINT&&++dataWrites===14)throw Error('runtime_private_r2_failed:PUT:http_403');return basePut(k,v)};
 await assert.rejects(runOpponentArchive(f),/credentials_or_access_denied/);const checkpoint=JSON.parse(f.objects.get(OPPONENT_ARCHIVE_CHECKPOINT));assert.equal(checkpoint.examined,10);
 const copies=new Set(f.puts.filter(k=>k!==OPPONENT_ARCHIVE_CHECKPOINT));f.archive.put=basePut;
 const report=await runOpponentArchive(f);assert.equal(report.resumed,true);assert.equal(report.examined,23);assert.equal(report.copiedThisRun,23-copies.size);assert.equal(report.status,'verified_copy_pass');assert.equal(f.snapshot(),before);
 for(const key of copies)assert.equal(f.puts.filter(k=>k===key).length,1);
 }finally{f.db.close()}
});
test('failed checkpoint write replays whole verified page, completed pass rescans mutations',async()=>{
 const f=fixture(11);try{const basePut=f.archive.put;f.archive.put=async(k,v)=>{if(k===OPPONENT_ARCHIVE_CHECKPOINT)throw Error('checkpoint unavailable');return basePut(k,v)};
 await assert.rejects(runOpponentArchive(f),/checkpoint unavailable/);assert.equal(f.objects.has(OPPONENT_ARCHIVE_CHECKPOINT),false);
 f.archive.put=basePut;assert.equal((await runOpponentArchive(f)).copiedThisRun,1);
 f.db.prepare('UPDATE opponent_entry_profiles SET payload=? WHERE source_player_id=?').run('{"changed":true}',f.row(0).source_player_id);
 const report=await runOpponentArchive(f);assert.equal(report.resumed,false);assert.equal(report.examined,11);assert.equal(report.copiedThisRun,1);
 }finally{f.db.close()}
});
test('explicit reset rescans earlier keys in an incomplete pass',async()=>{
 const f=fixture(23);try{const put=f.archive.put;let pages=0;f.archive.put=async(k,v)=>{if(k===OPPONENT_ARCHIVE_CHECKPOINT&&++pages===2)throw Error('stop');return put(k,v)};
 await assert.rejects(runOpponentArchive(f),/stop/);f.archive.put=put;
 const report=await runOpponentArchive({...f,reset:true});assert.equal(report.resumed,false);assert.equal(report.examinedThisRun,23);
 }finally{f.db.close()}
});
test('empty table completes without profile copies; malformed checkpoint is rejected',async()=>{
 const f=fixture(0);try{const report=await runOpponentArchive(f);assert.equal(report.examined,0);assert.equal(report.percentOfInitialTotal,100);assert.equal(f.puts.length,1);
 const valid=JSON.parse(f.objects.get(OPPONENT_ARCHIVE_CHECKPOINT));for(const bad of [{version:3},{databaseId:'other'},{cursor:['fitp']},{examined:-1},{done:'true'}])assert.throws(()=>validateProfileCheckpoint({...valid,...bad}));
 assert.throws(()=>profileArchiveKey('itf','123','wrong'));assert.throws(()=>profileArchiveKey('', '123','a'.repeat(64)));
 }finally{f.db.close()}
});
test('manual workflow and runner do not cut over or mutate D1',()=>{
 const flow=readFileSync(new URL('../../../.github/workflows/courtwatch-opponent-profiles-r2-archive.yml',import.meta.url),'utf8');assert.match(flow,/workflow_dispatch:/);assert.doesNotMatch(flow,/schedule:|\n  push:|courtwatch-d1-writes/);
 const script=readFileSync(new URL('../scripts/archive-opponent-profiles-r2.mjs',import.meta.url),'utf8');assert.match(script,/createReadOnlyD1Client/);assert.doesNotMatch(script,/DELETE FROM|UPDATE opponent|INSERT INTO/);
});

test('at most four profile requests are active and copy verification still finishes all rows',async()=>{
 const f=fixture(20);try{const get=f.archive.get;let active=0,peak=0;
 f.archive.get=async k=>{active++;peak=Math.max(peak,active);await new Promise(r=>setImmediate(r));try{return await get(k);}finally{active--;}};
 const result=await runOpponentArchive(f);assert.equal(result.status,'verified_copy_pass');assert.equal(result.verifiedThisRun,20);assert.equal(peak,4);assert.equal(active,0);
 }finally{f.db.close()}
});
test('temporary profile error retries exact immutable object, then verifies without rewriting success',async()=>{
 const f=fixture(3);try{const put=f.archive.put;let failed=false;
 f.archive.put=async(k,v)=>{if(k!==OPPONENT_ARCHIVE_CHECKPOINT&&!failed){failed=true;throw Error('temporary');}return put(k,v)};
 const report=await runOpponentArchive(f);assert.equal(report.done,true);assert.equal(report.pendingCount,0);assert.equal(report.retriedProfilesThisRun,1);
 assert.equal(f.puts.filter(k=>k!==OPPONENT_ARCHIVE_CHECKPOINT).length,3);
 }finally{f.db.close()}
});
test('persistent row failure does not block later pages, persists in checkpoint and heals on next run',async()=>{
 const f=fixture(23);try{const before=f.snapshot(),put=f.archive.put,bad=f.row(1).source_player_id;let attempts=0;
 f.archive.put=async(k,v)=>{if(k!==OPPONENT_ARCHIVE_CHECKPOINT&&JSON.parse(v).sourcePlayerId===bad){attempts++;throw Error('temporary');}return put(k,v)};
 const report=await runOpponentArchive(f);assert.equal(report.examined,23);assert.equal(report.verified,22);assert.equal(report.pendingCount,1);assert.equal(report.status,'pending_errors');assert.equal(report.done,false);assert.equal(attempts,6);assert.equal(f.objects.size,23);assert.equal(f.snapshot(),before);
 const cp=validateProfileCheckpoint(JSON.parse(f.objects.get(OPPONENT_ARCHIVE_CHECKPOINT)));assert.equal(cp.scanDone,true);assert.equal(cp.done,false);assert.equal(cp.pending[0].source_player_id,bad);
 f.archive.put=put;const healed=await runOpponentArchive(f);assert.equal(healed.resumed,true);assert.equal(healed.examinedThisRun,0);assert.equal(healed.copiedThisRun,1);assert.equal(healed.status,'verified_copy_pass');assert.equal(healed.pendingCount,0);assert.equal(healed.examined,23);
 }finally{f.db.close()}
});
test('corrupt R2 remains pending without overwrite or false green, other profiles continue',async()=>{
 const f=fixture(12);try{const a=await archiveOpponentProfile({...f,row:f.row(1)});f.objects.set(a.key,'{}');const writes=f.puts.filter(k=>k===a.key).length;
 const report=await runOpponentArchive(f);assert.equal(report.status,'pending_errors');assert.equal(report.examined,12);assert.equal(report.verified,11);assert.equal(f.objects.get(a.key),'{}');assert.equal(f.puts.filter(k=>k===a.key).length,writes);
 }finally{f.db.close()}
});
test('checkpoint failure retains old cursor and replay recovers failure IDs without dropping them',async()=>{
 const f=fixture(23);try{const put=f.archive.put,bad=f.row(1).source_player_id;let checkpoints=0;
 f.archive.put=async(k,v)=>{if(k===OPPONENT_ARCHIVE_CHECKPOINT){if(++checkpoints===2)throw Error('checkpoint unavailable');}else if(JSON.parse(v).sourcePlayerId===bad)throw Error('temporary');return put(k,v)};
 await assert.rejects(runOpponentArchive(f),/checkpoint unavailable/);const cp=JSON.parse(f.objects.get(OPPONENT_ARCHIVE_CHECKPOINT));assert.equal(cp.examined,10);assert.equal(cp.pending.length,1);
 f.archive.put=put;const report=await runOpponentArchive(f);assert.equal(report.status,'verified_copy_pass');assert.equal(report.examined,23);assert.equal(report.pendingCount,0);
 }finally{f.db.close()}
});
test('legacy checkpoint at 44040 resumes and upgrades without resetting cursor or objects',async()=>{
 const f=fixture(23);try{
 const first=await archiveOpponentBatch(f);f.objects.set(OPPONENT_ARCHIVE_CHECKPOINT,JSON.stringify({version:1,databaseId:'cc3b23ac-7f90-4a4d-9ec3-44f0f22e6fda',table:'opponent_entry_profiles',cursor:first.cursor,examined:44040,totalAtStart:124132,done:false}));
 const priorKeys=new Set(f.puts),report=await runOpponentArchive(f);assert.equal(report.resumed,true);assert.equal(report.examined,44053);assert.equal(report.examinedThisRun,13);assert.equal(JSON.parse(f.objects.get(OPPONENT_ARCHIVE_CHECKPOINT)).version,2);
 for(const k of priorKeys)assert.equal(f.puts.filter(p=>p===k).length,1);
 }finally{f.db.close()}
});
test('pending source absent from D1 remains unresolved and reset never silently drops it',async()=>{
 const f=fixture(1);try{const put=f.archive.put;f.archive.put=async(k,v)=>{if(k!==OPPONENT_ARCHIVE_CHECKPOINT)throw Error('temporary');return put(k,v)};
 const partial=await runOpponentArchive(f);assert.equal(partial.pendingCount,1);f.archive.put=put;f.db.exec('DELETE FROM opponent_entry_profiles');
 const report=await runOpponentArchive({...f,reset:true});assert.equal(report.done,false);assert.equal(report.pendingCount,1);assert.equal(report.pending[0].error,'opponent_archive_source_missing');
 }finally{f.db.close()}
});
test('fatal authorization settles workers and never advances a checkpoint',async()=>{
 const f=fixture(20);try{const get=f.archive.get;let active=0;
 f.archive.get=async k=>{if(k===OPPONENT_ARCHIVE_CHECKPOINT)return get(k);active++;await new Promise(r=>setImmediate(r));try{throw Error('runtime_private_r2_failed:GET:http_401');}finally{active--;}};
 await assert.rejects(runOpponentArchive(f),/credentials_or_access_denied/);assert.equal(active,0);assert.equal(f.objects.has(OPPONENT_ARCHIVE_CHECKPOINT),false);
 }finally{f.db.close()}
});
test('v2 corrupt queue, duplicate IDs and false done are rejected; runner marks pending as failed after processing',()=>{
 const valid={version:2,databaseId:'cc3b23ac-7f90-4a4d-9ec3-44f0f22e6fda',table:'opponent_entry_profiles',cursor:['fitp','1'],examined:10,totalAtStart:20,scanDone:true,done:false,pending:[{circuit:'fitp',source_player_id:'1',error:'temporary'}]};
 assert.doesNotThrow(()=>validateProfileCheckpoint(valid));for(const bad of [{done:true},{pending:null},{pending:[...valid.pending,...valid.pending]}])assert.throws(()=>validateProfileCheckpoint({...valid,...bad}));
 const script=readFileSync(new URL('../scripts/archive-opponent-profiles-r2.mjs',import.meta.url),'utf8');assert.match(script,/result.status!=='verified_copy_pass'.*process.exitCode=1/);
});
