import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {mergeFitpProfileHistory,preserveFitpProfileHistory,mergeFitpRecoveryEvidence,restoreFitpHistoryProfile} from '../lib/fitp-profile-history.mjs';
import {profileSourceText,profileReference,profileArchiveKey} from '../lib/opponent-profile-r2-format.mjs';
import {snapshotFitpEntryPlayers} from '../lib/snapshot-fitp-entry-players.mjs';
const today='2026-12-18',card='123456789',past={competitionId:'KINDER',name:'Master Kinder',startDate:'2026-08-20',endDate:'2026-08-30',entryStatus:'iscritto'};
const payload=tournaments=>JSON.stringify({circuit:'fitp',sourcePlayerId:card,normalizedName:'camilla frigerio',displayName:'Camilla Frigerio',tournaments});
const row=tournaments=>({circuit:'fitp',source_player_id:card,normalized_name:'camilla frigerio',display_name:'Camilla Frigerio',payload:payload(tournaments),updated_at:'2026-12-01T00:00:00Z'});
test('configured TCL and personal Altri players both read the same FITP history',()=>{
 const configured={id:'tcl',name:'TCL',membershipCard:'123456789'};
 const personal={id:'other',name:'Camilla Frigerio',sourceKey:'fitp|987654321',sourceCircuit:'fitp',sourcePlayerId:'987654321',membershipCard:'987654321'};
 const selected=snapshotFitpEntryPlayers([personal],[configured,personal],new Set());
 assert.deepEqual(selected.map(p=>p.id),['other','tcl']);
 assert.equal(selected.find(p=>p.id==='tcl').membershipCard,'123456789');
 assert.equal(selected.find(p=>p.id==='other').sourceKey,personal.sourceKey);
});
test('adding FITP history preserves configured ITF identity and excludes unverifiable cards',()=>{
 const itf={id:'tcl',name:'TCL',sourceCircuit:'itf',sourcePlayerId:'800000001'};
 const selected=snapshotFitpEntryPlayers([itf],[{id:'tcl',name:'TCL',membershipCard:'123456789'},{id:'missing',name:'Missing'}],new Set(['tcl']));
 assert.equal(selected.length,1);assert.equal(selected[0].sourceCircuit,'itf');assert.equal(selected[0].sourcePlayerId,'800000001');assert.equal(selected[0].membershipCard,'123456789');
});
test('a shorter or empty refresh cannot remove a started FITP tournament',()=>{
 assert.deepEqual(mergeFitpProfileHistory([past],[],today),[past]);
 const next={...past,competitionId:'NEXT',startDate:'2026-12-20',endDate:'2026-12-27'};
 assert.equal(mergeFitpProfileHistory([past],[next],today).length,2);
});
test('future registrations can disappear and explicit withdrawals or cancellations are not revived',()=>{
 const future={...past,startDate:'2027-01-01',endDate:'2027-01-02'};
 assert.equal(mergeFitpProfileHistory([future],[],today).length,0);
 for(const status of ['withdrawn','cancelled','excluded']){
  assert.equal(mergeFitpProfileHistory([{...past,status}],[],today).length,0);
  assert.equal(mergeFitpProfileHistory([past],[{...past,status}],today).length,0);
 }
 assert.equal(mergeFitpProfileHistory([{...past,competitionId:'9889A0AE-EAA7-4039-88DE-348B939FEEF9'}],[],today).length,0);
});
test('unknown dates and evidence before coverage do not become fabricated history',()=>{
 for(const extra of [{startDate:''},{endDate:''},{startDate:'2025-01-01',endDate:'2025-01-02'}])assert.equal(mergeFitpProfileHistory([{...past,...extra}],[],today).length,0);
});
test('same tournament is deduplicated and current details own updated dates',()=>{
 const result=mergeFitpProfileHistory([past],[{...past,competitionId:'kinder',name:'Current',startDate:'2026-08-21'}],today);
 assert.equal(result.length,1);assert.equal(result[0].name,'Current');assert.equal(result[0].startDate,'2026-08-21');
});
test('history protection covers generic native profiles, not only configured TCL IDs',async()=>{
 const incoming=[{circuit:'fitp',sourcePlayerId:card,displayName:'Camilla Frigerio',normalizedName:'camilla frigerio',tournaments:[]}];
 const remote=await preserveFitpProfileHistory([row([past])],incoming,{today,archive:{get(){throw Error('Unchanged inline payload needs no R2 read')}}});
 assert.equal(incoming[0].tournaments.length,1);assert.equal(remote[0].payload,row([past]).payload);
});
test('a vanished native profile is retained for historical tournaments only',async()=>{
 const incoming=[];
 await preserveFitpProfileHistory([row([past])],incoming,{today});
 assert.equal(incoming.length,1);assert.equal(incoming[0].sourcePlayerId,card);assert.deepEqual(incoming[0].tournaments,[past]);
});
test('a changed immutable profile is verified and its missing historical tournament restored',async()=>{
 const old=row([past]),text=profileSourceText(old),sha=createHash('sha256').update(text).digest('hex');
 const ref=profileReference(old,sha,Buffer.byteLength(text));let reads=0;
 const archive={get:async key=>{
  assert.equal(key,profileArchiveKey('fitp',card,sha));reads++;
  return {json:async()=>({version:1,table:'opponent_entry_profiles',circuit:'fitp',sourcePlayerId:card,sha256:sha,bytes:Buffer.byteLength(text),encoding:'gzip-base64',encoded:gzipSync(text).toString('base64')})};
 }};
 const incoming=[{circuit:'fitp',sourcePlayerId:card,tournaments:[]}];
 await preserveFitpProfileHistory([{...old,payload:ref}],incoming,{today,archive});
 assert.equal(reads,1);assert.deepEqual(incoming[0].tournaments,[past]);
});
test('unreadable archived evidence fails rather than publishing shortened history',async()=>{
 const old=row([past]),text=profileSourceText(old),sha=createHash('sha256').update(text).digest('hex');
 await assert.rejects(preserveFitpProfileHistory([{...old,payload:profileReference(old,sha,Buffer.byteLength(text))}],[],{today,archive:{get:async()=>null}}),/missing/);
});
test('different membership cards and other circuits are never merged',async()=>{
 const incoming=[{circuit:'fitp',sourcePlayerId:'987654321',tournaments:[]},{circuit:'itf',sourcePlayerId:card,tournaments:[]}];
 await preserveFitpProfileHistory([row([past])],incoming,{today});
 assert.equal(incoming[0].tournaments.length,0);assert.equal(incoming[1].tournaments.length,0);assert.equal(incoming[2].tournaments.length,1);
});
test('native identity mismatch is rejected',async()=>{
 await assert.rejects(preserveFitpProfileHistory([{...row([past]),source_player_id:'987654321'}],[],{today}),/identity/);
});
test('recovery finds old evidence irrespective of object order, while latest explicit withdrawal wins',()=>{
 let state=mergeFitpRecoveryEvidence([],{},[past],'2026-09-01',today);
 state=mergeFitpRecoveryEvidence(state.tournaments,state.times,[{...past,status:'withdrawn'}],'2026-10-01',today);
 state=mergeFitpRecoveryEvidence(state.tournaments,state.times,[past],'2026-09-15',today);
 assert.equal(mergeFitpProfileHistory(state.tournaments,[],today).length,0);
});
test('recovery never overwrites unrelated tournaments with a shorter version',()=>{
 let state=mergeFitpRecoveryEvidence([],{},[past],'2026-09-01',today);
 state=mergeFitpRecoveryEvidence(state.tournaments,state.times,[{...past,competitionId:'BRALLO'}],'2026-10-01',today);
 assert.equal(state.tournaments.length,2);
 assert.throws(()=>mergeFitpRecoveryEvidence([],{},[past],'bad',today),/date/);
});

