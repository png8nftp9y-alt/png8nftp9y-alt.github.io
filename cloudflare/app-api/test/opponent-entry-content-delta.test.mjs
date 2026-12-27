import test from 'node:test';import assert from 'node:assert/strict';
import {reuseUnchangedOpponentContent,hydrateChangedOpponentReferences} from '../lib/opponent-entry-content-delta.mjs';
import {profileSourceText,profileReference,profileArchiveKey} from '../lib/opponent-profile-r2-format.mjs';
import {buildIncrementalSyncPlan} from '../lib/d1-incremental-sync.mjs';
import {createHash} from 'node:crypto';import {gzipSync} from 'node:zlib';
const payload={circuit:'tennis-europe',sourcePlayerId:'ID',normalizedName:'name',displayName:'Name',tournaments:[{competitionId:'T',ranking:'12',date:'2026-07-01',generatedAt:'old',entryStatus:'MD'}],withdrawnTournaments:[{competitionId:'W',withdrawnAt:'2026-07-01'}]};
const row=p=>({circuit:p.circuit,sourcePlayerId:p.sourcePlayerId,normalizedName:p.normalizedName,displayName:p.displayName,payload:JSON.stringify(p)});
test('5000 acquisition-timestamp-only updates produce zero profile writes and retain complete prior payloads',()=>{
 const current=Array.from({length:5000},(_,i)=>row({...payload,sourcePlayerId:String(i)}));
 const incoming=current.map(r=>row({...JSON.parse(r.payload),tournaments:[{...payload.tournaments[0],generatedAt:'new',fetchedAt:'new'}]}));
 const result=reuseUnchangedOpponentContent(current,incoming);assert.equal(result.reused,5000);
 const plan=buildIncrementalSyncPlan({current,incoming:result.rows,keyOf:r=>r.circuit+'|'+r.sourcePlayerId});assert.equal(plan.writes,0);assert.equal(result.rows[0].payload,current[0].payload);
});
test('ranking, Q/LL/WC/seed, score, membership and withdrawal changes are never ignored',()=>{
 const old=row(payload);
 for(const field of [{ranking:'13'},{entryStatus:'LL'},{entryStatus:'WC'},{entryStatus:'Q'},{seed:2},{result:'6-4 6-4'},{date:'2026-07-02'},{membershipCard:'123'}]){
  const changed=row({...payload,tournaments:[{...payload.tournaments[0],...field}]});assert.equal(reuseUnchangedOpponentContent([old],[changed]).reused,0);
 }
 assert.equal(reuseUnchangedOpponentContent([old],[row({...payload,withdrawnTournaments:[]})]).reused,0);
 assert.equal(reuseUnchangedOpponentContent([old],[row({...payload,withdrawnTournaments:[{competitionId:'W',withdrawnAt:'2026-07-02'}]})]).reused,0);
});
test('only desired immutable references hydrate; identity and missing object failures still stop',async()=>{
 const full={circuit:payload.circuit,source_player_id:payload.sourcePlayerId,normalized_name:payload.normalizedName,display_name:payload.displayName,payload:JSON.stringify(payload),updated_at:'2026-12-01'};
 const text=profileSourceText(full),hash=createHash('sha256').update(text).digest('hex'),ref={...full,payload:profileReference(full,hash,Buffer.byteLength(text))};
 const object={version:1,table:'opponent_entry_profiles',circuit:full.circuit,sourcePlayerId:full.source_player_id,sha256:hash,bytes:Buffer.byteLength(text),encoding:'gzip-base64',encoded:gzipSync(Buffer.from(text)).toString('base64')};
 let calls=0;const archive={get:async k=>{calls++;assert.equal(k,profileArchiveKey(full.circuit,full.source_player_id,hash));return{json:async()=>object};}};
 const hydrated=await hydrateChangedOpponentReferences([ref],[row(payload)],{archive});assert.equal(hydrated[0].payload,full.payload);assert.equal(calls,1);
 await hydrateChangedOpponentReferences([ref],[],{archive});assert.equal(calls,1);
 await assert.rejects(hydrateChangedOpponentReferences([ref],[row(payload)],{archive:{get:async()=>null}}));
});

