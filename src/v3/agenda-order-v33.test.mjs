import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const js=fs.readFileSync('v3.js','utf8');
test('simultaneous events stay distinct and a returning tournament respects intervening times',()=>{
 const tournamentBlocks=[{matches:[540,540.01,640,null]},{matches:[540.02,605]}];
 const code=js.slice(js.indexOf('  const isChronological = state.agendaMode'),js.indexOf('  const renderGroup = ({ tournament, matches })'));
 const out=vm.runInNewContext(code+'\nJSON.stringify(blocks.map(b=>b.groups.map(g=>g.matches)))',{state:{agendaMode:'chronological'},agendaEstimatedMinutes:x=>x==null?null:Math.floor(x),items:[540,540.02,540.01,605,640,null],tournamentBlocks});
 assert.deepEqual(JSON.parse(out),[[[540,540.01],[540.02]],[[605]],[[640]],[[null]]]);
});
test('FITP round requires evidence from this draw',()=>{
 const i=js.indexOf('function agendaRoundCode('),m={source:'fitp_oop',competitionId:'A',fitpDrawMatch:'1|2',round:2};
 const matches=[{...m,competitionId:'B',roundLabel:'SF'}];
 const round=vm.runInNewContext(js.slice(i,js.indexOf('\n}',i)+2)+';agendaRoundCode',{state:{data:{matches}}});
 assert.equal(round(m),'');
 matches.push({...m,roundLabel:'QF'});
 assert.equal(round(m),'QF');
 assert.equal(round({...m,fitpDrawMatch:'',phase:'Tabellone intermedio'}),'TAB. INTERMEDIO');
});
test('only Arginelli on Dec 28',()=>{
 const i=js.indexOf('omitSchedule = m.source');
 const hide=m=>vm.runInNewContext(js.slice(i,js.indexOf(';',i)),{m,schedule:{},numberText:''});
 const m={source:'fitp_oop',schedulePending:true,courtPending:true,date:'2026-12-28',playerName:'Carlotta Arginelli'};
 assert.equal(hide(m),true);
 assert.equal(hide({...m,date:'2026-12-29'}),false);
 assert.equal(hide({...m,playerName:'Another Player'}),false);
 assert.equal(hide({source:'fitp_oop',schedulePending:true,court:'Campo 2'}),false);
});
import {pendingDrawRound} from './fitp-oop.mjs';
test('unresolved singles use only one dated draw for the same card and category',()=>{
 const slot={date:'2027-01-06',category:'Singolare Maschile Under 16'}, owner={membershipCard:'123456'};
 const g={date:slot.date,categoryCode:'SM16',teams:[[{profileId:'123456'}],[]],roundLabel:'SF'};
 assert.equal(pendingDrawRound([g],slot,owner),'SF');
 for(const change of [{date:''},{categoryCode:'SM14'},{teams:[[{profileId:'654321'}],[]]}])
   assert.equal(pendingDrawRound([{...g,...change}],slot,owner),'');
 assert.equal(pendingDrawRound([g,g],slot,owner),'');
});
