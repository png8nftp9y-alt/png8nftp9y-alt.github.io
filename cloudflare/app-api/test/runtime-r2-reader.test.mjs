import test from 'node:test';import assert from 'node:assert/strict';
import {runtimeDocumentReader} from '../lib/runtime-document-reader.mjs';
import {adminRuntimeDocuments} from '../lib/admin-runtime-documents.mjs';
import {RUNTIME_DOCUMENT_FILES,encodeDocument,releasePlan} from '../lib/runtime-document-plan.mjs';
import {runtimeObjectKey} from '../lib/runtime-r2-format.mjs';
import {ensureRuntimeR2Version} from '../lib/runtime-r2-publish.mjs';
import {database} from './search-sqlite-fixture.mjs';
import worker from '../src/index.js';
import {verifyRuntimeAppReaders} from '../lib/verify-runtime-app-readers.mjs';
export function bucket(){const objects=new Map();let puts=0,gets=0;return{objects,puts:()=>puts,gets:()=>gets,async get(key){gets++;return objects.has(key)?{json:async()=>JSON.parse(objects.get(key))}:null;},async put(key,value){puts++;objects.set(key,value);}};}
test('private R2 manifest pins version, coalesces requests and verifies every field without D1 chunk reads',async()=>{
 const docs=RUNTIME_DOCUMENT_FILES.map(p=>encodeDocument(p,{status:'fixture_complete',players:[{id:'p',name:'Città 🎾'}],tournaments:[{competitionId:'A'}]})),archive=bucket(),plan=releasePlan(docs,'source',null,{storage:'r2'});
 for(const d of docs)await ensureRuntimeR2Version(archive,d);
 let reads=0;const db={prepare(sql){assert.doesNotMatch(sql,/runtime_document_chunks/);reads++;return{first:async()=>({value:plan.value})};}};
 const r=runtimeDocumentReader(db,archive),[a,b]=await Promise.all([r.get('dist/v3/players.json'),r.get('dist/v3/players.json')]);assert.equal(a,b);assert.equal(a.players[0].name,'Città 🎾');assert.equal(reads,1);
 const key=runtimeObjectKey(docs[0].path,docs[0].hash),old=archive.objects.get(key);archive.objects.delete(key);
 await assert.rejects(runtimeDocumentReader(db,archive).get(docs[0].path),/missing/);
 archive.objects.set(key,old.replace('fixture','corrupt')); // mutate encoded below, not just the envelope
 const value=JSON.parse(old);value.encoded=value.encoded.slice(5);archive.objects.set(key,JSON.stringify(value));
 await assert.rejects(runtimeDocumentReader(db,archive).get(docs[0].path));
 archive.objects.set(key,JSON.stringify({...JSON.parse(old),path:'dist/v3/agenda.json'}));await assert.rejects(runtimeDocumentReader(db,archive).get(docs[0].path),/identity_mismatch/);
 await assert.rejects(runtimeDocumentReader(db).get(docs[0].path),/binding/);
});
test('legacy D1 releases stay readable even with an archive binding and Admin switches to R2 release',async()=>{
 const f=database(),archive=bucket();try{
  assert.equal((await runtimeDocumentReader(f.db,archive).get('dist/v3/players.json')).players[0].id,'fixture');
  const old=JSON.parse(f.execute("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'")[0].value),docs=[];
  for(const record of old.documents){const value=await runtimeDocumentReader(f.db).get(record.path);const doc=encodeDocument(record.path,value);docs.push(doc);await ensureRuntimeR2Version(archive,doc);}
  const plan=releasePlan(docs,old.sourceCommit,JSON.stringify(old),{storage:'r2'});for(const sql of plan.sql)f.execute(sql);
  f.execute('DELETE FROM runtime_document_chunks');
  const reader=adminRuntimeDocuments(f.db,archive);await reader.preload(['dist/v3/diagnostics.json']);assert.ok(await reader.get('dist/v3/diagnostics.json'));
 }finally{f.close();}
});
test('authenticated app documents and observed/other player snapshots are identical after D1 chunks move to private R2',async()=>{
 const f=database({identityMapping:true}),archive=bucket();try{
  const owner='user-federico-181099',player={id:'stored-player',name:'Stored Player'};
  f.execute('INSERT INTO app_players VALUES(?,?,?)',[1,player.id,JSON.stringify(player)]);
  for(const table of ['user_app_players','user_app_other_players'])f.execute(`INSERT INTO ${table} VALUES(?,?,?)`,[owner,player.id,'2026-10-18']);
  const before=await verifyRuntimeAppReaders(worker,f.db,'federico181099@gmail.com');
  const old=f.execute("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'")[0].value,docs=[];
  for(const record of JSON.parse(old).documents){const value=await runtimeDocumentReader(f.db).get(record.path),doc=encodeDocument(record.path,value);docs.push(doc);await ensureRuntimeR2Version(archive,doc);}
  for(const sql of releasePlan(docs,'fixture',old,{storage:'r2'}).sql)f.execute(sql);f.execute('DELETE FROM runtime_document_chunks');const writes=f.writes();
  const after=await verifyRuntimeAppReaders(worker,f.db,'federico181099@gmail.com',{ARCHIVE:archive});assert.deepEqual(after,before);assert.equal(f.writes(),writes);
  const denied=await worker.fetch(new Request('https://app.invalid/app/api/documents/players.json'),{DB:f.db,ARCHIVE:archive},{});assert.equal(denied.status,401);
 }finally{f.close();}
});
test('adding, removing and re-adding an observed player still updates player-scoped tournaments after R2 cutover',async()=>{
 const f=database({identityMapping:true}),archive=bucket();try{
  const old=f.execute("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'")[0].value,docs=[];
  for(const record of JSON.parse(old).documents){const doc=encodeDocument(record.path,await runtimeDocumentReader(f.db).get(record.path));docs.push(doc);await ensureRuntimeR2Version(archive,doc);}
  for(const sql of releasePlan(docs,'fixture',old,{storage:'r2'}).sql)f.execute(sql);f.execute('DELETE FROM runtime_document_chunks');
  const id='new-observed',owner='user-federico-181099',player={id,name:'New Observed'};
  f.execute('INSERT INTO app_players VALUES(?,?,?)',[1,id,JSON.stringify(player)]);
  f.execute('INSERT INTO app_tournaments VALUES(?,?,?,?,?)',[1,id,'PRESERVED','itf',JSON.stringify({playerId:id,competitionId:'PRESERVED',circuit:'itf',name:'Preserved tournament'})]);
  const read=async(expectedStatus=200)=>{const r=await worker.fetch(new Request('https://app.invalid/app/api/app-snapshot?playerId='+id,{headers:{'Cf-Access-Authenticated-User-Email':'federico181099@gmail.com','X-CourtWatch-Group':'main'}}),{DB:f.db,ARCHIVE:archive},{});assert.equal(r.status,expectedStatus);return r.json();};
  f.execute('INSERT INTO user_app_players VALUES(?,?,?)',[owner,id,'2026-11-28']);
  const a=await read();assert.ok(a.players.some(p=>p.id===id));assert.ok(a.tournaments.some(t=>t.competitionId==='PRESERVED'));
  f.execute('DELETE FROM user_app_players WHERE user_id=? AND courtwatch_id=?',[owner,id]);
  await read(404); // Existing API contract: removed players are not accessible in this group.
  f.execute('INSERT INTO user_app_players VALUES(?,?,?)',[owner,id,'2026-11-28']);assert.ok((await read()).tournaments.some(t=>t.competitionId==='PRESERVED'));
 }finally{f.close();}
});
