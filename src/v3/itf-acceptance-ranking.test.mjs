import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import {itfAcceptanceRanking} from './itf-acceptance-ranking.mjs';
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
 const ctx={playerFromApi,itfAcceptanceRanking};vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);
 const rows=ctx.rows(['Boys','Girls'].map((gender,i)=>({playerTypeDesc:gender,entryClassifications:[{entryClassificationCode:'M',entries:[{positionDisplay:'1',players:[{playerId:'80000000'+i,givenName:'Player',familyName:gender,juniorRanking:i?'766':'469',atpWtaRank:''}]}]}]})));
 assert.deepEqual(Array.from(rows,r=>r.acceptanceRanking),[469,766]);
 const [candidate]=buildItfAcceptanceArchives({participants:Array.from(rows,r=>({...r,competitionId:id}))});assert.deepEqual(candidate.document.entries.map(e=>e.ranking).sort((a,b)=>a-b),[469,766]);
});
test('a rank-only change invalidates the participant cache signature',()=>{
 const s=fs.readFileSync(new URL('./merge-itf-acceptance-shards.mjs',import.meta.url),'utf8'),start=s.indexOf('const signature ='),end=s.indexOf('const changed =',start),ctx={};vm.createContext(ctx);vm.runInContext(s.slice(start,end)+'globalThis.signature=signature;',ctx);
 assert.notEqual(ctx.signature([{id:'1',acceptancePosition:1}]),ctx.signature([{id:'1',acceptancePosition:1,acceptanceRanking:469}]));
 assert.notEqual(ctx.signature([{id:'1',acceptanceRanking:469}]),ctx.signature([{id:'1',acceptanceRanking:470}]));
});
