import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifiedItfAuditRows} from '../lib/itf-audit-reference-rows.mjs';
import {profileSourceText,profileReference} from '../lib/opponent-profile-r2-format.mjs';
import {missingItfDrawPresences} from '../../../src/v3/itf-draw-presence-registry.mjs';

const tournament={competitionId:'J-TEST',drawConfirmed:true,historyEvidence:'acquired_itf_draw_presence',entryStatus:'official_draw'};
const person={circuit:'itf',sourcePlayerId:'800123456',normalizedName:'test player',displayName:'Test Player',tournaments:[tournament]};
function stored(p=person){
 const row={circuit:p.circuit,source_player_id:p.sourcePlayerId,normalized_name:p.normalizedName,display_name:p.displayName,payload:JSON.stringify(p),updated_at:'2026-12-11'};
 const text=profileSourceText(row);
 return {...row,payload:profileReference(row,createHash('sha256').update(text).digest('hex'),Buffer.byteLength(text))};
}
const expected=[{id:person.sourcePlayerId,tournament}];
test('all unchanged ITF versions preserve full presence audit without R2 reads',async()=>{
 const result=await verifiedItfAuditRows([stored()],[person],{archive:{get(){throw Error('unexpected_R2_read')}}});
 assert.equal(result.metrics.identical,1);
 assert.deepEqual(missingItfDrawPresences(expected,result.rows),[]);
 assert.equal(missingItfDrawPresences([...expected,{id:'800999999',tournament}],result.rows).length,1);
});
test('changed or unavailable prepared source falls back to R2 and fails on unreadable object',async()=>{
 for(const source of [[],[{...person,tournaments:[]}]]){
  let reads=0;
  await assert.rejects(verifiedItfAuditRows([stored()],source,{archive:{async get(){reads++;throw Error('unreadable_R2')}}}),/unreadable_R2/);
  assert.equal(reads,1);
 }
});
test('matching version without required draw evidence still fails presence audit',async()=>{
 const absent={...person,tournaments:[]};
 const result=await verifiedItfAuditRows([stored(absent)],[absent]);
 assert.equal(missingItfDrawPresences(expected,result.rows).length,1);
 await assert.rejects(verifiedItfAuditRows([{...stored(),source_player_id:'800000000'}],[person]),/identity/);
});
