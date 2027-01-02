import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {project,parse} from './fitp-oop.mjs';
const source=fs.readFileSync('v3.js','utf8');
test('FITP singles separate by age without mixing doubles',()=>{
 const group=vm.runInNewContext(source.slice(source.indexOf('function groupedMatchSections('),source.indexOf('function opponentHistoryMatchSectionsHtml('))+';groupedMatchSections');
 const input=['SM16','Singolare Maschile Under 14','SM14','DM16'].map((event,i)=>({event,circuit:'fitp',i}));
 const html=group(input,m=>'#'+m.i,m=>m.i===3?'Pair':'');
 assert.match(html,/Singolare Under 14<\/h5>#1#2.*Singolare Under 16<\/h5>#0.*Doppio con Pair<\/h5>#3/);
});
test('wrapped age survives projection for both lists sharing a FITP identity',()=>{
 const slots=parse([{header:'02/01/2027',cells:[{court:'Campo 2',position:4,lines:['Non prima delle 13:30','Tabellone Finale Singolare Femminile','Under 12','ROSSI ANNA','vs','VERDI EVA']}]}],'02-01-2027');
 const rows=project({competitionId:'example'},['a','b'].map(id=>({id,name:'Anna Rossi',membershipCard:'123456'})),slots,[],true);
 assert.deepEqual(rows.map(m=>m.playerId),['a','b']);assert.equal(rows[0].time,'13:30');
});
