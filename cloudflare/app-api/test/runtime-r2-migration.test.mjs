import test from 'node:test';import assert from 'node:assert/strict';
import {activateRuntimeR2,archiveRuntimeBatch,removeArchivedRuntimeBatch} from '../lib/runtime-r2-migration.mjs';
import {ensureRuntimeR2Version} from '../lib/runtime-r2-publish.mjs';
import {runtimeDocumentReader} from '../lib/runtime-document-reader.mjs';
import {runtimeObjectKey} from '../lib/runtime-r2-format.mjs';
import {encodeDocument,versionStatements} from '../lib/runtime-document-plan.mjs';
import {database} from './search-sqlite-fixture.mjs';
function bucket(){const objects=new Map();let puts=0;return{objects,puts:()=>puts,async get(key){return objects.has(key)?{json:async()=>JSON.parse(objects.get(key))}:null;},async put(key,value){puts++;objects.set(key,value);}};}
function setup(){const d=database(),archive=bucket(),query=async(sql,p=[])=>d.execute(sql,p);return{d,archive,query,close:()=>d.close()};}
test('D1_TEST_INITIAL_IMPORT / D1_TEST_IDENTICAL_ZERO_WRITES: activation verifies all documents, retains original manifest, and replays with zero D1 mutations',async()=>{
 const f=setup();try{
  const old=f.d.execute("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'")[0].value;
  await assert.rejects(activateRuntimeR2({...f,db:f.d.db,workerCapability:'old'}),/not_ready/);assert.equal(f.archive.puts(),0);
  await activateRuntimeR2({...f,db:f.d.db,workerCapability:'r2-v1'});
  const release=JSON.parse(f.d.execute("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'")[0].value);assert.ok(release.documents.every(x=>x.storage==='r2'));assert.equal(f.archive.objects.get('runtime/documents/v1/releases/'+JSON.parse(old).fingerprint+'.json'),old);
  const writes=f.d.writes();await activateRuntimeR2({...f,db:f.d.db,workerCapability:'r2-v1'});assert.equal(f.d.writes(),writes);
  assert.equal((await runtimeDocumentReader(f.d.db,f.archive).get('dist/v3/players.json')).players[0].id,'fixture');
 }finally{f.close();}
});
test('D1_TEST_REAL_DELTAS_ONLY: old verified objects prune after grace, current release stays in D1, crash/replay does not remove other data',async()=>{
 const f=setup();try{
  const old=encodeDocument('dist/v3/diagnostics.json',{old:'Città 🎾'});const encoded=old.chunks.join('');old.chunks=[encoded.slice(0,10),encoded.slice(10)];for(const sql of versionStatements(old,null))f.d.execute(sql);
  await activateRuntimeR2({...f,db:f.d.db,workerCapability:'r2-v1'});
  const first=await archiveRuntimeBatch({...f,limit:100,prune:true});assert.equal(first.candidates.length,0);assert.ok(first.done);
  const key=runtimeObjectKey(old.path,old.hash),obj=JSON.parse(f.archive.objects.get(key));obj.archivedAt='2026-01-01T00:00:00Z';f.archive.objects.set(key,JSON.stringify(obj));
  const second=await archiveRuntimeBatch({...f,limit:100,prune:true});let indexed=false;const checkedQuery=async(sql,params)=>{if(sql.includes('DELETE FROM runtime_document_chunks')){const plan=f.d.execute('EXPLAIN QUERY PLAN '+sql,params).map(r=>r.detail).join(' ');assert.match(plan,/SEARCH runtime_document_chunks USING PRIMARY KEY/);assert.doesNotMatch(plan,/SCAN runtime_document_chunks/);indexed=true;}return f.query(sql,params);};const removed=await removeArchivedRuntimeBatch({...f,query:checkedQuery,candidates:second.candidates});assert.equal(indexed,true);assert.equal(removed.removedVersions,1);
  const remaining=f.d.execute('SELECT path,content_hash FROM runtime_document_chunks');assert.equal(remaining.length,23);assert.ok(!remaining.some(x=>x.content_hash===old.hash));
  const writes=f.d.writes();await archiveRuntimeBatch({...f,limit:100,prune:true});assert.equal(f.d.writes(),writes);
 }finally{f.close();}
});
test('D1_TEST_INCOMPLETE_SOURCE_GUARD: corrupt source or R2 readback cannot publish or delete; continuation uses exact composite cursor',async()=>{
 const f=setup();try{
  const old=f.d.execute("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'")[0].value;
  const corrupt={async get(){return null;},async put(){}};
  await assert.rejects(activateRuntimeR2({...f,archive:corrupt,db:f.d.db,workerCapability:'r2-v1'}),/readback_missing/);assert.equal(f.d.execute("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'")[0].value,old);
  const a=await archiveRuntimeBatch({...f,limit:3});assert.equal(a.examined,3);assert.equal(a.done,false);
  const b=await archiveRuntimeBatch({...f,limit:3,cursor:a.cursor});assert.equal(b.examined,3);assert.notDeepEqual(a.cursor,b.cursor);
  f.d.execute("UPDATE runtime_document_chunks SET data='bad' WHERE path='dist/v3/players.json'");const writes=f.d.writes();
  await assert.rejects(archiveRuntimeBatch({...f,limit:100,prune:true}));assert.equal(f.d.writes(),writes);
 }finally{f.close();}
});
test('new publications persist only new R2 objects and identical versions never upload or write chunks',async()=>{
 const archive=bucket(),one=encodeDocument('dist/v3/diagnostics.json',{value:1}),two=encodeDocument('dist/v3/diagnostics.json',{value:2});
 assert.equal(await ensureRuntimeR2Version(archive,one),true);assert.equal(await ensureRuntimeR2Version(archive,one),false);assert.equal(archive.puts(),1);assert.equal(await ensureRuntimeR2Version(archive,two),true);assert.equal(archive.puts(),2);
});
test('pruning never deletes a version newly made current even if archived long ago',async()=>{
 const f=setup();try{
  await activateRuntimeR2({...f,db:f.d.db,workerCapability:'r2-v1'});
  for(const [key,text] of f.archive.objects){if(key.includes('/releases/'))continue;f.archive.objects.set(key,JSON.stringify({...JSON.parse(text),archivedAt:'2020-01-01T00:00:00Z'}));}
  const writes=f.d.writes(),r=await archiveRuntimeBatch({...f,limit:100,prune:true});const removed=await removeArchivedRuntimeBatch({...f,candidates:r.candidates.slice(0,20)});assert.equal(removed.removedVersions,0);assert.equal(f.d.writes(),writes);assert.equal(f.d.execute('SELECT path FROM runtime_document_chunks').length,23);
 }finally{f.close();}
});
