// D1_TEST_INITIAL_IMPORT / D1_TEST_IDENTICAL_ZERO_WRITES / D1_TEST_REAL_DELTAS_ONLY / D1_TEST_INCOMPLETE_SOURCE_GUARD
import {test} from 'node:test';import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {MATCH_TABLES} from '../lib/match-data-r2-format.mjs';
import {prepareMatchReferenceImport,payloadHash} from '../lib/match-reference-import.mjs';
import {createMatchPayloadHydrator} from '../lib/match-data-r2-hydration.mjs';
import {originalMatchSql,preparedMatchSql,stageMatchReferenceSql,referenceManifestPath} from '../lib/match-reference-files.mjs';
import {itfParticipantSQL} from '../../../src/v3/itf-match-participants.mjs';
import {importSeeds} from '../scripts/import-tennis-europe-query.mjs';
import {planDelta} from '../lib/tennis-europe-import-delta.mjs';
const esc=x=>x===null?'NULL':typeof x==='number'?String(x):"'"+x.replaceAll("'","''")+"'";
function memory(){const data=new Map();return{data,puts:0,async get(key){const text=data.get(key);return text===undefined?null:{json:async()=>JSON.parse(text)};},async put(key,text){this.puts++;data.set(key,text);}};}
function db(){const d=new DatabaseSync(':memory:');for(const [table,def]of Object.entries(MATCH_TABLES))d.exec(`CREATE TABLE ${table}(${def.columns.map(k=>k+(['team_index','is_winner'].includes(k)?' INTEGER':' TEXT')).join(',')},PRIMARY KEY(${def.keys.join(',')}));`);return d;}
function match(id='m',at='2026-12-17T10:00:00Z'){return{id,tournament_id:'t',circuit:'itf',played_date:'2026-12-17',payload:JSON.stringify({id,event:'B-S-M-KO',_itfDrawObservedAt:at,name:"O'Brien; 🎾 -- /* */",status:'completed',teams:[{players:[{id:'000123',name:'Player',nationality:'ITA',profile:{nested:true}}],isWinner:true},{players:[{id:'000456',name:'Opponent'}]}],hugeDetails:{text:'data '.repeat(400)}})};}
function insert(table,row,{fresh=false}={}){const def=MATCH_TABLES[table],cols=def.columns,updates=cols.filter(k=>!def.keys.includes(k));return `INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(k=>esc(row[k])).join(',')}) ON CONFLICT(${def.keys.join(',')}) DO UPDATE SET ${updates.map(k=>k+'=excluded.'+k).join(',')} WHERE (${updates.map(k=>table+'.'+k+' IS NOT excluded.'+k).join(' OR ')})${fresh?` AND coalesce(json_extract(excluded.payload,'$._itfDrawObservedAt'),'') >= coalesce(json_extract(${table}.payload,'$._itfDrawObservedAt'),json_extract(${table}.payload,'$.sourceObservedAt'),'')`:''};`;}
const changes=d=>Number(d.prepare('SELECT total_changes() n').get().n);
test('D1_TEST_INITIAL_IMPORT: full R2 readback precedes exact four-table reference import and hydration',async()=>{
 const archive=memory(),d=db(),m=match(),p={match_id:'m',participant_key:'p',source_player_id:'000123',display_name:'Player',normalized_name:'player',nationality:'ITA',team_index:0,is_winner:1,payload:JSON.stringify({name:'Player',nested:{rank:1}})},r={id:'r',tournament_id:'t',match_id:'m',circuit:'itf',played_date:'2026-12-17',payload:'{"score":"6-1"}'},s={id:'s',tournament_id:'t',match_id:'m',circuit:'itf',local_date:'2026-12-17',payload:'{"court":"1"}'},samples=[['matches',m],['match_participants',p],['results',r],['schedules',s]];
 try{const sql=samples.map(([t,r])=>insert(t,r)).join('\n'),prepared=await prepareMatchReferenceImport({sqlTexts:[sql],archive});assert.equal(prepared.proof.rows,4);assert.equal(changes(d),0);assert(archive.puts>0);
 d.exec(prepared.sqlTexts[0]);const hydrate=createMatchPayloadHydrator(archive);
 for(const [table,r]of samples){const stored=d.prepare('SELECT * FROM '+table).all();assert(JSON.parse(stored[0].payload).__cwMatchR2);assert.equal((await hydrate(stored))[0].payload,r.payload);}
 assert.equal(d.prepare("SELECT json_extract(payload,'$.event') e FROM matches").get().e,'B-S-M-KO');
 assert.equal(d.prepare("SELECT json_extract(player.value,'$.id') id FROM matches,json_each(payload,'$.teams') team,json_each(team.value,'$.players') player LIMIT 1").get().id,'000123');
 }finally{d.close();}
});
test('D1_TEST_IDENTICAL_ZERO_WRITES: a different pack locator cannot rewrite the identical accepted row',async()=>{
 const archive=memory(),d=db(),m=match();try{
 const first=await prepareMatchReferenceImport({sqlTexts:[insert('matches',m)],archive});d.exec(first.sqlTexts[0]);const old=d.prepare('SELECT payload FROM matches').get().payload;
 const second=await prepareMatchReferenceImport({sqlTexts:[insert('matches',m)+insert('matches',match('neighbor'))],archive});const before=changes(d);d.exec(second.sqlTexts[0]);assert.equal(changes(d)-before,1);assert.equal(d.prepare("SELECT payload FROM matches WHERE id='m'").get().payload,old);
 const count=archive.puts;const replay=await prepareMatchReferenceImport({sqlTexts:[insert('matches',m)+insert('matches',match('neighbor'))],archive});assert.equal(archive.puts,count);const after=changes(d);d.exec(replay.sqlTexts[0]);assert.equal(changes(d),after);
 }finally{d.close();}
});
test('D1_TEST_REAL_DELTAS_ONLY: ITF acceptance guards project children only for the accepted fresh version',async()=>{
 const archive=memory(),d=db();try{
 const make=m=>insert('matches',m,{fresh:true})+itfParticipantSQL(JSON.parse(m.payload),{expectedPayload:m.payload}).join('\n');
 const newer=match();d.exec((await prepareMatchReferenceImport({sqlTexts:[make(newer)],archive})).sqlTexts[0]);assert.equal(d.prepare('SELECT COUNT(*) n FROM match_participants').get().n,2);
 const before=changes(d),older=match('m','2026-12-16T10:00:00Z');d.exec((await prepareMatchReferenceImport({sqlTexts:[make(older)],archive})).sqlTexts[0]);assert.equal(changes(d),before);
 const changed=match('m','2026-12-18T10:00:00Z');d.exec((await prepareMatchReferenceImport({sqlTexts:[make(changed)],archive})).sqlTexts[0]);assert.equal(changes(d)-before,1);
 }finally{d.close();}
});
test('D1_TEST_INCOMPLETE_SOURCE_GUARD: missing/corrupt R2 and malformed or nested references block preparation',async()=>{
 const archive=memory(),m=match();await assert.rejects(prepareMatchReferenceImport({sqlTexts:[insert('matches',m),"INSERT INTO matches(id) VALUES('broken');"],archive}));assert.equal(archive.puts,0);
 const broken=memory();broken.get=async()=>({json:async()=>({})});await assert.rejects(prepareMatchReferenceImport({sqlTexts:[insert('matches',m)],archive:broken}));
 const prepared=await prepareMatchReferenceImport({sqlTexts:[insert('matches',m)],archive});await assert.rejects(prepareMatchReferenceImport({sqlTexts:prepared.sqlTexts,archive}),/source_payload/);
});
test('TE full-check probe recognises the original payload hash without changing raw source receipts',async()=>{
 const d=db(),archive=memory(),m={...match(),circuit:'tennis-europe'};try{
 d.exec((await prepareMatchReferenceImport({sqlTexts:[insert('matches',m)],archive})).sqlTexts[0]);
 const unit={key:'a'.repeat(64),fingerprint:'b'.repeat(64),kind:'match',row:{id:'m',tournament:'t',date:m.played_date,payload:m.payload,schedule:false,result:false,participants:0},sql:["unused"]};
 const q=async(sql,params)=>d.prepare(sql).all(...params),plan=await planDelta([unit],new Map(),q,{fullCheck:true});assert.equal(plan.stats.selectedMatches,0);assert.equal(plan.stats.comparedD1,1);
 }finally{d.close();}
});
test('immutable TE source and transport manifests preserve plan hashes; corrupt or changed proofs fail before any D1 request',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'match-ref-files-'));t.after(()=>rm(root,{recursive:true,force:true}));const file=path.join(root,'03-delta.sql'),source=insert('matches',match()),archive=memory();await writeFile(file,source);
 const prepared=await prepareMatchReferenceImport({sqlTexts:[source],archive});await stageMatchReferenceSql([file],[source],prepared.sqlTexts,{prepareOnly:true});assert.equal(await readFile(file,'utf8'),source);assert.equal(await preparedMatchSql(file,source),prepared.sqlTexts[0]);
 const config=path.join(root,'config.json');await writeFile(config,JSON.stringify({d1_databases:[{database_name:'courtwatch-app',database_id:'cc3b23ac-7f90-4a4d-9ec3-44f0f22e6fda'}]}));let writes=0;
 const options={directory:root,config,env:{CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_API_TOKEN:'test-only'},log:()=>{},request:async(_,init)=>{writes++;assert.equal(JSON.parse(init.body).sql,prepared.sqlTexts[0]);return{ok:true,json:async()=>({success:true,result:[{success:true,meta:{rows_read:1,rows_written:1}}]})};}};
 await importSeeds(options);assert.equal(writes,1);const report=JSON.parse(await readFile(path.join(root,'import-report.json'),'utf8'));assert.equal(report.confirmed[0].sha256,payloadHash(source));
 await stageMatchReferenceSql([file],[source],prepared.sqlTexts);assert.equal(await originalMatchSql(file,await readFile(file,'utf8')),source);
 await writeFile(file,source);const manifest=JSON.parse(await readFile(referenceManifestPath(file),'utf8'));manifest.preparedSql+='SELECT 1;';await writeFile(referenceManifestPath(file),JSON.stringify(manifest));await assert.rejects(importSeeds(options),/manifest_integrity/);assert.equal(writes,1);
});

