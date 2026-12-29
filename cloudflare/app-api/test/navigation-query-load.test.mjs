import {personalTournamentWithdrawn} from '../lib/personal-live-entry.mjs';
import {opponentItfOopHistory} from '../lib/opponent-itf-oop.mjs';
import {annotateAgendaTimeZones} from '../lib/agenda-time-zones.mjs';
import {enrichItfOopDrawLabels} from '../lib/itf-oop-draw-labels.mjs';
import {itfDrawParticipationTournaments} from '../lib/itf-draw-participations.mjs';
import {enrichItfJuniorRankings} from '../lib/itf-junior-ranking-enrichment.mjs';
import {opponentItfDocumentHistory} from '../lib/opponent-itf-document-history.mjs';
import {localEuropeOpponentIdentity} from '../lib/opponent-local-identity.mjs';
import {enrichIdentityNationalities} from '../lib/identity-nationality.mjs';
import {opponentEuropeProfile} from '../lib/opponent-europe-profile.mjs';
import {enrichFitpMetadata} from '../lib/fitp-player-metadata.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';
import {sharedTournamentMetadata} from '../lib/tournament-metadata-cache.mjs';import {database} from './search-sqlite-fixture.mjs';import {syncPlayerIdentities} from '../scripts/sync-player-identities.mjs';import {paginatedPlayerSearch} from '../lib/paginated-player-search.mjs';
test('queued unrelated source does not force established search into full source pools',async()=>{const d=database({identityMapping:true});try{d.execute('INSERT INTO search_acquired_players VALUES(?,?,?,?,?,?)',['source','fitp','123456','TEST PERSON','Test Person','{}']);await syncPlayerIdentities(d.query);d.execute("INSERT INTO player_identity_pending_sources(source_table,source_key) VALUES('search_acquired_players','unrelated')");const calls=[];const db={prepare(sql){calls.push(sql);return d.db.prepare(sql)}};const result=await paginatedPlayerSearch(db,'Test',null);assert.equal(result.results.length,1);assert.ok(!calls.some(sql=>/FROM observed_players|FROM search_acquired_players/.test(sql)),calls.join('\n'));}finally{d.close()}});
test('simultaneous opponent metadata requests share one load; expiry and failure recover',async()=>{let calls=0,clock=0,fail=false;const resource=sharedTournamentMetadata(async()=>{calls++;if(fail)throw Error('offline');return new Map([['t',calls]])},{ttlMs:10,now:()=>clock});const values=await Promise.all([resource(),resource(),resource()]);assert.equal(calls,1);assert.equal(values[0],values[1]);await resource();assert.equal(calls,1);clock=11;await resource();assert.equal(calls,2);clock=22;fail=true;assert.equal((await resource()).get('t'),2);assert.equal(calls,3);fail=false;assert.equal((await resource()).get('t'),4);});
test('stored canonical opponent profile avoids redundant source-table identity scans',async()=>{const code=readFileSync(new URL('../src/index.js',import.meta.url),'utf8'),start=code.indexOf('async function universalOpponentHistory'),end=code.indexOf('function adminAuthorized',start),queries=[];const context={opponentItfOopHistory,annotateAgendaTimeZones,enrichItfOopDrawLabels,itfDrawParticipationTournaments,enrichItfJuniorRankings,opponentItfDocumentHistory,localEuropeOpponentIdentity,enrichIdentityNationalities,opponentEuropeProfile,enrichFitpMetadata,linkedOpponentIdentity:async()=>null,searchIdentityProfile:async()=>({name:'Test Person',sourcePlayerId:'123456',sourceCircuit:'fitp',circuitProfiles:[]}),tennisEuropeOpponentHistory:async()=>({profile:null,tournaments:[]}),playerEntryTournaments:async()=>[],playerCircuitIdentities:()=>[],opponentEntryTournaments:async()=>[],otherCircuitOpponentHistory:async()=>[],currentTennisEuropePlayerRanking:async()=>({rankings:[]}),resolveCircuitProfiles:async()=>new Map(),enrichPersonalTournamentPresentation:async x=>x,opponentTournamentWindow:x=>x,circuitProfiles:()=>[],tennisEuropeNameKey:x=>x,optionalRows:async()=>[],Intl,Date,Map,Set};vm.createContext(context);vm.runInContext(code.slice(start,end)+';globalThis.run=universalOpponentHistory;',context);await context.run({DB:{prepare(sql){queries.push(sql);return{bind(){return{first:async()=>null,all:async()=>({results:[]})}}}}}},{name:'Test Person',profileId:'canonical',asOf:'2026-10-10'});assert.ok(!queries.some(sql=>/FROM observed_players|FROM search_acquired_players/.test(sql)));});


