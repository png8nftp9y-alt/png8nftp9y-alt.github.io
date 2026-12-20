import test from 'node:test';
import assert from 'node:assert/strict';
import {officialFitpHistoricalPresences,historicalFitpAuditTargets,historicalFitpParticipants,completeHistoricalFitpLists,migrateHistoricalFitpChecks} from '../lib/fitp-official-history.mjs';
import {reuseStartedFitpSnapshot} from '../../../src/v3/fitp-history-continuity.mjs';
import fs from 'node:fs';
const id='FBC44DC9-348A-4005-B8F9-54721F7EFA03',card='9247230355',checkedAt='2026-12-19T10:00:00Z';
const detail={CompetitionUid:id,Description:'Master finale Kinder',From:'2026-08-19T00:00:00Z',To:'2026-08-27T00:00:00Z',Tournaments:[{TournamentDescription:'Singolare Femminile Under 9',Participants:[{MembershipCard:card,Name:'CAMILLA',Surname:'FRIGERIO'}]}]};
test('official Brallo shape permits a null zero-player category and double pairs without losing other associations',()=>{
 const d={...detail,Tournaments:[{TournamentDescription:'Singolare',NumberOfParticipants:1,Participants:[{MembershipCard:card}]},{TournamentDescription:'Doppio',NumberOfParticipants:1,Participants:[{MembershipCard:card},{MembershipCard:'another'}]},{TournamentDescription:'Doppio Femminile Under 13',NumberOfParticipants:0,Participants:null}]};
 const rows=officialFitpHistoricalPresences(d,id,new Set([card]),checkedAt);assert.equal(rows.length,1);assert.equal(rows[0].tournament.draws.length,2);assert.equal(completeHistoricalFitpLists(d),true);
 for(const count of [1,undefined,null])assert.throws(()=>historicalFitpParticipants({NumberOfParticipants:count,Participants:null}),/not_available/);
 assert.throws(()=>historicalFitpParticipants({NumberOfParticipants:3,Participants:[{}]}),/not_available/);
});
test('checkpoint migration retries parser failures only once and preserves every verified tournament',()=>{
 const state={officialChecks:{ok:{status:'verified'},unavailable:{status:'officially_unavailable'},zero:{status:'unresolved',attempts:3,reason:'fitp_official_history_participants_not_available'},invalid:{status:'unresolved',attempts:3,reason:'fitp_participant_response_invalid'},http:{status:'unresolved',attempts:3,reason:'official_http_500'}}};
 assert.equal(migrateHistoricalFitpChecks(state),2);assert(state.officialChecks.ok);assert(state.officialChecks.unavailable);assert(state.officialChecks.http);assert.equal(state.officialChecks.zero,undefined);assert.equal(migrateHistoricalFitpChecks(state),0);
});
test('historical audit covers the entire catalog, including tournaments with no previous player relation',()=>{
 const rows=historicalFitpAuditTargets({coverageFrom:'2025-12-18',tournaments:[{competitionId:'UNSEEN',endDate:'2026-01-01'},{competitionId:'BRALLO',endDate:'2026-08-01'},{competitionId:'FUTURE',endDate:'2027-01-01'},{competitionId:'TEAM',name:'GARE A SQUADRE',endDate:'2026-02-01'}]},'2026-12-20',new Set(['BRALLO']));
 assert.deepEqual(rows.map(t=>t.competitionId),['BRALLO','UNSEEN']);
});
test('real Master Kinder registration shape restores Camilla by her exact card',()=>{
 const rows=officialFitpHistoricalPresences(detail,id,new Set([card]),checkedAt);
 assert.equal(rows.length,1);assert.equal(rows[0].card,card);assert.equal(rows[0].tournament.competitionId,id);assert.equal(rows[0].tournament.startDate,'2026-08-19');assert.equal(rows[0].tournament.confirmationSource,'official_puc_detail_membership_card');
 assert.deepEqual(rows[0].tournament.draws,['Singolare Femminile Under 9']);
});
test('a same-name player with another card is not recovered',()=>assert.equal(officialFitpHistoricalPresences(detail,id,new Set(['1111111111']),checkedAt).length,0));
test('multiple categories create one player-tournament association',()=>{
 const rows=officialFitpHistoricalPresences({...detail,Tournaments:[...detail.Tournaments,{...detail.Tournaments[0],TournamentDescription:'Doppio'}]},id,new Set([card]),checkedAt);
 assert.equal(rows.length,1);assert.equal(rows[0].tournament.draws.length,2);
});
test('wrong tournament, missing lists and future dates are not fabricated evidence',()=>{
 assert.throws(()=>officialFitpHistoricalPresences(detail,'OTHER',new Set([card]),checkedAt),/invalid/);
 assert.throws(()=>officialFitpHistoricalPresences({...detail,Tournaments:[{}]},id,new Set([card]),checkedAt),/not_available/);
 assert.throws(()=>officialFitpHistoricalPresences({...detail,From:'2027-01-01'},id,new Set([card]),checkedAt),/date/);
 assert.deepEqual(officialFitpHistoricalPresences({...detail,Status:'Annullato'},id,new Set([card]),checkedAt),[]);
});
test('legacy empty historical snapshots are refreshed once and genuine checked empty lists can be reused',()=>{
 const t={startDate:'2026-08-19',endDate:'2026-08-27'},empty={participants:[]};
 assert.equal(reuseStartedFitpSnapshot(t,empty,'2026-12-19'),false);
 assert.equal(reuseStartedFitpSnapshot(t,{...empty,participantListsVersion:1},'2026-12-19'),true);
 assert.equal(reuseStartedFitpSnapshot(t,{participants:[{membershipCard:card}]},'2026-12-19'),true);
});
test('ongoing empty lists remain refreshable even if checked previously',()=>{
 assert.equal(reuseStartedFitpSnapshot({startDate:'2026-12-18',endDate:'2026-12-20'},{participants:[],participantListsVersion:1},'2026-12-19'),false);
});
test('captured official proof includes Camilla and the exact Master Kinder native association',()=>{
 const proof=JSON.parse(fs.readFileSync(new URL('../../../history/fitp-verified-participant-recovery.json',import.meta.url)));
 assert.equal(proof.source,'official_puc_detail_membership_card');
 const entry=proof.entries.find(e=>e.card===card);
 assert.ok(entry);assert.equal(entry.tournament.competitionId,id);assert.equal(entry.tournament.confirmationSource,proof.source);
 assert.ok(proof.entries.length>1,'the capture covers all selected observed participants, not only one hardcoded player');
});
