import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {referenceComparableRows} from '../lib/opponent-entry-reference-comparison.mjs';
import {profileSourceText,profileReference} from '../lib/opponent-profile-r2-format.mjs';
import {buildIncrementalSyncPlan} from '../lib/d1-incremental-sync.mjs';
const desired={circuit:'tennis-europe',sourcePlayerId:'native',normalizedName:'known player',displayName:'Known Player',tournaments:[{competitionId:'T',startDate:'2026-01-01'}]};
function remote(person=desired){const row={circuit:person.circuit,source_player_id:person.sourcePlayerId,normalized_name:person.normalizedName,display_name:person.displayName,payload:JSON.stringify(person),updated_at:'2026-12-01'};const text=profileSourceText(row);return {...row,payload:profileReference(row,createHash('sha256').update(text).digest('hex'),Buffer.byteLength(text))};}
const projected=r=>({circuit:r.circuit,sourcePlayerId:r.source_player_id,normalizedName:r.normalized_name,displayName:r.display_name,payload:r.payload});
test('12000 identical immutable references compare with zero R2 reads and zero profile writes',()=>{
 const source=Array.from({length:12000},(_,i)=>({...desired,sourcePlayerId:'native-'+i}));
 const result=referenceComparableRows(source.map(remote),source);
 assert.equal(result.metrics.identical,12000);assert.equal(result.metrics.r2Reads,0);
 const plan=buildIncrementalSyncPlan({current:result.rows.map(projected),incoming:source.map(p=>({circuit:p.circuit,sourcePlayerId:p.sourcePlayerId,normalizedName:p.normalizedName,displayName:p.displayName,payload:JSON.stringify(p)})),keyOf:r=>r.circuit+'|'+r.sourcePlayerId});
 assert.equal(plan.writes,0);
});
test('real source changes remain updates while aliases retain their exact prior reference',()=>{
 const stored=remote(),changed={...desired,tournaments:[...desired.tournaments,{competitionId:'NEW'}]},alias={...desired,sourcePlayerId:'name:known player'},storedAlias=remote(alias);
 const result=referenceComparableRows([stored,storedAlias],[changed]);
 assert.equal(result.metrics.identical,0);assert.equal(result.rows[0].payload,stored.payload);assert.equal(result.rows[1].payload,storedAlias.payload);
 assert.equal(result.rows[0]._opponentR2Reference,stored.payload);
});
test('malformed references, conflicting identity and missing source metadata stop before writes',()=>{
 const row=remote();assert.throws(()=>referenceComparableRows([{...row,circuit:'fitp'}],[desired]),/identity/);
 assert.throws(()=>referenceComparableRows([{...row,updated_at:undefined}],[desired]),/archive_row/);
 assert.throws(()=>referenceComparableRows([{...row,payload:row.payload.replace('"sha256":"','"sha256":"invalid')}],[desired]),/reference_invalid/);
 assert.equal(referenceComparableRows([{...row,payload:JSON.stringify(desired)}],[desired]).rows[0].payload,JSON.stringify(desired));
});

test('real generator replays raw references without private R2 credentials or profile SQL writes',async()=>{
 const fs=await import('node:fs/promises'),os=await import('node:os'),path=await import('node:path'),{spawnSync}=await import('node:child_process');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'opponent-ref-replay-'));
 try{
  const rows=['fitp','itf','tennis-europe'].map(circuit=>({...desired,circuit}));
  await fs.mkdir(path.join(dir,'tmp'));
  const hash=createHash('sha256').update(JSON.stringify({version:'fitp-ended-history-v2',rows})).digest('hex');
  await fs.writeFile(path.join(dir,'tmp/opponent-entry-desired.json'),JSON.stringify({complete:true,rows,hash}));
  await fs.writeFile(path.join(dir,'tmp/opponent-entry-remote.json'),JSON.stringify({rows:rows.map(remote),profileStorageMode:'r2-reference-v1'}));
  const env={...process.env,OPPONENT_PROFILE_R2_WRITE:'1',R2_ACCOUNT_ID:'',R2_ACCESS_KEY_ID:'',R2_SECRET_ACCESS_KEY:'',AWS_ACCESS_KEY_ID:'',AWS_SECRET_ACCESS_KEY:''};
  const run=spawnSync(process.execPath,[new URL('../scripts/generate-opponent-entry-seed.mjs',import.meta.url).pathname,'--from-prepared'],{cwd:dir,env,encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/"identical":3/);
  const sql=(await Promise.all((await fs.readdir(path.join(dir,'seed-opponent-entries'))).filter(f=>f.endsWith('.sql')).map(f=>fs.readFile(path.join(dir,'seed-opponent-entries',f),'utf8')))).join('\n');
  assert.doesNotMatch(sql,/INSERT INTO opponent_entry_profiles|DELETE FROM opponent_entry_profiles/);
 }finally{await fs.rm(dir,{recursive:true,force:true})}
});

test('5000 unchanged withdrawn histories compare without R2 reads or profile rewrites; real withdrawal changes still differ',()=>{
 const source=Array.from({length:5000},(_,i)=>({...desired,circuit:'fitp',sourcePlayerId:'withdrawn-'+i,withdrawnTournaments:[{competitionId:'WITHDRAWN',cancelled:true}]}));
 const stored=source.map(remote),result=referenceComparableRows(stored,source);
 assert.equal(result.metrics.identical,5000);assert.equal(result.metrics.r2Reads,0);
 const incoming=source.map(p=>({circuit:p.circuit,sourcePlayerId:p.sourcePlayerId,normalizedName:p.normalizedName,displayName:p.displayName,payload:JSON.stringify(p)}));
 const plan=buildIncrementalSyncPlan({current:result.rows.map(projected),incoming,keyOf:r=>r.circuit+'|'+r.sourcePlayerId});assert.equal(plan.writes,0);
 const changed={...source[0],withdrawnTournaments:[...source[0].withdrawnTournaments,{competitionId:'NEW-WITHDRAWAL'}]};
 assert.equal(referenceComparableRows([stored[0]],[changed]).metrics.identical,0);
 const removed={...source[0],withdrawnTournaments:[]};assert.equal(referenceComparableRows([stored[0]],[removed]).metrics.identical,0);
});
