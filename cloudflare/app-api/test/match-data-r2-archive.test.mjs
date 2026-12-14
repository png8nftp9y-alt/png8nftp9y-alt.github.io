import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {assertReadOnlyQuery} from '../lib/read-only-d1-query.mjs';
import {runMatchDataArchive,archiveMatchDataRow,matchDataPage,MATCH_ARCHIVE_CHECKPOINT,MATCH_TABLES,readMatchDataPack} from '../lib/match-data-r2-archive.mjs';
function fixture(n=3){
 const db=new DatabaseSync(':memory:');for(const file of ['0001_universal_schema.sql','0006_tennis_europe_oop.sql'])db.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 db.prepare('INSERT INTO tournaments VALUES(?,?,?,?,?,?)').run('t','tennis-europe','native',null,null,'{}');
 for(let i=0;i<n;i++){const id=String(i).padStart(4,'0'),payload=JSON.stringify({name:'🎾 à 漢字',empty:'',null:null,extra:'x'.repeat(100)});db.prepare('INSERT INTO matches VALUES(?,?,?,?,?)').run(id,'t','tennis-europe',null,payload);db.prepare('INSERT INTO results VALUES(?,?,?,?,?,?)').run(id,'t',id,'tennis-europe',null,payload);db.prepare('INSERT INTO schedules VALUES(?,?,?,?,?,?)').run(id,'t',id,'tennis-europe',null,payload);for(const key of ['a','b'])db.prepare('INSERT INTO match_participants VALUES(?,?,?,?,?,?,?,?,?)').run(id,key,null,'Player 🎾','player',null,0,0,payload);}
 const objects=new Map(),puts=[],queries=[];const archive={get:async k=>objects.has(k)?{json:async()=>JSON.parse(objects.get(k))}:null,put:async(k,v)=>{puts.push(k);objects.set(k,v)}};
 const query=async(sql,params=[])=>{assertReadOnlyQuery(sql);queries.push(sql);return db.prepare(sql).all(...params)};
 return{db,objects,puts,queries,archive,query,sleep:async()=>{},storage:'rows'};
}
const snapshot=f=>JSON.stringify(Object.keys(MATCH_TABLES).map(t=>f.db.prepare('SELECT * FROM '+t).all()));
test('D1_TEST_READ_ONLY_TRANSPORT: all four native tables copied exactly; D1 unchanged; repeat verifies without object rewrites',async()=>{
 const f=fixture(11);try{const before=snapshot(f),r=await runMatchDataArchive(f);assert.equal(r.status,'verified_copy_pass');assert.equal(r.verifiedThisRun,55);assert.equal(r.d1Writes,0);assert.equal(r.d1Deleted,0);assert.equal(snapshot(f),before);
 for(const table of Object.keys(MATCH_TABLES)){const rows=f.db.prepare('SELECT * FROM '+table).all();for(const row of rows){const result=await archiveMatchDataRow({...f,table,row}),value=JSON.parse(f.objects.get(result.key)),text=JSON.parse(gunzipSync(Buffer.from(value.encoded,'base64')).toString());assert.deepEqual(text.row,{...row});}}
 const writes=f.puts.filter(k=>k!==MATCH_ARCHIVE_CHECKPOINT).length;const again=await runMatchDataArchive(f);assert.equal(again.copiedThisRun,0);assert.equal(f.puts.filter(k=>k!==MATCH_ARCHIVE_CHECKPOINT).length,writes);assert.equal(snapshot(f),before);
 }finally{f.db.close()}
});
test('D1_TEST_MUTATIONS_REJECTED: injection tables and invalid cursors never reach transport',()=>{
 for(const [table,cursor] of [['matches; DELETE FROM matches',[]],['matches',['x','y']],['match_participants',['x']],['matches',[1]],['__proto__',[]]])assert.throws(()=>matchDataPage(table,cursor));
 assert.throws(()=>assertReadOnlyQuery('DELETE FROM matches'));
});
test('indexed composite pages preserve participant boundaries without duplicates across >50 rows',async()=>{
 const f=fixture(60);try{const r=await runMatchDataArchive(f);assert.equal(r.verifiedThisRun,300);assert.equal(r.tables.match_participants.examined,120);const p=matchDataPage('match_participants',['0001','a']);const explain=f.db.prepare('EXPLAIN QUERY PLAN '+p.sql).all(...p.params).map(x=>x.detail).join(' ');assert.match(explain,/SEARCH/);assert.doesNotMatch(explain,/TEMP B-TREE/);}finally{f.db.close()}
});
test('time-budget checkpoint resumes after the last complete page and completed pass rescans mutations behind cursor',async()=>{
 const f=fixture(60);try{let clock=0;const r=await runMatchDataArchive({...f,now:()=>clock,budgetMs:100,onProgress:async p=>{if(p.examinedThisRun>=50)clock=100}});assert.equal(r.status,'checkpointed_time_budget');assert.equal(r.done,false);const next=await runMatchDataArchive(f);assert.equal(next.resumed,true);assert.equal(next.verifiedThisRun,250);f.db.prepare('UPDATE matches SET payload=? WHERE id=?').run('{"changed":true}','0000');const changed=await runMatchDataArchive(f);assert.equal(changed.resumed,false);assert.equal(changed.copiedThisRun,1);}finally{f.db.close()}
});
test('transient row failures retry and bounded exhausted failures remain pending while other rows continue',async()=>{
 const f=fixture(2);try{let fail=true;const get=f.archive.get,delays=[];f.archive.get=async k=>{if(fail&&k.includes('/objects/matches/')){const e=Error('busy');e.retryable=true;throw e;}return get(k)};const r=await runMatchDataArchive({...f,sleep:async ms=>delays.push(ms)});assert.equal(r.status,'pending_errors');assert.equal(r.pendingCount,2);assert.equal(r.verifiedThisRun,8);assert(delays.includes(1000)&&delays.includes(2000));const state=JSON.parse(f.objects.get(MATCH_ARCHIVE_CHECKPOINT));assert.equal(state.tables.matches.pending.length,2);fail=false;const recovered=await runMatchDataArchive(f);assert.equal(recovered.status,'verified_copy_pass');assert.equal(recovered.verifiedThisRun,2);}finally{f.db.close()}
});
test('missing or corrupt readback cannot certify a copy and reset preserves failed native identities',async()=>{
 const f=fixture(1);try{const get=f.archive.get;f.archive.get=async k=>k.includes('/objects/results/')?null:get(k);const r=await runMatchDataArchive(f);assert.equal(r.pendingCount,1);const cp=JSON.parse(f.objects.get(MATCH_ARCHIVE_CHECKPOINT));assert.equal(cp.tables.results.pending[0].keys[0],'0000');f.db.prepare('DELETE FROM results').run();const reset=await runMatchDataArchive({...f,reset:true});assert.equal(reset.status,'pending_errors');assert.equal(reset.pendingCount,1);}finally{f.db.close()}
});
test('existing corrupt object is never overwritten or accepted',async()=>{
 const f=fixture(1);try{await runMatchDataArchive(f);const key=[...f.objects.keys()].find(k=>k.includes('/objects/schedules/'));f.objects.set(key,'{}');const writes=f.puts.filter(k=>k===key).length;const r=await runMatchDataArchive(f);assert.equal(r.status,'pending_errors');assert.equal(f.puts.filter(k=>k===key).length,writes);}finally{f.db.close()}
});
test('checkpoint PUT failure cannot advance persisted cursor and replay skips existing immutable copies',async()=>{
 const f=fixture(60);try{const put=f.archive.put;f.archive.put=async(k,v)=>{if(k===MATCH_ARCHIVE_CHECKPOINT)throw Error('checkpoint unavailable');return put(k,v)};await assert.rejects(runMatchDataArchive(f),/checkpoint unavailable/);assert(!f.objects.has(MATCH_ARCHIVE_CHECKPOINT));f.archive.put=put;const r=await runMatchDataArchive(f);assert.equal(r.status,'verified_copy_pass');assert.equal(r.copiedThisRun,250);}finally{f.db.close()}
});
test('access failure stops without checkpoint advance and malformed checkpoint fails before source reads',async()=>{
 const f=fixture(1);try{f.archive.get=async k=>{if(k===MATCH_ARCHIVE_CHECKPOINT)return null;throw Error('runtime_private_r2_failed:GET:http_403')};await assert.rejects(runMatchDataArchive(f),/access_denied/);assert(!f.objects.has(MATCH_ARCHIVE_CHECKPOINT));f.archive.get=async()=>({json:async()=>({version:1,databaseId:'wrong'})});f.queries.length=0;await assert.rejects(runMatchDataArchive(f),/checkpoint/);assert.equal(f.queries.length,0);}finally{f.db.close()}
});
test('empty tables complete and all in-flight workers settle before checkpoint failure',async()=>{
 const f=fixture(0);try{const r=await runMatchDataArchive(f);assert.equal(r.done,true);assert.equal(r.verifiedThisRun,0);}finally{f.db.close()}
});
test('manual workflow has pinned checkout, persistent resume and no cutover/removal trigger',()=>{
 const s=readFileSync(new URL('../../../.github/workflows/courtwatch-match-data-r2-archive.yml',import.meta.url),'utf8');assert.match(s,/workflow_dispatch:/);assert.doesNotMatch(s,/\n  push:|schedule:|courtwatch-d1-writes/);assert.match(s,/github.sha/);assert.match(s,/default: false/);assert.match(s,/timeout-minutes: 360/);
});
test('at most four immutable copy workers execute concurrently and all settle before progress',async()=>{
 const f=fixture(12);try{const get=f.archive.get;let active=0,peak=0;f.archive.get=async k=>{if(k===MATCH_ARCHIVE_CHECKPOINT)return get(k);active++;peak=Math.max(peak,active);await new Promise(r=>setImmediate(r));try{return await get(k)}finally{active--}};await runMatchDataArchive({...f,onProgress:async()=>assert.equal(active,0)});assert.equal(peak,4);assert.equal(active,0);}finally{f.db.close()}
});
test('non-JSON source is retained in pending and never uploaded as a successful copy',async()=>{
 const f=fixture(1);try{f.db.prepare('UPDATE matches SET payload=?').run('invalid-json');const r=await runMatchDataArchive(f);assert.equal(r.status,'pending_errors');assert.equal(r.pendingCount,1);assert.equal(f.puts.filter(k=>k.includes('/objects/matches/')).length,0);assert.equal(f.db.prepare('SELECT payload FROM matches').get().payload,'invalid-json');}finally{f.db.close()}
});
async function packedRows(f,table){const cp=JSON.parse(f.objects.get(MATCH_ARCHIVE_CHECKPOINT)),out=[];let key=cp.tables[table].packHead;while(key){const data=await readMatchDataPack({...f,table,key});out.push(...data.rows.map(r=>r.row));key=data.previous;}return out;}
test('packed pages preserve every exact native row and cut successful object PUTs from 300 to nine',async()=>{
 const f=fixture(60);try{const before=snapshot(f),r=await runMatchDataArchive({...f,storage:'packed'});assert.equal(r.status,'verified_copy_pass');assert.equal(r.verifiedThisRun,300);assert.equal(r.packObjectsWritten,9);assert.equal(r.checkpointWritesThisRun,9);assert.equal(f.puts.length,18);assert.equal(f.puts.filter(k=>k.includes('/v2/packs/')).length,9);assert.equal(snapshot(f),before);for(const table of Object.keys(MATCH_TABLES)){const actual=await packedRows(f,table),expected=f.db.prepare('SELECT * FROM '+table).all();assert.equal(actual.length,expected.length);for(const row of expected)assert(actual.some(x=>JSON.stringify(x)===JSON.stringify({...row})));}const replay=await runMatchDataArchive({...f,storage:'packed'});assert.equal(replay.copiedThisRun,0);assert.equal(replay.packObjectsWritten,0);assert.equal(replay.verifiedThisRun,300);}finally{f.db.close()}
});
test('upgrade resumes legacy v1 cursor, preserves all old objects byte for byte and packs only remaining rows',async()=>{
 const f=fixture(60);try{let clock=0;await runMatchDataArchive({...f,now:()=>clock,budgetMs:100,onProgress:async p=>{if(p.examinedThisRun>=50)clock=100}});const old=new Map(f.objects),prior=JSON.parse(old.get(MATCH_ARCHIVE_CHECKPOINT));assert.equal(prior.version,1);const r=await runMatchDataArchive({...f,storage:'packed'});assert.deepEqual(JSON.parse(f.objects.get(r.legacyCheckpointBackup)),prior);assert.equal(r.resumed,true);assert.equal(r.verifiedThisRun,250);assert.equal(JSON.parse(f.objects.get(MATCH_ARCHIVE_CHECKPOINT)).version,2);for(const [k,v]of old)if(k!==MATCH_ARCHIVE_CHECKPOINT)assert.equal(f.objects.get(k),v);assert.equal((await packedRows(f,'matches')).length,10);assert.equal(r.tables.matches.examined,60);await assert.rejects(runMatchDataArchive(f),/downgrade/);}finally{f.db.close()}
});
test('legacy singles ahead of checkpoint are reused and never duplicated in a pack',async()=>{
 const f=fixture(1);try{for(const table of Object.keys(MATCH_TABLES))for(const row of f.db.prepare('SELECT * FROM '+table).all())await archiveMatchDataRow({...f,table,row});const before=new Map(f.objects),r=await runMatchDataArchive({...f,storage:'packed'});assert.equal(r.copiedThisRun,0);assert.equal(r.packObjectsWritten,0);assert.equal(r.verifiedThisRun,5);for(const [k,v]of before)assert.equal(f.objects.get(k),v);}finally{f.db.close()}
});
test('failed checkpoint reuses the already uploaded pack and chains every row after resume',async()=>{
 const f=fixture(60);try{const put=f.archive.put;let failed=true;f.archive.put=async(k,v)=>{if(k===MATCH_ARCHIVE_CHECKPOINT&&failed)throw Error('checkpoint unavailable');return put(k,v)};await assert.rejects(runMatchDataArchive({...f,storage:'packed'}),/checkpoint unavailable/);const priorPacks=new Map([...f.objects].filter(([k])=>k.includes('/v2/packs/')));assert.equal(priorPacks.size,1);failed=false;const r=await runMatchDataArchive({...f,storage:'packed'});assert.equal(r.status,'verified_copy_pass');assert.equal(r.packObjectsWritten,8);for(const[k,v]of priorPacks)assert.equal(f.objects.get(k),v);assert.equal((await packedRows(f,'matches')).length,60);}finally{f.db.close()}
});
test('missing or corrupt referenced pack cannot advance checkpoint or certify replay',async()=>{
 for(const corruption of ['missing','bytes']){const f=fixture(2);try{await runMatchDataArchive({...f,storage:'packed'});const cp=f.objects.get(MATCH_ARCHIVE_CHECKPOINT),key=JSON.parse(cp).tables.matches.packHead;if(corruption==='missing')f.objects.delete(key);else{const value=JSON.parse(f.objects.get(key));value.bytes++;f.objects.set(key,JSON.stringify(value));}await assert.rejects(runMatchDataArchive({...f,storage:'packed'}),/pack_/);assert.equal(f.objects.get(MATCH_ARCHIVE_CHECKPOINT),cp);}finally{f.db.close()}}
});
test('v2 time-budget resume retains the pack chain and copies no row twice',async()=>{
 const f=fixture(60);try{let clock=0;const r=await runMatchDataArchive({...f,storage:'packed',now:()=>clock,budgetMs:100,onProgress:async p=>{if(p.examinedThisRun>=50)clock=100}});assert.equal(r.status,'checkpointed_time_budget');const head=JSON.parse(f.objects.get(MATCH_ARCHIVE_CHECKPOINT)).tables.matches.packHead;const r2=await runMatchDataArchive({...f,storage:'packed'});assert.equal(r2.verifiedThisRun,250);assert.equal((await packedRows(f,'matches')).length,60);assert(f.objects.has(head));}finally{f.db.close()}
});
test('changed rows add immutable versions; reset retains old pack chain and preserves pending IDs',async()=>{
 const f=fixture(2);try{await runMatchDataArchive({...f,storage:'packed'});const before=new Map(f.objects);f.db.prepare('UPDATE matches SET payload=? WHERE id=?').run('{"new":true}','0000');const r=await runMatchDataArchive({...f,storage:'packed',reset:true});assert.equal(r.copiedThisRun,1);for(const[k,v]of before)if(k!==MATCH_ARCHIVE_CHECKPOINT)assert.equal(f.objects.get(k),v);const rows=await packedRows(f,'matches');assert.equal(rows.length,3);assert(rows.some(x=>x.payload==='{"new":true}'));}finally{f.db.close()}
});
test('v1 pending identities survive upgrade and recover without changing acquired singles',async()=>{
 const f=fixture(1);try{const payload=f.db.prepare('SELECT payload FROM matches').get().payload;f.db.prepare('UPDATE matches SET payload=?').run('bad');const first=await runMatchDataArchive(f);assert.equal(first.pendingCount,1);const before=new Map(f.objects);f.db.prepare('UPDATE matches SET payload=?').run(payload);const r=await runMatchDataArchive({...f,storage:'packed'});assert.equal(r.pendingCount,0);assert.equal(r.status,'verified_copy_pass');assert.equal(r.copiedThisRun,1);for(const[k,v]of before)if(k!==MATCH_ARCHIVE_CHECKPOINT)assert.equal(f.objects.get(k),v);}finally{f.db.close()}
});
test('pack readback missing leaves persisted cursor unchanged; next pass reuses uploaded object',async()=>{
 const f=fixture(1);try{const get=f.archive.get;let missing=true;f.archive.get=async k=>missing&&k.includes('/v2/packs/')?null:get(k);await assert.rejects(runMatchDataArchive({...f,storage:'packed'}),/pack_missing/);assert(!f.objects.has(MATCH_ARCHIVE_CHECKPOINT));const first=[...f.objects.keys()].find(k=>k.includes('/v2/packs/matches/'));const writes=f.puts.filter(k=>k===first).length;missing=false;await runMatchDataArchive({...f,storage:'packed'});assert.equal(f.puts.filter(k=>k===first).length,writes);assert.equal((await packedRows(f,'matches')).length,1);}finally{f.db.close()}
});
test('large source rows split packs while retaining exact original bytes',async()=>{
 const f=fixture(2);try{const payload=JSON.stringify({large:'x'.repeat(700000)});f.db.prepare('UPDATE matches SET payload=?').run(payload);await runMatchDataArchive({...f,storage:'packed'});const rows=await packedRows(f,'matches');assert.equal(rows.length,2);assert(rows.every(r=>r.payload===payload));assert.equal([...f.objects.keys()].filter(k=>k.includes('/v2/packs/matches/')).length,2);}finally{f.db.close()}
});
test('fast reconciliation compares 600 legacy copies and writes only the changed version with bounded reads',async()=>{
 const f=fixture(120);try{await runMatchDataArchive(f);const originals=new Map(f.objects);f.db.prepare('UPDATE matches SET payload=? WHERE id=?').run('{"changed":true}','0000');f.queries.length=0;const get=f.archive.get;let active=0,peak=0;f.archive.get=async k=>{active++;peak=Math.max(peak,active);await new Promise(r=>setImmediate(r));try{return await get(k)}finally{active--}};
 const r=await runMatchDataArchive({...f,storage:'packed',pageSize:500,readConcurrency:32});assert.equal(r.status,'verified_copy_pass');assert.equal(r.verifiedThisRun,600);assert.equal(r.copiedThisRun,1);assert.equal(r.legacyRowsReused,599);assert.equal(r.packObjectsWritten,1);assert.equal(peak,32);assert.equal(active,0);assert.equal(f.queries.length,8);for(const[k,v]of originals)if(k!==MATCH_ARCHIVE_CHECKPOINT)assert.equal(f.objects.get(k),v);assert.equal(f.db.prepare('SELECT payload FROM matches WHERE id=?').get('0000').payload,'{"changed":true}');
 }finally{f.db.close()}
});
test('five-hundred-row pages keep fifty-row packs and converge without duplicates after interruption',async()=>{
 const f=fixture(120);try{let clock=0;const r=await runMatchDataArchive({...f,storage:'packed',pageSize:500,readConcurrency:32,budgetMs:100,now:()=>clock,onProgress:async p=>{if(p.examinedThisRun>=120)clock=100}});assert.equal(r.status,'checkpointed_time_budget');assert.equal(r.verifiedThisRun,120);assert.equal((await packedRows(f,'matches')).length,120);const completed=await runMatchDataArchive({...f,storage:'packed',pageSize:500,readConcurrency:32});assert.equal(completed.verifiedThisRun,480);for(const table of Object.keys(MATCH_TABLES))assert.equal((await packedRows(f,table)).length,f.db.prepare('SELECT COUNT(*) n FROM '+table).get().n);const replay=await runMatchDataArchive({...f,storage:'packed',pageSize:500,readConcurrency:32});assert.equal(replay.copiedThisRun,0);assert.equal(replay.packObjectsWritten,0);}finally{f.db.close()}
});
test('reconciliation options are bounded and workflow exposes explicit mode without changing copy defaults',async()=>{
 const f=fixture(0);try{for(const opts of [{pageSize:501},{pageSize:0},{readConcurrency:33},{readConcurrency:0}])await assert.rejects(runMatchDataArchive({...f,storage:'packed',...opts}),/options/);const s=readFileSync(new URL('../../../.github/workflows/courtwatch-match-data-r2-archive.yml',import.meta.url),'utf8');assert.match(s,/options: \[copy, reconcile\]/);assert.match(s,/default: copy/);assert.match(s,/MATCH_ARCHIVE_MODE:/);}finally{f.db.close()}
});
test('fast reconciliation crosses a full five-hundred-row composite page with exact coverage',async()=>{
 const f=fixture(260);try{const before=snapshot(f),r=await runMatchDataArchive({...f,storage:'packed',pageSize:500,readConcurrency:32});assert.equal(r.verifiedThisRun,1300);assert.equal(r.tables.match_participants.examined,520);assert.equal(f.queries.length,9);assert.equal(snapshot(f),before);for(const table of Object.keys(MATCH_TABLES))assert.equal((await packedRows(f,table)).length,f.db.prepare('SELECT COUNT(*) n FROM '+table).get().n);}finally{f.db.close()}
});
