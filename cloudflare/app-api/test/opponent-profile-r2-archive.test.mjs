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
 return{db,objects,puts,calls,archive,query,row,snapshot};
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
 f.archive.put=async(k,v)=>{if(k!==OPPONENT_ARCHIVE_CHECKPOINT&&++dataWrites===14)throw Error('interrupted');return basePut(k,v)};
 await assert.rejects(runOpponentArchive(f),/interrupted/);const checkpoint=JSON.parse(f.objects.get(OPPONENT_ARCHIVE_CHECKPOINT));assert.equal(checkpoint.examined,10);
 const copies=new Set(f.puts.filter(k=>k!==OPPONENT_ARCHIVE_CHECKPOINT));f.archive.put=basePut;
 const report=await runOpponentArchive(f);assert.equal(report.resumed,true);assert.equal(report.examined,23);assert.equal(report.copiedThisRun,10);assert.equal(report.status,'verified_copy_pass');assert.equal(f.snapshot(),before);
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
 const valid=JSON.parse(f.objects.get(OPPONENT_ARCHIVE_CHECKPOINT));for(const bad of [{version:2},{databaseId:'other'},{cursor:['fitp']},{examined:-1},{done:'true'}])assert.throws(()=>validateProfileCheckpoint({...valid,...bad}));
 assert.throws(()=>profileArchiveKey('itf','123','wrong'));assert.throws(()=>profileArchiveKey('', '123','a'.repeat(64)));
 }finally{f.db.close()}
});
test('manual workflow and runner do not cut over or mutate D1',()=>{
 const flow=readFileSync(new URL('../../../.github/workflows/courtwatch-opponent-profiles-r2-archive.yml',import.meta.url),'utf8');assert.match(flow,/workflow_dispatch:/);assert.doesNotMatch(flow,/schedule:|\n  push:|courtwatch-d1-writes/);
 const script=readFileSync(new URL('../scripts/archive-opponent-profiles-r2.mjs',import.meta.url),'utf8');assert.match(script,/createReadOnlyD1Client/);assert.doesNotMatch(script,/DELETE FROM|UPDATE opponent|INSERT INTO/);
});