test('real generator avoids archive PUTs for technical-only changes and its second run makes zero R2 reads',async()=>{
 const fs=await import('node:fs/promises'),os=await import('node:os'),path=await import('node:path'),{spawnSync}=await import('node:child_process');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cw-r2-delta-'));
 try{
  const rows=['fitp','itf','tennis-europe'].map(circuit=>({circuit,sourcePlayerId:'ID',normalizedName:'name',displayName:'Name',tournaments:[{competitionId:'T',startDate:'2026-07-01',endDate:'2026-07-07',entryStatus:'MD',generatedAt:'new'}]}));
  const remote=[],objects={};
  for(const p of rows){const full={circuit:p.circuit,source_player_id:p.sourcePlayerId,normalized_name:p.normalizedName,display_name:p.displayName,payload:JSON.stringify({...p,tournaments:p.tournaments.map(t=>({...t,generatedAt:'old'}))}),updated_at:'2026-12-01'};const text=profileSourceText(full),hash=createHash('sha256').update(text).digest('hex');remote.push({...full,payload:profileReference(full,hash,Buffer.byteLength(text))});objects[profileArchiveKey(full.circuit,full.source_player_id,hash)]={version:1,table:'opponent_entry_profiles',circuit:full.circuit,sourcePlayerId:full.source_player_id,sha256:hash,bytes:Buffer.byteLength(text),encoding:'gzip-base64',encoded:gzipSync(Buffer.from(text)).toString('base64')};}
  const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([k])=>!['fetchedAt','observedAt','generatedAt','lastSeenAt'].includes(k)).map(([k,x])=>[k,stable(x)])):v;
  const hash=createHash('sha256').update(JSON.stringify({version:'fitp-ended-history-v2',rows:stable(rows)})).digest('hex');
  await fs.mkdir(path.join(dir,'tmp'));await fs.writeFile(path.join(dir,'tmp/opponent-entry-desired.json'),JSON.stringify({rows,complete:true,hash}));await fs.writeFile(path.join(dir,'tmp/opponent-entry-remote.json'),JSON.stringify({rows:remote,profileStorageMode:'r2-reference-v1'}));
  await fs.writeFile(path.join(dir,'objects.json'),JSON.stringify(objects));
  await fs.writeFile(path.join(dir,'preload.mjs'),`import fs from 'node:fs';const objects=JSON.parse(fs.readFileSync('objects.json'));globalThis.fetch=async(url,init)=>{if(init.method!=='GET')throw Error('unexpected_write');fs.appendFileSync('reads.txt','GET\\n');const key=new URL(url).pathname.split('/').slice(2).map(decodeURIComponent).join('/');return new Response(JSON.stringify(objects[key]),{status:objects[key]?200:404});};`);
  const env={...process.env,R2_ACCOUNT_ID:'a'.repeat(32),R2_BUCKET:'test-bucket',R2_ACCESS_KEY_ID:'access',R2_SECRET_ACCESS_KEY:'secret',COURTWATCH_R2_REPLAY_CACHE_DIR:path.join(dir,'cache'),OPPONENT_PROFILE_R2_WRITE:'1'};
  const run=()=>spawnSync(process.execPath,['--import',path.join(dir,'preload.mjs'),new URL('../scripts/generate-opponent-entry-seed.mjs',import.meta.url).pathname,'--from-prepared'],{cwd:dir,env,encoding:'utf8'});
  const cold=run();assert.equal(cold.status,0,cold.stderr);assert.match(cold.stdout,/"technicalOrOrderOnlyChanges":3/);assert.match(cold.stdout,/"classA":0,"classB":3/);
  const warm=run();assert.equal(warm.status,0,warm.stderr);assert.match(warm.stdout,/"classA":0,"classB":0/);
  const sql=(await Promise.all((await fs.readdir(path.join(dir,'seed-opponent-entries'))).filter(f=>f.endsWith('.sql')).map(f=>fs.readFile(path.join(dir,'seed-opponent-entries',f),'utf8')))).join('\n');assert.doesNotMatch(sql,/INSERT INTO opponent_entry_profiles|DELETE FROM opponent_entry_profiles/);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
