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
