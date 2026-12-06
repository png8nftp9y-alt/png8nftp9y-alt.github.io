import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import {itfAcceptanceRanking,itfAcceptanceRankingStatus} from './itf-acceptance-ranking.mjs';
import {playerFromApi} from './itf-common.mjs';
import {buildItfAcceptanceArchives} from './itf-acceptance-archive.mjs';
const id='J-J30-JPN-2026-004';
test('acceptance rank uses the official juniorRanking field, never entry position or weekly lookup',()=>{
 assert.equal(itfAcceptanceRanking({juniorRanking:'469',singlesRank:999}),469);
 assert.equal(itfAcceptanceRanking({acceptanceRanking:766}),766);
 for(const value of [null,'',0,'-',-3,1.5,'abc'])assert.equal(itfAcceptanceRanking({juniorRanking:value,acceptancePosition:1}),null);
});
for(const file of ['discover-itf-acceptance-shard.mjs','retry-itf-acceptance-shard.mjs'])test(file+' preserves boys/girls acceptance rankings through the archived document',()=>{
 const source=fs.readFileSync(new URL(file,import.meta.url),'utf8');const start=source.indexOf('function rows(json) {'),end=source.indexOf('\nasync function ',start);
 const ctx={playerFromApi,itfAcceptanceRanking,itfAcceptanceRankingStatus};vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);
 const rows=ctx.rows(['Boys','Girls'].map((gender,i)=>({playerTypeDesc:gender,entryClassifications:[{entryClassificationCode:'M',entries:[{positionDisplay:'1',players:[{playerId:'80000000'+i,givenName:'Player',familyName:gender,juniorRanking:i?'766':'469',atpWtaRank:''}]}]}]})));
 assert.deepEqual(Array.from(rows,r=>r.acceptanceRanking),[469,766]);
 const [candidate]=buildItfAcceptanceArchives({participants:Array.from(rows,r=>({...r,competitionId:id}))});assert.deepEqual(candidate.document.entries.map(e=>e.ranking).sort((a,b)=>a-b),[469,766]);
});
test('a rank-only change invalidates the participant cache signature',()=>{
 const s=fs.readFileSync(new URL('./merge-itf-acceptance-shards.mjs',import.meta.url),'utf8'),start=s.indexOf('const signature ='),end=s.indexOf('const changed =',start),ctx={};vm.createContext(ctx);vm.runInContext(s.slice(start,end)+'globalThis.signature=signature;',ctx);
 assert.notEqual(ctx.signature([{id:'1',acceptancePosition:1}]),ctx.signature([{id:'1',acceptancePosition:1,acceptanceRanking:469}]));
 assert.notEqual(ctx.signature([{id:'1',acceptanceRanking:469}]),ctx.signature([{id:'1',acceptanceRanking:470}]));
});

test('unranked source markers display dash; historical missing ranking stays unavailable',()=>{
 for(const value of ['N/R','NR','unranked','Not Ranked',' n / r ','-','–','—'])assert.equal(itfAcceptanceRankingStatus({juniorRanking:value}),'unranked');
 for(const value of [undefined,null,'',0,'0'])assert.equal(itfAcceptanceRankingStatus({juniorRanking:value}),'unavailable');
 assert.equal(itfAcceptanceRankingStatus({}),'unavailable');
 assert.equal(itfAcceptanceRankingStatus({acceptanceRankingStatus:'unranked'}),'unranked');
 assert.equal(itfAcceptanceRankingStatus({acceptanceRanking:50,acceptanceRankingStatus:'unranked'}),'ranked');
});
for(const file of ['discover-itf-acceptance-shard.mjs','retry-itf-acceptance-shard.mjs'])test(file+' keeps ranked, explicitly unranked and unavailable entries distinct end to end',async()=>{
 const source=fs.readFileSync(new URL(file,import.meta.url),'utf8'),start=source.indexOf('function rows(json) {'),end=source.indexOf('\nasync function ',start);
 const ctx={playerFromApi,itfAcceptanceRanking,itfAcceptanceRankingStatus};vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);
 const players=[{playerId:'800000001',givenName:'Ranked',familyName:'Player',juniorRanking:'469'},{playerId:'800000002',givenName:'Unranked',familyName:'Player',juniorRanking:'N/R'},{playerId:'800000003',givenName:'Unknown',familyName:'Player'},{playerId:'800000004',givenName:'Empty',familyName:'Player',juniorRanking:''}];
 const participants=Array.from(ctx.rows([{playerTypeDesc:'Girls',entryClassifications:[{entryClassificationCode:'M',entries:players.map((p,i)=>({positionDisplay:String(i+1),players:[p]}))}]}]),r=>({...r,competitionId:id}));
 assert.deepEqual(participants.map(p=>p.acceptanceRankingStatus),['ranked','unranked','error','unranked']);
 const [{document}]=buildItfAcceptanceArchives({participants});
 assert.equal(document.entries.find(e=>e.name==='Unranked Player').rankingStatus,'unranked');
 const {acceptanceListHtml}=await import('../../cloudflare/app-api/lib/itf-acceptance-list.mjs');const html=acceptanceListHtml(document,'girls');
 for(const [name,rank] of [['Ranked','469'],['Unranked','-'],['Unknown','N/A'],['Empty','-']])assert.ok(html.includes(`<td>${name} Player</td><td>—</td><td>${rank}</td>`));
});
test('unranked-only changes invalidate the participant cache signature',()=>{
 const s=fs.readFileSync(new URL('./merge-itf-acceptance-shards.mjs',import.meta.url),'utf8'),start=s.indexOf('const signature ='),end=s.indexOf('const changed =',start),ctx={};vm.createContext(ctx);vm.runInContext(s.slice(start,end)+'globalThis.signature=signature;',ctx);
 assert.notEqual(ctx.signature([{id:'1',acceptanceRanking:null}]),ctx.signature([{id:'1',acceptanceRanking:null,acceptanceRankingStatus:'unranked'}]));
});

