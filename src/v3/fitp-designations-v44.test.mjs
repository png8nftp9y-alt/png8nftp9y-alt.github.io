import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {project,drawRows} from './fitp-oop.mjs';
const source=fs.readFileSync('v3.js','utf8');
const ctx={participantLinkHtml:(_m,_role,_name,_i,html)=>html,esc:String,readablePerson:String,readableText:String,nationalityHtml:()=>'',state:{data:{players:[]}},circuit:m=>m.circuit};
vm.createContext(ctx);
for(const [a,b] of [['const normalizedDesignation =','const circuit ='],['function agendaPlayerTeamLinksHtml(', 'function agendaTeamNames(']])vm.runInContext(source.slice(source.indexOf(a),source.indexOf(b)),ctx);
const make=(categoryCode,phaseId,phase,partite)=>drawRows({categoryCode,phaseId,phase,tournamentId:1},{results:[{partite}]});
const owner={id:'a',name:'A Rossi'},t={competitionId:'example'};
const slot={category:'Tabellone finale Singolare Maschile Under 14',date:'2027-01-02',court:'A',courtMatchNumber:1,a:owner.name,b:'Q'};
test('one player has independent seeds in two draws and a Q in the next draw',()=>{
 const games=[...make('SM14','one','Tabellone finale',[{Nome2:owner.name,TestaDiSerie2:3,Turno:7,IdPartita:1}]),
 ...make('SM16','two','Tabellone intermedio',[{Nome1:owner.name,Nome2:'B Test',TestaDiSerie1:8,Turno:1,IdPartita:2}]),
 ...make('SM16','three','Tabellone finale',[{Nome1:owner.name,Nome2:'C Test',PostoRiservato1:true,Turno:2,IdPartita:3},{Nome2:owner.name,Nome1:'D Test',Turno:3,IdPartita:4}])];
 const result=project(t,[owner],[slot,...['B Test','C Test','D Test'].map((b,i)=>({...slot,b,category:'Singolare Maschile Under 16',court:'B'+i}))],games,true);
 assert.deepEqual(result.map(r=>[r.playerSeed,r.playerEntryType]),[[3,''],[8,''],[null,'Q'],[null,'Q']]);
 for(const [i,r] of result.entries())assert.ok(ctx.agendaPlayerTeamLinksHtml(r).includes('>'+[3,8,'Q','Q'][i]+'<'));
});
test('both teammates and both opponents have their own pair seed',()=>{
 const g=make('DM14','pair','Finale',[{Nome1:'A Rossi',Nome12:'B Verdi',Nome2:'C Neri',Nome22:'D Blu',TestaDiSerie1:2,TestaDiSerie2:5,Turno:1,IdPartita:4}]);
 const [m]=project(t,[owner],[{...slot,category:'Doppio Maschile Under 14',a:'A Rossi / B Verdi',b:'C Neri / D Blu'}],g,true);
 assert.deepEqual(m.opponentSeeds,[5,5]);assert.deepEqual(m.partnerSeeds,[2]);
 assert.equal(ctx.agendaPlayerTeamLinksHtml(m).split('>2<').length,3);
 assert.equal(ctx.agendaPlayerTeamLinksHtml({...m,playerSeed:null}).split('>2<').length,3);
});
