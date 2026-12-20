import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {archiveOpponentProfile} from '../lib/opponent-profile-r2-archive.mjs';
import {publishOpponentProfileChanges} from '../lib/opponent-profile-r2-publish.mjs';
import {readOpponentProfilePayload} from '../lib/opponent-profile-r2-reader.mjs';
import {profileSourceText} from '../lib/opponent-profile-r2-format.mjs';
const row={circuit:'itf',source_player_id:'800123456',normalized_name:'tennis player',display_name:'Tennis 🎾 Player',payload:'{ "tournaments": [{"competitionId":"NATIVE","acceptanceCode":"Q"}], "unicode":"è🎾" }',updated_at:'2026-12-08T19:00:00Z'};
function fixture(){const objects=new Map(),puts=[];return{objects,puts,archive:{get:async k=>objects.has(k)?{json:async()=>JSON.parse(objects.get(k))}:null,put:async(k,v)=>{puts.push(k);objects.set(k,v)}}};}
test('Worker reader consumes exact Node archived object and emits storage evidence',async()=>{
 const f=fixture(),copy=await archiveOpponentProfile({...f,row});let storage='';
 assert.equal(await readOpponentProfilePayload({...row,extra:'ignored'},{archive:f.archive,requireR2:true,onStorage:v=>storage=v}),row.payload);assert.equal(storage,'r2');assert.equal(f.puts.length,1);assert(f.objects.has(copy.key));
});
test('changed version, ID and metadata never select stale R2, strict mode refuses absence',async()=>{
 const f=fixture();await archiveOpponentProfile({...f,row});
 for(const changed of [{...row,updated_at:'next'},{...row,source_player_id:'another'},{...row,payload:'{"tournaments":[]}'},{...row,display_name:'Different'}]){
  let storage;assert.equal(await readOpponentProfilePayload(changed,{archive:f.archive,onStorage:v=>storage=v}),changed.payload);assert.equal(storage,'d1');await assert.rejects(readOpponentProfilePayload(changed,{archive:f.archive,requireR2:true}),/r2_missing/);
 }
 await assert.rejects(readOpponentProfilePayload(row,{requireR2:true}),/r2_required/);
});
test('bad hash, identity, byte count, gzip, excessive output and JSON fail without D1 fallback',async()=>{
 for(const fault of ['hash','id','bytes','gzip','large','json']){const f=fixture(),{key}=await archiveOpponentProfile({...f,row});const o=JSON.parse(f.objects.get(key));
  if(fault==='id')o.sourcePlayerId='wrong';if(fault==='bytes')o.bytes++;if(fault==='gzip')o.encoded='not gzip';if(fault==='large')o.encoded=gzipSync('x'.repeat(o.bytes+1)).toString('base64');if(fault==='hash')o.encoded=gzipSync('x'.repeat(o.bytes)).toString('base64');f.objects.set(key,fault==='json'?'bad JSON':JSON.stringify(o));
  let storage=null;await assert.rejects(readOpponentProfilePayload(row,{archive:f.archive,onStorage:v=>storage=v}));assert.equal(storage,null);
 }
 const archive={get:async()=>{throw Error('denied')}};await assert.rejects(readOpponentProfilePayload(row,{archive}),/denied/);
});
test('publisher verifies all changed rows, caps concurrency, replays with zero object writes',async()=>{
 const f=fixture(),rows=Array.from({length:11},(_,i)=>({...row,source_player_id:String(i)})),get=f.archive.get;let active=0,peak=0;
 f.archive.get=async k=>{active++;peak=Math.max(peak,active);await new Promise(r=>setImmediate(r));try{return await get(k);}finally{active--;}};
 const result=await publishOpponentProfileChanges(rows,f);assert.equal(result.verified,11);assert.equal(result.copied,11);assert.equal(peak,4);assert.equal(active,0);
 const writes=f.puts.length,replay=await publishOpponentProfileChanges(rows,f);assert.equal(replay.copied,0);assert.equal(f.puts.length,writes);
});
test('publisher settles active copies and aborts publication on missing readback or corruption',async()=>{
 const f=fixture();f.archive.put=async()=>{};await assert.rejects(publishOpponentProfileChanges([row],f),/readback_missing/);
 const bad=fixture(),{key}=await archiveOpponentProfile({...bad,row});bad.objects.set(key,'{}');await assert.rejects(publishOpponentProfileChanges([row],bad),/identity/);
});
test('source serialization remains compatible; malformed sources never produce a proof',()=>{
 const saved=JSON.parse(profileSourceText(row));assert.equal(saved.payload,row.payload);assert.equal(profileSourceText({...row,unused:1}),profileSourceText(row));assert.throws(()=>profileSourceText({...row,payload:'null'}));
 const source=readFileSync(new URL('../scripts/generate-opponent-entry-seed.mjs',import.meta.url),'utf8');assert(source.indexOf('await publishOpponentProfileChanges')<source.indexOf('sql.push(`INSERT INTO opponent_entry_profiles'));assert(source.indexOf('await publishOpponentProfileChanges')<source.indexOf('await fs.writeFile(`${OUTPUT}/${String(index)'));
 const workflow=readFileSync(new URL('../../../.github/workflows/courtwatch-cloudflare-app-api.yml',import.meta.url),'utf8');assert.match(workflow,/OPPONENT_PROFILE_R2_WRITE=1 node scripts\/generate-opponent-entry-seed.mjs --from-prepared/);
});