test('historical recovery publishes verified R2 evidence, restores both lists, and replay writes nothing',async()=>{
 const objects=new Map(),archive={get:async k=>objects.has(k)?{json:async()=>JSON.parse(objects.get(k))}:null,put:async(k,v)=>objects.set(k,v)};
 for(const [card,name,competitionId] of [['123456789','Camilla Frigerio','KINDER'],['987654321','TCL Player','BRALLO']]){
  let current={...row([]),source_player_id:card,display_name:name,payload:JSON.stringify({circuit:'fitp',sourcePlayerId:card,displayName:name,normalizedName:name.toLowerCase(),tournaments:[]})},writes=0;
  const args={card,name,historical:[{...past,competitionId}],archive,today,write:async(r,expected)=>{assert.equal(current.payload,expected);assert.ok(objects.size>0,'evidence must be saved before D1');current=r;writes++;},readback:async()=>current};
  const result=await restoreFitpHistoryProfile({...args,current});assert.equal(result.additions.length,1);assert.equal(writes,1);
  const replay=await restoreFitpHistoryProfile({...args,current});assert.equal(replay.additions.length,0);assert.equal(writes,1);
 }
});
test('recovery stops on unverified evidence and a concurrent D1 change is never overwritten',async()=>{
 let writes=0,current=row([]);
 const archive={get:async()=>null,put:async()=>{}};
 await assert.rejects(restoreFitpHistoryProfile({card,name:'Camilla Frigerio',current,historical:[past],archive,today,write:async()=>{writes++;},readback:async()=>current}),/readback_missing/);
 assert.equal(writes,0);
 const objects=new Map(),valid={get:async k=>objects.has(k)?{json:async()=>JSON.parse(objects.get(k))}:null,put:async(k,v)=>objects.set(k,v)};
 await assert.rejects(restoreFitpHistoryProfile({card,name:'Camilla Frigerio',current,historical:[past],archive:valid,today,write:async()=>{},readback:async()=>current}),/concurrent_update/);
});