test('search indexing hydrates participant metadata, keeps raw match revision checkpoints and replays without writes',async()=>{
 const {database}=await import('./search-sqlite-fixture.mjs'),{syncAcquiredSearch}=await import('../scripts/sync-acquired-player-search.mjs'),d=database(),archive=memory();
 try{
  const m=match(),p={match_id:'m',participant_key:'p',source_player_id:'800671267',display_name:'Search Player',normalized_name:'search player',nationality:'NED',team_index:0,is_winner:1,payload:JSON.stringify({name:'Search Player',id:'800671267',nationality:'NED',birthYear:2010,extra:{retained:true}})};
  d.execute('INSERT INTO tournaments VALUES(?,?,?,?,?,?)',['t','itf','t','2026-12-17','2026-12-17','{}']);
  const prepared=await prepareMatchReferenceImport({sqlTexts:[insert('matches',m)+insert('match_participants',p)],archive});await d.query(prepared.sqlTexts[0]);
  const result=await syncAcquiredSearch(d.query,{archive});assert.equal(result.matchesProcessed,1);
  const stored=d.execute('SELECT * FROM search_acquired_players');assert.equal(stored.length,1);assert.equal(stored[0].official_id,'800671267');assert.equal(JSON.parse(stored[0].payload).birthYear,2010);
  assert.equal(d.execute('SELECT source_payload FROM search_match_indexed')[0].source_payload,d.execute('SELECT payload FROM matches')[0].payload);
  const writes=d.writes(),puts=archive.puts;assert.equal((await syncAcquiredSearch(d.query,{archive})).matchesProcessed,0);assert.equal(d.writes(),writes);assert.equal(archive.puts,puts);
 }finally{d.close();}
});

