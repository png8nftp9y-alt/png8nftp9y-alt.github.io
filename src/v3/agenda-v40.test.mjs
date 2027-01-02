import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parse} from './fitp-oop.mjs';
const js=fs.readFileSync('v3.js','utf8');
test('wrapped FITP age never prefixes the first name',()=>{
 const cells=[['Singolare Femminile','Under 12'],['Singolare Maschile Under','12']].map((lines,i)=>({court:'Campo '+(i+1),lines:['Non prima delle 13:30',...lines,'TEST A','vs','TEST B']}));
 const rows=parse([{header:'02/01/2027',cells}],'02-01-2027');
 assert.equal(rows.length,2);
 for(const row of rows){assert.equal(row.a,'TEST A');assert.match(row.category,/Under 12$/);}
});
test('four simultaneous matches balance as two pairs',()=>{
 const items=[1,2,3,4],tournamentBlocks=items.map(x=>({matches:[x]}));
 const code=js.slice(js.indexOf('  const isChronological = state.agendaMode'),js.indexOf('  const renderGroup = ({ tournament, matches })'));
 assert.equal(vm.runInNewContext(code+'\nblocks.map(b=>b.size).join()', {items,tournamentBlocks,state:{agendaMode:'chronological'},agendaEstimatedMinutes:()=>540}),'2,2');
});
test('missing draw recovered only for matching phase, player and event',()=>{
 const ctx={URL,state:{data:{matches:[]}}};
 vm.runInNewContext(js.split('// FITP_INLINE_DRAW_LINKS_START')[1].split('// FITP_INLINE_DRAW_LINKS_END')[0],ctx);
 const competitionId='A62D829E-687A-4DC8-A2F8-FBEFEB690167',phase='CFE780A3-8CF2-4684-A51D-B1B3B0EECA0C';
 const drawUrl='https://www.fitp.it/Tornei/Areas/Federtennis/Scripts/Puc/Tabellone_v3?tournamentId=222&phaseId='+phase;
 ctx.state.data.matches=[{playerId:'a',competitionId,circuit:'fitp',fitpDrawMatch:phase+'|2',drawUrl,event:'SM12'}];
 const get=id=>ctx.fitpObservedDrawRows({competitionId,playerIds:[id]},[]);
 assert.equal(get('a')[0].url,drawUrl);assert.equal(get('b').length,0);
 ctx.state.data.matches[0].fitpDrawMatch='wrong|1';assert.equal(get('a').length,0);
});
