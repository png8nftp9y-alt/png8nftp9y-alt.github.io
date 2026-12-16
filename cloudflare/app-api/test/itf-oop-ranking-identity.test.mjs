import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './itf-junior-recovery-fixture.mjs';
import {publication} from '../lib/itf-junior-ranking-batch.mjs';
import {enrichItfJuniorRankings} from '../lib/itf-junior-ranking-enrichment.mjs';
import {projectOopMatch} from '../lib/itf-oop.mjs';
const native=['800602934','800800422','800855630','800813965'];
const person=(officialId,name)=>({officialId,name,nationality:'LUX'});
const source={competitionId:'J-J30-NCA-2026-005',sourceMatchId:'contract',date:'2026-12-16',event:'Boys Doubles',score:'',teams:[{players:[person(native[0],'Evan Palumbo'),person(native[1],'Partner')],seeding:2,entryStatus:'WC',isWinner:false},{players:[person(native[2],'Opponent'),person(native[3],'Second Opponent')],seeding:3,entryStatus:'Q',isWinner:false}]};
function adapter(d,calls){return {prepare(sql){calls.push(sql);if(sql.includes('FROM match_participants'))throw Error('OOP native participants must not depend on D1 match rows');return {bind(...params){return {all:async()=>({results:await d.query(sql,params)})}}};}};}
test('OOP-only doubles ranks all four exact native IDs without D1 match rows or participant lookups',async()=>{
 const d=database(),calls=[];try{
  const people=native.map((playerId,i)=>({playerId,rank:300+i,points:100,playerGivenName:'Contract',playerFamilyName:'Fixture',playerNationalityCode:'LUX',gender:'M'}));
  await d.execute(publication('B','2026-12-14',people,4,'2026-12-14T08:00:00Z').statements);
  const owner={id:'evan-palumbo',name:'Evan Palumbo',worldTennisId:native[0]},m=projectOopMatch(source,owner,native[0]);
  await enrichItfJuniorRankings(adapter(d,calls),[owner],[m]);
  assert.equal(m.playerItfRanking.ranking,300);assert.deepEqual(m.partnerItfRankings.map(r=>r.ranking),[301]);assert.deepEqual(m.opponentItfRankings.map(r=>r.ranking),[302,303]);assert.equal(m.opponents[0].itfJuniorRanking.rankingDate,'2026-12-14');
  assert.ok(calls.every(sql=>!sql.includes('FROM match_participants')));assert.ok(calls.every(sql=>!/^(INSERT|UPDATE|DELETE)/i.test(sql)));
 }finally{d.close();}
});
test('a missing native identity never borrows a ranking from an equal name',async()=>{
 const d=database(),calls=[];try{
  await d.execute(publication('B','2026-12-14',[{playerId:native[2],rank:222,points:100,playerGivenName:'Same',playerFamilyName:'Name',playerNationalityCode:'LUX',gender:'M'}],1,'2026-12-14T08:00:00Z').statements);
  const row=structuredClone(source);row.teams[1].players=[person('','Same Name')];const owner={id:'owner',worldTennisId:native[0]},m=projectOopMatch(row,owner,native[0]);await enrichItfJuniorRankings(adapter(d,calls),[owner],[m]);assert.deepEqual(m.opponentItfRankings,[null]);assert.equal(m.opponentSourceIds[0],'');
 }finally{d.close();}
});
