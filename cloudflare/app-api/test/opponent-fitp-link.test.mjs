import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {playerCircuitIdentities,circuitProfiles} from '../lib/player-circuit-profiles.mjs';
import {enrichFitpMetadata} from '../lib/fitp-player-metadata.mjs';
const source=readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
const start=source.indexOf('const [profiles,current]',source.indexOf('async function universalOpponentHistory'));
const code=source.slice(start,source.indexOf('return {person,profiles,current}',start));
for(const mode of ['linked','direct','missing','conflict'])test('opponent FITP club '+mode,async()=>{
 const person={name:'Test Player',birthYear:2012};
 if(mode==='direct'||mode==='conflict')person.membershipCard='12345678';
 const links=mode==='missing'?[]:circuitProfiles({membershipCard:mode==='conflict'?'87654321':'12345678'});
 let reads=0;
 const DB={prepare(sql){assert.match(sql,/fitp_player_metadata/);reads++;return {bind(cards){
  assert.deepEqual(JSON.parse(cards),['12345678']);
  return {all:async()=>({results:[{membership_card:'12345678',club:'Tennis Desio'}]})};
 }}}};
 await vm.runInNewContext('(async()=>{'+code+'})()',{person,env:{DB},options:{},playerCircuitIdentities,circuitProfiles,enrichFitpMetadata,
 resolveCircuitProfiles:async()=>new Map([[person,links]]),currentTennisEuropePlayerRanking:async()=>({})});
 const eligible=['linked','direct'].includes(mode);
 assert.equal(reads,eligible?1:0);
 assert.equal(person.club,eligible?'Tennis Desio':undefined);
 if(eligible)assert.equal(person.fitpClubCity,'Desio');
});
