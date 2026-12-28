import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
function context(){const c={circuit:()=> 'tennis-europe',agendaKey:m=>m.id};vm.createContext(c);vm.runInContext(source.slice(source.indexOf('function mergeAgenda('),source.indexOf('function clearDemographicFilters(')),c);return c;}
test('partial refreshed doubles arrays retain known numeric TE rankings by identity and original publication dates',()=>{
 const c=context(),old={id:'M',playerName:'Self',playerTeRanking:100,playerTeRankingDate:'2026-06-01',opponentOptions:['A','B'],opponentSourceIds:['a','b'],opponentTeRankings:[200,300],opponentTeRankingDates:['2026-06-01','2026-06-01']};
 const fresh={id:'M',playerName:'Self',playerTeRanking:null,playerTeRankingDate:'2026-12-01',opponentOptions:['B','A'],opponentSourceIds:['b','a'],opponentTeRankings:[null,null],opponentTeRankingDates:['2026-12-01','2026-12-01']};
 const row=c.mergeKnownMatches([old],[fresh])[0];assert.equal(row.playerTeRanking,100);assert.equal(row.playerTeRankingDate,'2026-06-01');assert.deepEqual(Array.from(row.opponentTeRankings),[300,200]);assert.deepEqual(Array.from(row.opponentTeRankingDates),['2026-06-01','2026-06-01']);
});
test('a replacement opponent cannot inherit old cached ranking and a genuinely new rank wins',()=>{
 const c=context(),old={id:'M',playerName:'Self',opponentOptions:['A'],opponentSourceIds:['a'],opponentTeRankings:[200]};
 const fresh={id:'M',playerName:'Self',opponentOptions:['C'],opponentSourceIds:['c'],opponentTeRankings:[null]};
 assert.deepEqual(Array.from(c.mergeKnownMatches([old],[fresh])[0].opponentTeRankings),[null]);
 assert.deepEqual(Array.from(c.mergeKnownMatches([old],[{...old,opponentTeRankings:[123]}])[0].opponentTeRankings),[123]);
});
test('opponent-page historical participants retain known rankings across reordered partial refreshes; current header absence remains authoritative',()=>{
 const c={circuit:()=> 'tennis-europe'};vm.createContext(c);vm.runInContext(source.slice(source.indexOf('function reconcileEuropeDoublesCopies('),source.indexOf('function mergeKnownMatches('))+source.slice(source.indexOf('function mergeOpponentHistory('),source.indexOf('function opponentHistoryEpoch(')),c);
 const previous={profile:{ranking:10},tournaments:[{circuit:'tennis-europe',competitionId:'T',matches:[{matchId:'M',opponents:[{name:'A',profileId:'a',ranking:200,rankingDate:'2026-06-01',rankingCategory:'B14'},{name:'B',profileId:'b',ranking:300,rankingDate:'2026-06-01'}]}]}]};
 const next={profile:{ranking:null},tournaments:[{circuit:'tennis-europe',competitionId:'T',matches:[{matchId:'M',opponents:[{name:'B',profileId:'b',ranking:null},{name:'A',profileId:'a',ranking:null}]}]}]};
 const merged=c.mergeOpponentHistory(previous,next);assert.equal(merged.profile.ranking,null);assert.deepEqual(Array.from(merged.tournaments[0].matches[0].opponents,p=>p.ranking),[300,200]);assert.equal(merged.tournaments[0].matches[0].opponents[1].rankingDate,'2026-06-01');
});
