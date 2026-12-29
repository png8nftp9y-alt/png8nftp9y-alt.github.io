import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {playerCircuitIdentities,circuitProfiles} from '../lib/player-circuit-profiles.mjs';
const src=readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
const section=(a,b)=>{const i=src.indexOf(a,src.indexOf('async function universalOpponentHistory'));assert.ok(i>=0&&src.indexOf(b,i)>i);return src.slice(i,src.indexOf(b,i))};
const resolve=section('const [profiles,current]','return {person,profiles,current}');
const history=section('const linkedHistory=','const ageEntries=');
const oop=section('if(fitpCard)try','const [info,presented]');
const card='12345678',links=circuitProfiles({membershipCard:card});
for(const mode of ['direct','requested','late','previous','conflict','no-card','europe'])test('FITP identity shared with history and OOP '+mode,async()=>{
 const person={name:'Test Athlete',birthYear:2010};
 const identity={name:person.name};
 if(mode==='direct'||mode==='conflict')person.membershipCard=card;
 if(mode==='requested')person.requestedFitpCard=card;
 if(mode==='previous')person.circuitProfiles=links;
 if(mode==='europe')identity.sourceCircuit='tennis-europe',identity.sourcePlayerId='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
 const profiles=mode==='conflict'?circuitProfiles({membershipCard:'87654321'}):['late','europe'].includes(mode)?links:[];
 const calls=[];
 function record(tag,p){calls.push([tag,playerCircuitIdentities(p).find(x=>x.circuit==='fitp')?.profileId]);return [];}
 const ctx={person,identity,options:{},env:{},request:{name:person.name},te:null,playerCircuitIdentities,circuitProfiles,
 resolveCircuitProfiles:async()=>new Map([[person,profiles]]),currentTennisEuropePlayerRanking:async()=>({}),
 enrichFitpMetadata:async(db,[p])=>record('club',p),measure:(_,fn)=>fn(),tennisEuropeOpponentHistory:async()=>({}),
 playerEntryTournaments:async(e,p)=>record('entries',p),otherCircuitOpponentHistory:async(db,o)=>record('matches',o.identity),
 fitpOpponent:async(b,c)=>{calls.push(['oop',c]);return []}};
 await vm.runInNewContext('(async()=>{'+resolve+';const metadata=Promise.resolve({person});'+history+';let oopHistory=[],ageEntries=[];'+oop+'})()',ctx);
 if(mode==='conflict')assert.deepEqual(calls,[]);
 else if(mode==='no-card')assert.ok(calls.every(([,id])=>!id));
 else assert.deepEqual(calls,['club','entries','matches','oop'].map(tag=>[tag,card]));
});
