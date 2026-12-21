import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
const context={circuit:m=>m.circuit};vm.createContext(context);
vm.runInContext(source.slice(source.indexOf('function agendaKey('),source.indexOf('function clearDemographicFilters(')),context);
const pair=(day,native,draw='b-s-m-ko',competition='J-J30-NCA-2026-005')=>{
 const base={circuit:'itf',source:'itf_oop',playerId:'observed',competitionId:competition,date:`2026-12-${day}`,playerName:'Evan Palumbo',opponent:'Opponent',round:'R1',score:'6-2 6-1'};
 return [{...base,matchId:`match_itf_${competition.toLowerCase()}_${draw}_${native}`,phase:'draw',drawId:draw,playerItfRanking:123}, {...base,matchId:`match_itf_oop_${competition.toLowerCase()}_${native}`,phase:'oop',time:'10:00'}];
};
const cases=[['10','1183807584','b-s-m-ko','J-J30-NCA-2026-001'],['10','1183807582','b-s-m-ko','J-J30-NCA-2026-001'],['10','2124603799','b-d-m-ko','J-J30-NCA-2026-001'],['10','2124603802','b-d-m-ko','J-J30-NCA-2026-001'],['12','1183810251','b-s-q-ko'],['14','1183810181','b-s-m-ko'],['14','1183810193','b-s-m-ko'],['15','1183810186','b-s-m-ko'],['15','2124605288','b-d-m-ko'],['15','2124605282','b-d-m-ko']];
for(const c of cases)test(`reported ${c[0]} December native match ${c[1]} prefers OOP in both source orders`,()=>{
 const [draw,oop]=pair(...c);for(const input of [[draw,oop],[oop,draw]]){
  const before=JSON.stringify(input),out=context.mergeAgenda([],input);
  assert.equal(out.length,1);assert.equal(out[0].matchId,oop.matchId);assert.equal(out[0].time,'10:00');assert.equal(out[0].playerItfRanking,123);assert.equal(JSON.stringify(input),before);
 }
});
test('all four reported days retain every distinct official match',()=>{
 const all=cases.flatMap(c=>pair(...c)),out=context.mergeAgenda([],all);
 assert.equal(out.length,10);assert.deepEqual(['10','12','14','15'].map(d=>out.filter(m=>m.date.endsWith(d)).length),[4,1,2,3]);
});
test('different player, tournament, date and official match remain separate; manual rows are preserved',()=>{
 const [draw,oop]=pair('15','1183810186');
 for(const change of [{playerId:'another'},{date:'2026-12-14'},{competitionId:'J-J30-OTHER-2026-001'},{matchId:oop.matchId.replace('1183810186','1183810187')},{manual:true},{manualEvent:true},{agendaOnly:true}])assert.equal(context.mergeAgenda([],[draw,{...oop,...change}]).length,2,JSON.stringify(change));
 assert.equal(context.mergeAgenda([],[draw]).length,1);
 assert.equal(context.mergeAgenda([],[{...draw,matchId:'opaque-one'},{...oop,matchId:'opaque-two'}]).length,2);
});
test('OOP owns result and ranking when present, preserving distinct monitored doubles players',()=>{
 const [draw,oop]=pair('15','2124605288','b-d-m-ko');
 const out=context.mergeAgenda([],[draw,{...oop,score:'W/O',playerItfRanking:99},{...oop,playerId:'partner'}]);
 assert.equal(out.length,2);assert.equal(out[0].score,'W/O');assert.equal(out[0].playerItfRanking,99);
});
Object.assign(context,{agendaCourtMatchNumber:()=>0,matchMeta:()=>({isDouble:false}),agendaTeamNames:()=>[]});
vm.runInContext(source.slice(source.indexOf('function sameAgendaMatch('),source.indexOf('function agendaMatchRows(')),context);
test('shared player matches and Agenda projections both deduplicate the real native pairs',()=>{
 const rows=cases.flatMap(c=>pair(...c));const out=context.normalizeMatchProjection({matches:rows,agenda:rows,results:[]});
 assert.equal(out.matches.length,10);assert.equal(out.agenda.length,10);
});
test('player history renderer receives one row per official match',()=>{
 const local={...context,groupedMatchSections:matches=>matches,matchHistoryRowHtml(){},matchMeta:()=>({isDouble:false}),doublesPartnerGroupKey:()=>''};vm.createContext(local);
 vm.runInContext(source.slice(source.indexOf('function matchHistorySectionsHtml('),source.indexOf('function tournamentOfficialUrl(')),local);
 const rows=cases.flatMap(c=>pair(...c));assert.equal(local.matchHistorySectionsHtml(rows).length,10);
});
