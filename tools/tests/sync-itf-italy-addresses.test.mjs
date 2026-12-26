// D1_TEST_INITIAL_IMPORT D1_TEST_IDENTICAL_ZERO_WRITES
// D1_TEST_REAL_DELTAS_ONLY D1_TEST_INCOMPLETE_SOURCE_GUARD
import test from 'node:test';
import assert from 'node:assert/strict';
import {addressPlan} from '../../src/v3/sync-itf-italy-addresses.mjs';
import {venues} from '../../src/v3/itf-italy-addresses.mjs';
import {metadataSQL,tournamentId,verifyMetadata} from '../../src/v3/itf-metadata-d1.mjs';
import {DatabaseSync} from 'node:sqlite';
test('two existing venues, repeat, partial delta, missing source and conflict',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE tournaments(id TEXT PRIMARY KEY,circuit TEXT, source_tournament_id TEXT,start_date TEXT,end_date TEXT,payload TEXT)');
 const batch=venues.map(([sourceTournamentId,venueName,address,addressSourceUrl])=>({id:tournamentId(sourceTournamentId),sourceTournamentId,venueName,facts:{address,addressSourceUrl}}));
 const read=()=>db.prepare('SELECT * FROM tournaments').all();
 assert.throws(()=>addressPlan(batch,[]));
 for(const r of batch)db.prepare("INSERT INTO tournaments VALUES(?,'itf',?,'a','b',?)").run(r.id,r.sourceTournamentId,JSON.stringify({venueName:r.venueName,keep:1}));
 const sql=metadataSQL(addressPlan(batch,read()));
 assert.equal(sql.length,2);db.exec(sql[0]);
 assert.equal(metadataSQL(addressPlan(batch,read())).length,1);db.exec(sql[1]);
 assert.equal(verifyMetadata(batch,read()),2);
 assert.equal(metadataSQL(addressPlan(batch,read())).length,0);
 assert.ok(read().every(r=>JSON.parse(r.payload).keep===1));
 const other=read();other[0].payload='{"address":"other"}';assert.throws(()=>addressPlan(batch,other));db.close();
});
