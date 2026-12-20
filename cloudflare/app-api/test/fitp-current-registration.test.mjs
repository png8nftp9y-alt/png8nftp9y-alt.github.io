import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedFitpCurrentRegistration} from '../lib/fitp-current-registration.mjs';
import {retainedFitpTournament,mergeFitpProfileHistory,restoreFitpHistoryProfile,preserveFitpProfileHistory} from '../lib/fitp-profile-history.mjs';
import {desiredBucketHashes,entryBucket,bucketKey} from '../lib/opponent-entry-buckets.mjs';
import {createHash} from 'node:crypto';
const id='A4B13AF8-5F76-4ACE-8706-5FB6424BE986',card='6175391929',today='2026-12-20';
const tour={competitionId:id,name:'Albavilla',startDate:'2026-12-18',endDate:'2026-12-20',entryStatus:'iscritto'};
const detail={CompetitionUid:id,From:'2026-12-18',To:'2026-12-20',Tournaments:[{NumberOfParticipants:1,Participants:[{MembershipCard:'9999999999',Name:'Other'}]}]};
test('Gelli absent from verified complete Albavilla lists is not currently registered',()=>{
 const check=verifiedFitpCurrentRegistration(detail,id,new Set([card]),'2026-12-20T03:00:00Z');
 assert.deepEqual(check.presentCards,[]);assert.deepEqual(check.checkedCards,[card]);assert.equal(check.status,'verified');
});
test('partial, unavailable or wrong-event lists cannot prove a cancellation',()=>{
 assert.throws(()=>verifiedFitpCurrentRegistration({...detail,Tournaments:[{NumberOfParticipants:20,Participants:[]}]},id,new Set([card]),'2026-12-20'),/incomplete/);
 assert.throws(()=>verifiedFitpCurrentRegistration({...detail,Tournaments:[]},id,new Set([card]),'2026-12-20'),/scope/);
 assert.throws(()=>verifiedFitpCurrentRegistration(detail,'OTHER',new Set([card]),'2026-12-20'),/invalid/);
});
test('a started tournament is not recoverable history before its end date',()=>{
 assert.equal(retainedFitpTournament(tour,today),false);assert.equal(retainedFitpTournament(tour,'2026-12-21'),true);
 assert.deepEqual(mergeFitpProfileHistory([tour],[],today),[]);
});
test('a verified withdrawal is saved and older archived registration cannot revive it',async()=>{
 const objects=new Map(),archive={get:async k=>objects.has(k)?{json:async()=>JSON.parse(objects.get(k))}:null,put:async(k,v)=>objects.set(k,v)};
 let current={circuit:'fitp',source_player_id:card,normalized_name:'daniele gelli',display_name:'Daniele Gelli',payload:JSON.stringify({circuit:'fitp',sourcePlayerId:card,normalizedName:'daniele gelli',displayName:'Daniele Gelli',tournaments:[tour]}),updated_at:'2026-12-18'},writes=0;
 const check=verifiedFitpCurrentRegistration(detail,id,new Set([card]),'2026-12-20T03:00:00Z');
 const result=await restoreFitpHistoryProfile({card,name:'Daniele Gelli',historical:[tour],current,archive,today,currentChecks:{[id]:check},write:async(r,expected)=>{assert.equal(current.payload,expected);current=r;writes++;},readback:async()=>current});
 assert.equal(result.tournaments.length,0);assert.equal(result.withdrawals.length,1);assert.equal(writes,1);
 const incoming=[{circuit:'fitp',sourcePlayerId:card,normalizedName:'daniele gelli',displayName:'Daniele Gelli',tournaments:[tour]}];
 await preserveFitpProfileHistory([current],incoming,{archive,today:'2026-12-21',fitpSnapshotTimes:{[id]:'2026-12-17T00:00:00Z'}});
 assert.deepEqual(incoming[0].tournaments,[]);assert.equal(incoming[0].withdrawnTournaments.length,1);
 const reentered=[{circuit:'fitp',sourcePlayerId:card,tournaments:[tour]}];
 await preserveFitpProfileHistory([current],reentered,{archive,today:'2026-12-21',fitpSnapshotTimes:{[id]:'2026-12-20T04:00:00Z'}});
 assert.equal(reentered[0].tournaments.length,1);
 const returned=verifiedFitpCurrentRegistration({...detail,Tournaments:[{NumberOfParticipants:1,Participants:[{MembershipCard:card}]}]},id,new Set([card]),'2026-12-20T04:00:00Z');
 const reentry=await restoreFitpHistoryProfile({card,name:'Daniele Gelli',current,archive,today,currentChecks:{[id]:returned},write:async r=>{current=r;},readback:async()=>current});
 assert.equal(reentry.tournaments.length,1);assert.equal(reentry.withdrawals.length,0);
});
test('repair invalidates only FITP comparison buckets so unchanged source hashes cannot hide the correction',()=>{
 for(const circuit of ['fitp','itf']){
  const row={circuit,sourcePlayerId:card,tournaments:[]},bucket=entryBucket(card);
  const prior=createHash('sha256').update(JSON.stringify({version:1,rows:[row],aliases:[]})).digest('hex');
  const next=desiredBucketHashes([row]).get(bucketKey(circuit,bucket));
  if(circuit==='fitp')assert.notEqual(next,prior);else assert.equal(next,prior);
 }
});
