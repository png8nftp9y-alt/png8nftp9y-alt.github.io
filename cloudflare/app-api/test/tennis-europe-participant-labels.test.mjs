import test from 'node:test';
import assert from 'node:assert/strict';
import {historyFromSources} from '../lib/personal-tennis-europe-history.mjs';
import {nativeTennisEuropeLabels} from '../lib/tennis-europe-participant-labels.mjs';
const people=[{id:'self',name:'Mario Rossi',seed:4,entryType:'Q'},{id:'partner',name:'Andrea Verdi',seed:4,entryType:'Q'},{id:'opp1',name:'Luigi Bianchi',seed:2,entryType:'WC'},{id:'opp2',name:'Marco Neri',seed:2,entryType:'LL'}];
const participants=people.map((p,i)=>({match_id:'M',participant_key:p.id,source_player_id:p.id,display_name:p.name,normalized_name:p.name.toLowerCase(),team_index:i<2?0:1,nationality:'ITA',payload:JSON.stringify(p)}));
test('real native-history assembler retains serialized doubles seeds and entry types for every participant',()=>{
 const raw={event:'BD14',players:people,playerTeRanking:100,partnerTeRankings:[200],opponentTeRankings:[300,400]};
 const sources=[{match_id:'M',tournament_id:'T',played_date:'2026-12-10',match_payload:JSON.stringify(raw),tournament_payload:JSON.stringify({name:'Test'}),history_participants:JSON.stringify(participants)}];
 const history=historyFromSources({id:'owner',name:'Mario Rossi'},'tennis-europe','self',new Set(),sources),m=history.matches[0];
 assert.equal(m.playerSeed,4);assert.equal(m.playerEntryType,'Q');assert.deepEqual(m.partnerSeeds,[4]);assert.deepEqual(m.partnerEntryTypes,['Q']);assert.deepEqual(m.opponentSeeds,[2,2]);assert.deepEqual(m.opponentEntryTypes,['WC','LL']);
 assert.equal(m.playerTeRanking,100);assert.deepEqual(m.partnerTeRankings,[200]);assert.deepEqual(m.opponentTeRankings,[300,400]);
});
test('a main draw Q never borrows a qualifying seed; empty labels never create ranking fields',()=>{
 const q=nativeTennisEuropeLabels({players:[{...people[0],seed:3,entryType:''}]},participants[0],[],[]);
 const main=nativeTennisEuropeLabels({players:[{...people[0],seed:null,entryType:'Q'}]},participants[0],[],[]);
 assert.equal(q.playerSeed,3);assert.equal(main.playerSeed,null);assert.equal(main.playerEntryType,'Q');assert(!Object.keys(main).some(k=>/Ranking/.test(k)));
});
test('relational participants supply labels even when a compact match payload omits players',()=>{
 const m=nativeTennisEuropeLabels({},participants[0],[participants[1]],participants.slice(2));
 assert.equal(m.playerSeed,4);assert.equal(m.playerEntryType,'Q');assert.deepEqual(m.opponentEntryTypes,['WC','LL']);
});

import {mergeTennisEuropeProjection} from '../lib/tennis-europe-participant-labels.mjs';
test('partial native refresh retains every known ranking and independent label by identity, including reordered doubles opponents',()=>{
 const prior={circuit:'tennis-europe',playerName:'Mario Rossi',playerTeRanking:100,playerSeed:4,playerEntryType:'Q',partner:'Andrea Verdi',partnerSourceIds:['partner'],partnerTeRankings:[200],partnerSeeds:[4],partnerEntryTypes:['Q'],opponentOptions:['Luigi Bianchi','Marco Neri'],opponentSourceIds:['opp1','opp2'],opponentTeRankings:[300,400],opponentSeeds:[2,2],opponentEntryTypes:['WC','LL']};
 const row=mergeTennisEuropeProjection(prior,{circuit:'tennis-europe',playerName:'Mario Rossi',playerTeRanking:null,playerSeed:null,playerEntryType:'',partner:'Andrea Verdi',partnerSourceIds:['partner'],partnerTeRankings:[],partnerSeeds:[null],partnerEntryTypes:[''],opponentOptions:['Marco Neri','Luigi Bianchi'],opponentSourceIds:['opp2','opp1'],opponentTeRankings:[],opponentSeeds:[null,null],opponentEntryTypes:['','']});
 assert.equal(row.playerTeRanking,100);assert.equal(row.playerSeed,4);assert.equal(row.playerEntryType,'Q');assert.deepEqual(row.partnerTeRankings,[200]);assert.deepEqual(row.opponentTeRankings,[400,300]);assert.deepEqual(row.opponentEntryTypes,['LL','WC']);
});
test('replacement opponent cannot inherit old ranking or labels from the same array index',()=>{
 const prior={circuit:'tennis-europe',opponentOptions:['Old Player'],opponentSourceIds:['old'],opponentTeRankings:[99],opponentSeeds:[4]};
 const m=mergeTennisEuropeProjection(prior,{circuit:'tennis-europe',opponentOptions:['New Player'],opponentSourceIds:['new']});
 assert.deepEqual(m.opponentTeRankings,[]);assert.deepEqual(m.opponentSeeds,[]);
});
