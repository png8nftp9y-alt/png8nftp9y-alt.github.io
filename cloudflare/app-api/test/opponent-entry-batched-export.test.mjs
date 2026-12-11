import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './search-sqlite-fixture.mjs';
import {exportChangedOpponentEntries} from '../scripts/export-opponent-entry-state.mjs';
import {entryBucket} from '../lib/opponent-entry-buckets.mjs';
import {assertReadOnlyQuery} from '../lib/read-only-d1-query.mjs';

test('compact full-circuit comparison uses bounded simple keyset pages without UNION or subqueries',async()=>{
 const d=database({identityMapping:true,readChecks:true});
 try{
  const rows=[];
  for(let i=0;rows.length<5;i++)if(entryBucket(String(i))===entryBucket('0'))rows.push({circuit:'fitp',sourcePlayerId:String(i),normalizedName:'p',displayName:'P',tournaments:[]});
  rows.push(...['itf','tennis-europe'].map(circuit=>({circuit,sourcePlayerId:'native',normalizedName:'p',displayName:'P',tournaments:[]})));
  for(const r of rows)d.execute('INSERT INTO opponent_entry_profiles VALUES(?,?,?,?,?,?)',[r.circuit,r.sourcePlayerId,r.normalizedName,r.displayName,JSON.stringify(r),'now']);
  const statements=[];
  const result=await exportChangedOpponentEntries(async sql=>{
   assertReadOnlyQuery(sql);assert.doesNotMatch(sql,/UNION|FROM\s*\(/i);statements.push(sql);return d.query(sql);
  },{complete:true,rows},{compactCircuitPages:true,circuitPageSize:2});
  assert.equal(result.scopeBuckets.length,384);
  assert.deepEqual(result.rows.map(r=>r.circuit+'|'+r.source_player_id).sort(),rows.map(r=>r.circuit+'|'+r.sourcePlayerId).sort());
  const queries=statements.filter(s=>s.includes('FROM opponent_entry_profiles'));
  assert.equal(queries.length,5);
  const plan=d.execute('EXPLAIN QUERY PLAN '+queries[0]).map(r=>r.detail).join('\n');
  assert.match(plan,/SEARCH opponent_entry_profiles/);assert.doesNotMatch(plan,/SCAN opponent_entry_profiles/);
  console.log('OPPONENT_COMPACT_PAGE_BUDGET='+JSON.stringify({buckets:384,requests:queries.length,pageSize:2,profiles:result.rows.length}));
  for(const b of result.scopeBuckets)d.execute('INSERT INTO opponent_entry_bucket_checks VALUES(?,?,?) ON CONFLICT(circuit,bucket) DO UPDATE SET digest=excluded.digest',[b.circuit,b.bucket,b.hash]);
  const changed=structuredClone(rows);changed[0].displayName='Changed';let reads=0;
  const delta=await exportChangedOpponentEntries(async sql=>{if(sql.includes('FROM opponent_entry_profiles')){reads++;assert.match(sql,/unicode\(substr/);}return d.query(sql);},{complete:true,rows:changed},{compactCircuitPages:true});
  assert.equal(reads,1);assert.equal(delta.scopeBuckets.length,1);
 }finally{d.close()}
});

test('simple circuit pages fail on HTTP400 and never mask failures or accept duplicate pages',async()=>{
 const rows=['fitp','itf','tennis-europe'].map(circuit=>({circuit,sourcePlayerId:'native',tournaments:[]}));
 let calls=0;
 await assert.rejects(exportChangedOpponentEntries(async sql=>{
  calls++;
  if(sql.includes('sqlite_master'))return [{name:'opponent_entry_bucket_checks'}];
  if(sql==='SELECT circuit,bucket,digest FROM opponent_entry_bucket_checks')return [];
  throw Error('diagnostic_d1_request_failed:http_400:codes_7500');
 },{complete:true,rows},{compactCircuitPages:true}),/http_400/);
 assert.equal(calls,3);
 const query=async sql=>sql.includes('sqlite_master')?[{}]:sql.includes('bucket_checks')?[]:[{circuit:'fitp',source_player_id:'native',payload:'{}'}];
 await assert.rejects(exportChangedOpponentEntries(query,{complete:true,rows},{compactCircuitPages:true,circuitPageSize:1}),/Invalid opponent circuit row/);
});
