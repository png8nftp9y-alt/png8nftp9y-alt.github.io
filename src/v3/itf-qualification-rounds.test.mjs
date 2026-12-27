import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import * as display from './itf-match-display.mjs';
import {parseOopDay} from './itf-oop-source.mjs';
import {mergeItfOopMatches} from '../../cloudflare/app-api/lib/itf-oop.mjs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
const lib=readFileSync(new URL('./itf-match-display.mjs',import.meta.url),'utf8');
const section=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
function view(matches=[]){
 const c=vm.createContext({readableText:x=>String(x??''),state:{data:{matches}},circuit:m=>m.circuit||'itf'});
 vm.runInContext(section('// ITF_MATCH_DISPLAY_START\n','// ITF_MATCH_DISPLAY_END')+
 section('function agendaGenderClass(','function agendaGenderLabel(')+
 section('function fullMatchRoundLabel(','function opponentTournamentDateLabel('),c);
 return c;
}
test('browser and shared module use identical ITF helpers',()=>{
 assert.equal(section('// ITF_MATCH_DISPLAY_START\n','// ITF_MATCH_DISPLAY_END').split('\n').slice(1).join('\n'),lib.replace(/^export /gm,''));
});
test('ITF event labels are boys and girls, for source codes and human labels',()=>{
 const c=view();
 for(const [event,expected] of [['B-S-Q-KO','BS'],['B-D-M-KO','BD'],['G-S-M-KO','GS'],['G-D-M-KO','GD'],['Men Singles','BS'],['Women Doubles','GD'],['Boys Singles','BS'],['Girls Doubles','GD']]){
  assert.equal(c.agendaEventCode({circuit:'itf',event}),expected);
  assert.equal(c.agendaGenderClass({circuit:'itf',event}),expected[0]==='G'?'girls':'boys');
 }
 assert.equal(c.agendaEventCode({circuit:'tennis-europe',event:'GS14'}),'GS14');
});
// All source-acquired qualifying quarter-final matches from the pinned universal
// archive. The archive has no match day; the Managua cohort starts 14 December.
const acquired=[{"competitionId":"J-J100-LAT-2026-004","sourceMatchId":"1183805494","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J100-LAT-2026-004","sourceMatchId":"1183805495","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J100-LAT-2026-004","sourceMatchId":"1183805496","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J100-LAT-2026-004","sourceMatchId":"1183805497","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J100-LAT-2026-004","sourceMatchId":"1183805561","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":2},{"competitionId":"J-J100-LAT-2026-004","sourceMatchId":"1183805562","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":2},{"competitionId":"J-J100-LAT-2026-004","sourceMatchId":"1183805563","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":2},{"competitionId":"J-J100-LAT-2026-004","sourceMatchId":"1183805564","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":2},{"competitionId":"J-J30-NCA-2026-005","sourceMatchId":"1183810252","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-NCA-2026-005","sourceMatchId":"1183810253","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-NCA-2026-005","sourceMatchId":"1183810254","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-NCA-2026-005","sourceMatchId":"1183810255","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-PAR-2026-003","sourceMatchId":"1183799885","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-PAR-2026-003","sourceMatchId":"1183799886","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-PAR-2026-003","sourceMatchId":"1183799887","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-PAR-2026-003","sourceMatchId":"1183799888","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-PAR-2026-003","sourceMatchId":"1183799944","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-PAR-2026-003","sourceMatchId":"1183799945","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-PAR-2026-003","sourceMatchId":"1183799946","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-PAR-2026-003","sourceMatchId":"1183799947","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-REU-2026-001","sourceMatchId":"1183805376","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-REU-2026-001","sourceMatchId":"1183805377","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-REU-2026-001","sourceMatchId":"1183805378","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J30-REU-2026-001","sourceMatchId":"1183805379","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-ROU-2026-003","sourceMatchId":"1183801353","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-ROU-2026-003","sourceMatchId":"1183801354","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-ROU-2026-003","sourceMatchId":"1183801355","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-ROU-2026-003","sourceMatchId":"1183801356","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-ROU-2026-003","sourceMatchId":"1183801412","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-ROU-2026-003","sourceMatchId":"1183801413","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-ROU-2026-003","sourceMatchId":"1183801414","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-ROU-2026-003","sourceMatchId":"1183801415","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-TPE-2026-002","sourceMatchId":"1183800252","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-TPE-2026-002","sourceMatchId":"1183800253","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-TPE-2026-002","sourceMatchId":"1183800254","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-TPE-2026-002","sourceMatchId":"1183800255","event":"B-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-TPE-2026-002","sourceMatchId":"1183800311","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-TPE-2026-002","sourceMatchId":"1183800312","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-TPE-2026-002","sourceMatchId":"1183800313","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":3},{"competitionId":"J-J60-TPE-2026-002","sourceMatchId":"1183800314","event":"G-S-Q-KO","round":"Quarter-finals","roundNumber":3}];
test('all 40 native qualifying quarter-finals retain their exact ordinal, even in old OOP rows without a phase or round number',()=>{
 const c=view();
 for(const {competitionId,sourceMatchId,event,round,roundNumber} of acquired){
  const raw={circuit:'itf',competitionId,sourceMatchId,event,round,roundNumber};
  const old={circuit:'itf',competitionId,sourceMatchId,event:event.startsWith('B')?'Boys Singles':'Girls Singles',round:'Quarter final'};
  for(const row of [raw,old]){
   assert.equal(c.agendaRoundCode(row),'SQ'+roundNumber);
   assert.equal(c.fullMatchRoundLabel(row),'Qualification round '+roundNumber);
  }
 }
 assert.equal(acquired.filter(x=>x.roundNumber===3).length,36);
 assert.equal(acquired.filter(x=>x.roundNumber===2).length,4);
});
test('unseen qualifying roundNumber is honored, main draw QF and qualified entries are unchanged',()=>{
 const c=view();
 for(const n of [2,3,4]){
  const m={circuit:'itf',event:'B-S-Q-KO',round:'Quarter-finals',roundNumber:n};
  assert.equal(c.agendaRoundCode(m),'SQ'+n);
  assert.equal(c.fullMatchRoundLabel(m),'Qualification round '+n);
 }
 for(const m of [{circuit:'itf',event:'B-S-M-KO',round:'Quarter final',roundNumber:3,playerEntryType:'Q'},{circuit:'itf',event:'Girls Singles',round:'Quarter final',roundNumber:3,eventClassificationCode:'M'}]){
  assert.equal(c.agendaRoundCode(m),'QF');assert.equal(c.fullMatchRoundLabel(m),'Quarter final');
 }
 assert.equal(c.agendaRoundCode({circuit:'itf',event:'Boys Singles',round:'Quarter final',roundName:'Third Round',eventClassificationCode:'Q'}),'SQ3');
 assert.equal(c.agendaRoundCode({circuit:'itf',event:'B-S-M-KO',round:'Round of 16',roundNumber:1}),'R16');
});
test('same tournament and qualifying event context supports the observed Q1 Q2 QF sequence, never another draw',()=>{
 const m={circuit:'itf',competitionId:'J-NEW-2026-001',event:'Girls Singles',eventClassificationCode:'Q',round:'Quarter final',date:'2026-12-13'};
 const prior=[{...m,round:'First Round'},{...m,round:'Second Round'}];
 const c=view(prior);assert.equal(c.agendaRoundCode(m),'SQ3');assert.equal(c.fullMatchRoundLabel(m,prior),'Qualification round 3');
 assert.equal(view([{...prior[0],competitionId:'J-OTHER-2026-001'},prior[1]]).agendaRoundCode(m),'Q');
 assert.equal(view([prior[0],{...prior[1],event:'Boys Singles'}]).agendaRoundCode(m),'Q');
 assert.equal(view([prior[0],{...prior[1],eventClassificationCode:'M'}]).agendaRoundCode(m),'Q');
});
test('exact native draw identity survives the OOP label and an absent OOP ordinal',()=>{
 const competitionId='J-J30-NEW-2026-001',sourceMatchId='23456789',id='match_itf_j-j30-new-2026-001_g-s-q-ko_23456789';
 const old={id,matchId:id,circuit:'itf',playerId:'fixture',competitionId,sourceMatchId,event:'G-S-Q-KO',round:'Quarter-finals',roundNumber:3};
 const row={...old,id:'oop',matchId:'oop',event:'Girls Singles',draw:'Girls Singles',roundNumber:null,eventClassificationCode:''};
 const [merged]=mergeItfOopMatches([old],[row]);
 assert.equal(merged.id,id);assert.equal(merged.roundNumber,3);assert.equal(display.itfRoundPresentation(merged).code,'SQ3');
});
test('future official OOP source roundNumber survives acquisition and presentation',()=>{
 const t={competitionId:'J-J30-NEW-2026-001',sourceUrl:'https://www.itftennis.com/en/tournament/j30-test/new/2026/j-j30-new-2026-001/'};
 const [m]=parseOopDay([{courtName:'Court 1',matches:[{matchId:23456789,eventDesc:'Girls Singles',eventClassificationCode:'Q',roundGroupDesc:'Quarter-finals',roundNumber:3,matchNumber:1,schedule:'09:00',teams:[{players:[{givenName:'Test',familyName:'A',playerId:'800602934'}],scores:[]},{players:[{givenName:'Test',familyName:'B',playerId:'800855630'}],scores:[]}]}]}],t,{id:'1',date:'2026-12-13'},'2026-12-13T10:00:00Z');
 assert.equal(m.roundNumber,3);assert.equal(display.itfRoundPresentation(m).full,'Qualification round 3');
});
