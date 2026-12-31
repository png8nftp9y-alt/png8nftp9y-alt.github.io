import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {fitpOpponent} from '../../cloudflare/app-api/lib/fitp-oop-reader.mjs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
const c=vm.createContext({circuit:m=>m.circuit,tournamentCancelled:()=>false,readableText:String,esc:String,agendaCircuitLabel:()=> 'FITP',dedupeAgendaMatches:x=>x});
for(const name of ['playerTournamentInProgress','agendaOopRows','agendaCircuitBadges','tournamentSurfaceLabel','fitpObservedCategoryKey']){
 const a=source.indexOf('function '+name+'(');
 vm.runInContext(source.slice(a,source.indexOf('\n}',a)+2),c);
}
const id='ABCDEF01-1234-1234-1234-123456789012';
const t={circuit:'fitp',competitionId:id,playerId:'p',entryStatus:'iscritto',startDate:'2025-01-01',endDate:'2025-01-10',subscriptionRegistrations:[14,16].map(n=>({category:'Singolare Maschile Under '+n}))};
const m={...t,source:'fitp_oop',event:'SM16',date:'2025-01-02',matchType:'singles',fitpDrawMatch:'p|1',status:'completed',won:false,outcomeConfirmed:true,opponent:'A B'};
test('separate age draws stay active until both are closed',()=>{
 const active=rows=>c.playerTournamentInProgress(t,rows,'2025-01-03');
 assert.equal(active([m]),true);
 assert.equal(active([m,{...m,event:'SM14'}]),false);
});
test('one badge for multiple surfaces, no player conditions in tournament',()=>{
 const r={...m,fitpEnvironment:'INDOOR',fitpConditions:{byEvent:{SM16:'TERRA',SF10:'SINTETICO'}}};
 const html=c.agendaCircuitBadges(r,r,'',[r,{...r,event:'SF10'},r]);
 assert.match(html,/INDOOR · TERRA \/ SINTETICO/);
 assert.equal(html.match(/tournamentConditions/g).length,1);
 assert.ok(!source.includes('tournamentBlocks.flatMap'));
});
test('provisional copy loses to exact draw result in either cache order',()=>{
 const pending={...m,id:'old',opponentPending:true,outcomeConfirmed:false};
 for(const pair of [[pending,m],[m,pending]]){
 const rows=c.agendaOopRows([...pair,{...m,fitpDrawMatch:'p|2'}]);
 assert.equal(rows.length,2);assert.equal(rows[0],m);
 }
});
test('opponent can play a non-observed player in a linked draw',async()=>{
 const game={phaseId:'x',native:'42',round:'1',categoryCode:'SM14',win:1,score:'6-2 6-2',date:m.date,teams:[[{name:'A B',profileId:'123456'}],[{name:'C D',profileId:'654321'}]]};
 const bucket={get:async k=>({json:async()=>k.endsWith('/linked.json')?[game]:{}})};
 const [history]=await fitpOpponent(bucket,'654321',[t]);
 assert.equal(history.matches.length,1);assert.equal(history.matches[0].won,true);
 assert.equal(history.matches[0].opponents[0].name,'A B');
 assert.equal((await fitpOpponent(bucket,'123457',[t]))[0].matches,undefined);
});
test('a provisional slot with no draw ID is replaced only in the same category',()=>{
 const row={...m,court:'Campo 1',courtMatchNumber:3};
 const old={...row,fitpDrawMatch:'',opponentPending:true,outcomeConfirmed:false};
 assert.equal(c.agendaOopRows([old,row]).length,1);
 assert.equal(c.agendaOopRows([{...old,event:'SM14'},row]).length,2);
});