test('ranking errors differ from unranked and historical missing data',()=>{
 for(const field of ['juniorRanking','acceptanceRanking','singlesRank','rank']){
  for(const value of ['N/A',' n / a ','ERROR','failed','broken',false,-1,1.5])assert.equal(itfAcceptanceRankingStatus({[field]:value}),'error');
  for(const value of [undefined,null,'',0,'0'])assert.equal(itfAcceptanceRankingStatus({[field]:value}),'unavailable');
  assert.equal(itfAcceptanceRankingStatus({[field]:'N/A',acceptanceRanking:50}),'ranked');
 }
 assert.equal(itfAcceptanceRankingStatus({acceptanceRankingStatus:'error'}),'error');
});
for(const file of ['discover-itf-acceptance-shard.mjs','retry-itf-acceptance-shard.mjs'])test(file+' preserves all four ranking states to HTML',async()=>{
 const source=fs.readFileSync(new URL(file,import.meta.url),'utf8'),start=source.indexOf('function rows(json) {'),end=source.indexOf('\nasync function ',start);
 const ctx={playerFromApi,itfAcceptanceRanking,itfAcceptanceRankingStatus};vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);
 const specs=[['Numeric','469','ranked','469'],['NoRank','-','unranked','-'],['Error','N/A','error','N/A'],['Missing',undefined,'error','N/A'],['Malformed','oops','error','N/A']];
 const players=specs.map(([name,value],i)=>({playerId:'80000000'+i,givenName:name,familyName:'Player',...(value===undefined?{}:{juniorRanking:value})}));
 const participants=Array.from(ctx.rows([{playerTypeDesc:'Girls',entryClassifications:[{entryClassificationCode:'M',entries:players.map((p,i)=>({positionDisplay:String(i+1),players:[p]}))}]}]),r=>({...r,competitionId:id}));
 assert.deepEqual(participants.map(p=>p.acceptanceRankingStatus),specs.map(s=>s[2]));
 const [{document}]=buildItfAcceptanceArchives({participants});
 const {acceptanceListHtml}=await import('../../cloudflare/app-api/lib/itf-acceptance-list.mjs');const html=acceptanceListHtml(document,'girls');
 for(const [name,,status,label] of specs){
  const row=document.entries.find(e=>e.name===name+' Player');assert.equal(row.rankingStatus,['unranked','error'].includes(status)?status:undefined);
  assert.ok(html.includes(`<td>${name} Player</td><td>—</td><td>${label}</td>`));
 }
});

test('only fresh acquisition can distinguish official empty rank from historical missing data',()=>{
 for(const value of [null,'','  ',0,'0']){
  assert.equal(itfAcceptanceRankingStatus({juniorRanking:value}),'unavailable');
  assert.equal(itfAcceptanceRankingStatus({juniorRanking:value},{acquired:true}),'unranked');
 }
 assert.equal(itfAcceptanceRankingStatus({}),'unavailable');
 assert.equal(itfAcceptanceRankingStatus({},{acquired:true}),'error');
 assert.equal(itfAcceptanceRankingStatus({juniorRanking:undefined},{acquired:true}),'error');
 assert.equal(itfAcceptanceRankingStatus({juniorRanking:'',acceptanceRanking:50},{acquired:true}),'ranked');
 assert.equal(itfAcceptanceRankingStatus({juniorRanking:'N/A'},{acquired:true}),'error');
});
test('archive preserves new unranked and error states while legacy nulls remain blank',async()=>{
 const participants=[{name:'Historical',acceptanceRanking:null},{name:'Acquired empty',acceptanceRanking:null,acceptanceRankingStatus:itfAcceptanceRankingStatus({juniorRanking:''},{acquired:true})},{name:'Acquired invalid',acceptanceRanking:null,acceptanceRankingStatus:itfAcceptanceRankingStatus({},{acquired:true})}].map(p=>({...p,competitionId:id,gender:'Girls',acceptanceCode:'MD'}));
 const [{document}]=buildItfAcceptanceArchives({participants});
 const {acceptanceListHtml}=await import('../../cloudflare/app-api/lib/itf-acceptance-list.mjs');const html=acceptanceListHtml(document,'girls');
 for(const [name,label] of [['Historical',''],['Acquired empty','-'],['Acquired invalid','N/A']])assert.ok(html.includes(`<td>${name}</td><td>—</td><td>${label}</td>`));
});