test('strict reconciliation uses actual reader, reports exact source counts and refuses any missing object',async()=>{
 const {verifyOpponentProfilesR2}=await import('../lib/verify-opponent-profiles-r2.mjs');
 const f=fixture(),rows=Array.from({length:11},(_,i)=>({...row,source_player_id:String(i).padStart(3,'0')}));
 for(const source of rows)await archiveOpponentProfile({...f,row:source});let calls=0;
 const query=async(sql,params)=>{calls++;assert(sql.startsWith('SELECT'));if(sql.includes('COUNT'))return[{total:rows.length}];return rows.filter(r=>r.circuit>params[0]||(r.circuit===params[0]&&r.source_player_id>params[1])).slice(0,10)};
 const before=f.puts.length,result=await verifyOpponentProfilesR2({query,archive:f.archive});assert.equal(result.verified,11);assert.equal(result.r2Reads,11);assert.equal(result.d1Fallbacks,0);assert.equal(result.remoteWrites,0);assert.equal(f.puts.length,before);assert.equal(calls,3);
 f.objects.clear();await assert.rejects(verifyOpponentProfilesR2({query,archive:f.archive}),/r2_missing/);
});

test('real seed pipeline archives exact versions before SQL, blocks SQL on R2 failure, and replays unchanged rows without writes',async()=>{
 const fs=await import('node:fs/promises'),os=await import('node:os'),path=await import('node:path'),{spawnSync}=await import('node:child_process'),{createHash}=await import('node:crypto'),{DatabaseSync}=await import('node:sqlite');
 const {writeOpponentEntryStateFile}=await import('../lib/opponent-entry-state-file.mjs');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'profile-pipeline-')),db=new DatabaseSync(':memory:');
 try{
  const rows=['fitp','itf','tennis-europe'].map((circuit,i)=>({circuit,sourcePlayerId:String(i),normalizedName:'name '+i,displayName:'Player '+i,tournaments:[{competitionId:'native-'+i}]}));
  const hash=createHash('sha256').update(JSON.stringify({version:'fitp-ended-history-v2',rows})).digest('hex');
  await fs.mkdir(path.join(dir,'tmp'));await fs.writeFile(path.join(dir,'tmp/opponent-entry-desired.json'),JSON.stringify({rows,complete:true,hash}));await writeOpponentEntryStateFile(path.join(dir,'tmp/opponent-entry-remote.json'),{rows:[]});
  const preload=path.join(dir,'mock-r2.mjs');await fs.writeFile(preload,`import fs from 'node:fs';const store=new Map();globalThis.fetch=async(url,request)=>{if(!url.includes('.r2.cloudflarestorage.com/'))throw Error('unexpected network');if(request.method==='PUT'){if(process.env.FAIL_R2==='1')return new Response('',{status:403});store.set(new URL(url).pathname,request.body);fs.writeFileSync('objects.json',JSON.stringify([...store]));return new Response('');}return store.has(new URL(url).pathname)?new Response(store.get(new URL(url).pathname)):new Response('',{status:404})};`);
  const env={...process.env,OPPONENT_PROFILE_R2_WRITE:'1',R2_ACCOUNT_ID:'a'.repeat(32),R2_BUCKET:'test-bucket',R2_ACCESS_KEY_ID:'access',R2_SECRET_ACCESS_KEY:'secret'};
  const generate=extra=>spawnSync(process.execPath,['--import',preload,new URL('../scripts/generate-opponent-entry-seed.mjs',import.meta.url).pathname,'--from-prepared'],{cwd:dir,env:{...env,...extra},encoding:'utf8'});
  let result=generate();assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/OPPONENT_PROFILE_R2_PUBLISH=.*"verified":3/);
  db.exec(readFileSync(new URL('../migrations/0022_opponent_entry_profiles.sql',import.meta.url),'utf8')+';CREATE TABLE app_state(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT);');
  const sql=async()=>{const files=(await fs.readdir(path.join(dir,'seed-opponent-entries'))).filter(f=>f.endsWith('.sql')).sort();return(await Promise.all(files.map(f=>fs.readFile(path.join(dir,'seed-opponent-entries',f),'utf8')))).join('\n')};
  db.exec(await sql());const source=db.prepare('SELECT * FROM opponent_entry_profiles').all();assert.equal(source.length,3);
  const saved=new Map(JSON.parse(await fs.readFile(path.join(dir,'objects.json'),'utf8')).map(([p,v])=>[p.slice('/test-bucket/'.length).split('/').map(decodeURIComponent).join('/'),v]));
  // S3 percent encoding is removed once by URL decoding; object keys retain their own encoding.
  const archive={get:async k=>saved.has(k)?{json:async()=>JSON.parse(saved.get(k))}:null};
  for(const actual of source)assert.equal(await readOpponentProfilePayload(actual,{archive,requireR2:true}),actual.payload);
  await writeOpponentEntryStateFile(path.join(dir,'tmp/opponent-entry-remote.json'),{rows:source});result=generate();assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/OPPONENT_PROFILE_R2_PUBLISH=.*"verified":0/);
  const changes=db.prepare('SELECT total_changes() n').get().n;db.exec(await sql());assert.equal(db.prepare('SELECT total_changes() n').get().n,changes);
  rows[0].displayName='Changed after reference activation';
  const newHash=createHash('sha256').update(JSON.stringify({version:'fitp-ended-history-v2',rows})).digest('hex');
  await fs.writeFile(path.join(dir,'tmp/opponent-entry-desired.json'),JSON.stringify({rows,complete:true,hash:newHash}));
  await writeOpponentEntryStateFile(path.join(dir,'tmp/opponent-entry-remote.json'),{rows:source,profileStorageMode:'r2-reference-v1'});
  result=generate();assert.equal(result.status,0,result.stderr);db.exec(await sql());
  const referenceRow=db.prepare("SELECT * FROM opponent_entry_profiles WHERE circuit='fitp'").get();assert(!referenceRow.payload.includes('tournaments'));assert.equal(JSON.parse(referenceRow.payload).$courtwatchProfileR2,1);
  const compactCopies=new Map(JSON.parse(await fs.readFile(path.join(dir,'objects.json'),'utf8')).map(([p,v])=>[p.slice('/test-bucket/'.length).split('/').map(decodeURIComponent).join('/'),v]));
  const restored=await readOpponentProfilePayload(referenceRow,{archive:{get:async k=>compactCopies.has(k)?{json:async()=>JSON.parse(compactCopies.get(k))}:null},requireR2:true});assert.equal(JSON.parse(restored).displayName,rows[0].displayName);
  await writeOpponentEntryStateFile(path.join(dir,'tmp/opponent-entry-remote.json'),{rows:[]});await fs.rm(path.join(dir,'seed-opponent-entries'),{recursive:true});result=generate({FAIL_R2:'1'});assert.notEqual(result.status,0);await assert.rejects(fs.readdir(path.join(dir,'seed-opponent-entries')),/ENOENT/);
 }finally{db.close();await fs.rm(dir,{recursive:true,force:true})}
});
