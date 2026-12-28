import test from 'node:test';
import assert from 'node:assert/strict';
import {scope,parse,project,drawRows} from './fitp-oop.mjs';
import {agendaLocalMinutes} from './agenda-time.mjs';
const t={competitionId:'A',startDate:'2026-12-10',endDate:'2026-12-15'},players=[{id:'p',name:'Mario Rossi'}];
test('Rome bounds',()=>{for(const n of [6,7,10,15,17,18]){const d='2026-12-'+String(n).padStart(2,'0');assert.equal(scope(t,d),n>=7&&n<=17);assert.equal(scope({...t,name:"Torneo del Brallo"},d),n>=7&&n<=17)}});
const pair=(a,b,id,score='')=>({Nome1:a,Nome2:b,IdPartita:id,Risultato:score,PrimoTeamVincitore:!!score});
const games=xs=>drawRows({categoryCode:'SM14',phaseId:'P',tournamentId:1},{results:[{partite:xs}]});
const slots=b=>parse([{header:'Orario di lunedì 01 settembre 2025',cells:[['Inizio ore: 09:00','AA BB','vs','CC DD'],['A seguire','ROSSI MARIO','vs',b]].map(([l,a,v,b])=>({court:'Campo 1',lines:[l,'Singolare Maschile Under 14',a,v,b]}))}],'');
test('anchors include unobserved matches',()=>{const m=slots('Q')[1];assert.equal(m.relativeMatchNumber,2);assert.equal(agendaLocalMinutes(m),630);assert.equal(m.date,'2025-09-01')});
test('confirmed Q, ambiguity, seed and official result',()=>{
const x=pair('[2] Mario Rossi','Q Luca Verdi',12,'64 63'),rows=project(t,players,slots('Q'),games([x]));
assert.equal(rows[0].opponent,'Luca Verdi');assert.equal(rows[0].playerSeed,2);assert.equal(rows[0].score,'6-4 6-3');assert.equal(rows[0].won,true);
assert.ok(project(t,players,slots('Q'),games([pair('Mario Rossi','Q B C',1),pair('Mario Rossi','Q C D',2)]))[0].opponentPending)});
test('previous winner must appear in both games',()=>{
const s=slots('Luca Verdi o Andrea Blu'),a=pair('Mario Rossi','Luca Verdi',3),b=pair('Luca Verdi','Andrea Blu',4,'61 62');
assert.ok(project(t,players,s,games([a]))[0].opponentPending);
assert.equal(project(t,players,s,games([a,b]))[0].opponent,'Luca Verdi');
assert.ok(project(t,players,s,games([a,{...b,PrimoTeamVincitore:false,SecondoTeamVincitore:true}]))[0].opponentPending)});

import {fitpOopRows,fitpOpponent} from '../../cloudflare/app-api/lib/fitp-oop-reader.mjs';
import {bindProfiles} from './fitp-oop.mjs';
import vm from 'node:vm';
import fs from 'node:fs';
test('FITP warm snapshot, scope, opponent perspective and same native match',async()=>{
 const gs=games([pair('Mario Rossi','Luca Verdi',12,'64 63')]);
 bindProfiles({Tournaments:[{Participants:[{Name:'Luca',Surname:'Verdi',MembershipCard:'000456'}]}]},gs,[{name:'Mario Rossi',membershipCard:'000123'}]);
 const rows=project(t,players,slots('Luca Verdi'),gs);
 let calls=0;const archive={async get(){calls++;return {json:async()=>({A:rows})}}};
 const [m]=await fitpOopRows(archive,players,[]);assert.equal(m.won,true);
 assert.equal((await fitpOopRows(archive,[{id:'unknown'}],[])).length,0);
 const [other]=await fitpOpponent(archive,'000456',[]);
 assert.equal(other.matches[0].won,false);assert.equal(other.matches[0].opponents[0].name,'Mario Rossi');
 assert.equal((await fitpOpponent(archive,'000456',[other]))[0].matches.length,1);
 assert.equal(calls,1);
 const empty={async get(){calls++;return null}};await fitpOopRows(empty,players,[]);await fitpOopRows(empty,players,[]);assert.equal(calls,2);
});
test('FITP avatar, active tournament and opponent use the shared elimination rules',()=>{
 const js=fs.readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
 const event={...t,circuit:'fitp',playerId:'p',entryStatus:'iscritto',playerName:'X'};
 const ctx=vm.createContext({circuit:x=>x.circuit,tournamentCancelled:()=>false,state:{data:{tournaments:[event],matches:[]}}});
 for(const name of ['playerTournamentInProgress','activeTournamentPlayers','weeklyActiveTournament','opponentTournamentInProgress']){
 const a=js.indexOf('function '+name+'(');vm.runInContext(js.slice(a,js.indexOf('\n}',a)+2),ctx);}
 const loss={...event,source:'fitp_oop',matchType:'singles',event:'SM14',date:'2026-12-11',outcomeConfirmed:true,status:'completed',won:false};
 for(const [matches,active] of [[[loss],false],[[{...loss,won:true,round:'Semi final'}],true],[[loss,{...loss,matchType:'doubles',event:'DM14',won:true,round:'Semi final'}],true],[[{...loss,outcomeConfirmed:false}],true],[[{...loss,round:'Finale',won:true}],false]]){
 ctx.state.data.matches=matches;const today='2026-12-12';
 assert.equal(ctx.activeTournamentPlayers(today).has('p'),active);assert.equal(!!ctx.weeklyActiveTournament({people:[event]},today),active);
 assert.equal(ctx.opponentTournamentInProgress({...event,matches},today),active);
 }
});