test('complete profile assembler overlaps independent reads and returns every section',{timeout:2000},async()=>{
 const code=readFileSync(new URL('../src/index.js',import.meta.url),'utf8'),start=code.indexOf('async function universalOpponentHistory'),end=code.indexOf('function adminAuthorized',start);
 const order=[];
 const phase=()=>{let release;const wait=new Promise(r=>release=r),seen=[];return {seen,read(name,value){seen.push(name);order.push(name);if(seen.length===2)release();return wait.then(()=>value);}};};
 const initial=phase(),profiles=phase(),history=phase();
 const person={name:'Test Person',sourcePlayerId:'123456',sourceCircuit:'fitp',circuitProfiles:[]};
 const context={opponentItfOopHistory,annotateAgendaTimeZones,enrichItfOopDrawLabels,itfDrawParticipationTournaments,enrichItfJuniorRankings,opponentItfDocumentHistory,localEuropeOpponentIdentity,enrichIdentityNationalities,opponentEuropeProfile,linkedOpponentIdentity:async()=>person,searchIdentityProfile:async()=>person,
  tennisEuropeOpponentHistory:()=>initial.read('history',{profile:null,tournaments:[]}),playerEntryTournaments:()=>history.read('entries',[{name:'Tournament',circuit:'fitp',event:'SM14'},{name:'Withdrawn',circuit:'fitp',event:'SM10',acceptanceCode:' W-1 '}]),otherCircuitOpponentHistory:()=>history.read('other',[]),
  playerCircuitIdentities:()=>[],resolveCircuitProfiles:(db,players)=>profiles.read('links',new Map([[players[0],[{circuit:'fitp'}]]])),
  enrichPersonalTournamentPresentation:async rows=>{order.push('presentation');return rows;},currentTennisEuropePlayerRanking:()=>profiles.read('rankings',{rankings:[]}),enrichFitpMetadata:async(db,[p])=>{assert.equal(p.membershipCard,'123456');assert.equal(p.circuitProfiles[0].circuit,'fitp');order.push('fitp');},
  opponentTournamentWindow:x=>x,circuitProfiles:()=>[],tennisEuropeNameKey:x=>x,optionalRows:async()=>[],Intl,Date,Map,Set};
  context.personalTournamentWithdrawn=personalTournamentWithdrawn;
 vm.createContext(context);vm.runInContext(code.slice(start,end)+';globalThis.run=universalOpponentHistory;',context);
 const output=await context.run({DB:{prepare(){return{bind(){return{first:()=>initial.read('configured',null)}}}}}},{name:'Test Person',profileId:'canonical',asOf:'2026-10-24'});
 assert.deepEqual(Array.from(output.ageEntries,e=>e.event),['SM14']);
 assert.deepEqual(initial.seen.sort(),['configured','history']);
 assert.deepEqual(profiles.seen.sort(),['links','rankings']);
 assert.deepEqual(history.seen.sort(),['entries','other']);
 assert.equal(order.length,8);
 assert.ok(order.indexOf('fitp')>order.indexOf('links'));
 assert.ok(order.indexOf('entries')>order.indexOf('fitp'));
 assert.equal(order.at(-1),'presentation');
 assert.equal(output.tournaments[0].name,'Tournament');assert.equal(output.circuitProfiles[0].circuit,'fitp');
});
