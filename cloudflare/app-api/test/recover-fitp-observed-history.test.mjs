import test from 'node:test';
import assert from 'node:assert/strict';
import {restoreFitpHistoryProfile} from '../lib/fitp-profile-history.mjs';
const today='2026-12-18',card='123456789',name='Camilla Frigerio';
const past={competitionId:'KINDER',name:'Master Kinder',startDate:'2026-08-20',endDate:'2026-08-30'};
function fixture(){const objects=new Map();let saved,writes=0;return{
 archive:{get:async k=>objects.has(k)?{json:async()=>JSON.parse(objects.get(k))}:null,put:async(k,v)=>objects.set(k,v)},
 write:async(row,expected)=>{assert.equal(saved?.payload||'',expected);assert.ok(objects.size);saved=row;writes++;},
 readback:async()=>saved,saved:()=>saved,writes:()=>writes
 };}
test('D1_TEST_INITIAL_IMPORT: verified card gets missing historical profile after R2 proof',async()=>{
 const f=fixture();const r=await restoreFitpHistoryProfile({...f,card,name,today,historical:[past]});
 assert.equal(r.additions.length,1);assert.equal(f.writes(),1);
});
test('D1_TEST_IDENTICAL_ZERO_WRITES: recovery replay does not rewrite a restored profile',async()=>{
 const f=fixture();await restoreFitpHistoryProfile({...f,card,name,today,historical:[past]});
 const r=await restoreFitpHistoryProfile({...f,card,name,today,historical:[past],current:f.saved()});
 assert.equal(r.additions.length,0);assert.equal(f.writes(),1);
});
test('D1_TEST_REAL_DELTAS_ONLY: new historical tournament adds only the verified missing association',async()=>{
 const f=fixture();await restoreFitpHistoryProfile({...f,card,name,today,historical:[past]});
 const r=await restoreFitpHistoryProfile({...f,card,name,today,historical:[past,{...past,competitionId:'BRALLO'}],current:f.saved()});
 assert.equal(r.tournaments.length,2);assert.equal(r.additions.length,1);assert.equal(r.additions[0].competitionId,'BRALLO');assert.equal(f.writes(),2);
});
test('D1_TEST_INCOMPLETE_SOURCE_GUARD: missing archived readback prevents any D1 write',async()=>{
 const f=fixture();f.archive.get=async()=>null;
 await assert.rejects(restoreFitpHistoryProfile({...f,card,name,today,historical:[past]}),/readback_missing/);
 assert.equal(f.writes(),0);
});