test('unchanged legacy payload stays in D1 without an automatic bulk conversion; only changed content becomes a reference',async()=>{
 const archive=memory(),d=db(),m=match();try{
  d.exec(insert('matches',m));const before=changes(d),prepared=await prepareMatchReferenceImport({sqlTexts:[insert('matches',m)],archive});d.exec(prepared.sqlTexts[0]);assert.equal(changes(d),before);assert.equal(d.prepare('SELECT payload FROM matches').get().payload,m.payload);
  const changed=match('m','2026-12-18T10:00:00Z');d.exec((await prepareMatchReferenceImport({sqlTexts:[insert('matches',changed)],archive})).sqlTexts[0]);assert.equal(changes(d),before+1);assert(JSON.parse(d.prepare('SELECT payload FROM matches').get().payload).__cwMatchR2);
 }finally{d.close();}
});

test('copying current reference rows resolves original canonical bytes and reuses acquired immutable objects',async()=>{
 const {runMatchDataArchive}=await import('../lib/match-data-r2-archive.mjs'),{createReadOnlyD1Client}=await import('../lib/read-only-d1-client.mjs'),archive=memory(),d=db(),m=match();
 try{
  const prepared=await prepareMatchReferenceImport({sqlTexts:[insert('matches',m)],archive});d.exec(prepared.sqlTexts[0]);
  const storedPayload=d.prepare('SELECT payload FROM matches').get().payload;
  const query=createReadOnlyD1Client(async(sql,params)=>d.prepare(sql).all(...params),{hydrateProfiles:false,hydrateMatches:true,archive}).query;
  const proof=await runMatchDataArchive({query,archive,storage:'packed'});assert.equal(proof.status,'verified_copy_pass');assert.equal(proof.copiedThisRun,0);assert.equal(proof.packRowsReused,1);assert.equal(d.prepare('SELECT payload FROM matches').get().payload,storedPayload);
 }finally{d.close();}
});
