import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './search-sqlite-fixture.mjs';
import {exportChangedOpponentEntries} from '../scripts/export-opponent-entry-state.mjs';
import {entryBucket} from '../lib/opponent-entry-buckets.mjs';
import {assertReadOnlyQuery} from '../lib/read-only-d1-query.mjs';

test('eight bounded index branches reduce 384 bucket requests to 48 without losing paginated profiles',async()=>{
 const d=database({identityMapping:true,readChecks:true});
 try{
  const rows=[];
  for(let i=0;rows.length<5;i++)if(entryBucket(String(i))===entryBucket('0'))rows.push({circuit:'fitp',sourcePlayerId:String(i),normalizedName:'p',displayName:'P',tournaments:[]});
  rows.push(...['itf','tennis-europe'].map(circuit=>({circuit,sourcePlayerId:'native',normalizedName:'p',displayName:'P',tournaments:[]})));
  for(const r of rows)d.execute('INSERT INTO opponent_entry_profiles VALUES(?,?,?,?,?,?)',[r.circuit,r.sourcePlayerId,r.normalizedName,r.displayName,JSON.stringify(r),'now']);
  const statements=[];
  const result=await exportChangedOpponentEntries(async sql=>{assertReadOnlyQuery(sql);statements.push(sql);return d.query(sql);},{complete:true,rows},{bucketBatchSize:8,bucketPageSize:2});
  assert.equal(result.scopeBuckets.length,384);
  assert.equal(result.rows.length,rows.length);
  assert.deepEqual(result.rows.map(r=>r.circuit+'|'+r.source_player_id).sort(),rows.map(r=>r.circuit+'|'+r.sourcePlayerId).sort());
  assert.equal(new Set(result.rows.map(r=>r.circuit+'|'+r.source_player_id)).size,rows.length);
  const queries=statements.filter(s=>s.includes('FROM opponent_entry_profiles'));
  assert.equal(queries.length,50); // 48 groups plus two extra pages for five rows.
  const plan=d.execute('EXPLAIN QUERY PLAN '+queries[0]).map(r=>r.detail).join('\n');
  assert.doesNotMatch(plan,/SCAN opponent_entry_profiles/);
  assert.equal((plan.match(/USING INDEX opponent_entry_bucket_lookup/g)||[]).length,8);
  console.log('OPPONENT_BATCH_READ_BUDGET='+JSON.stringify({buckets:384,requests:queries.length,pageSize:2,profiles:result.rows.length}));
 }finally{d.close()}
});

test('grouped export aborts on transport failure rather than certifying partial buckets',async()=>{
 const rows=['fitp','itf','tennis-europe'].map(circuit=>({circuit,sourcePlayerId:'native',tournaments:[]}));
 let calls=0;
 await assert.rejects(exportChangedOpponentEntries(async sql=>{
  calls++;
  if(sql.includes('sqlite_master'))return [{name:'opponent_entry_bucket_checks'}];
  if(sql==='SELECT circuit,bucket,digest FROM opponent_entry_bucket_checks')return [];
  throw Error('network_failure');
 },{complete:true,rows},{bucketBatchSize:8}),/network_failure/);
 assert.equal(calls,3);
});
