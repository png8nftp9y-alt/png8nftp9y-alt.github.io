import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import worker from '../src/index.js';
import {database} from './search-sqlite-fixture.mjs';
import {summarizeObservedCoverage,loadObservedCoverage,attachObservedCoverage,renderObservedCoverage,OBSERVED_COVERAGE_CLIENT} from '../lib/admin-observed-coverage.mjs';

const snapshot=(group,ids,rows=[])=>({group,membershipIds:ids,players:ids.map(id=>({id})),tournaments:rows});
const row=(playerId,competitionId,circuit='fitp')=>({playerId,competitionId,circuit});
test('all observed groups include Arginelli and deduplicate shared players, presences and tournaments',()=>{
 const data=summarizeObservedCoverage([
  snapshot('main',['aila'],[row('aila','shared'),row('removed','old')]),
  snapshot('others',['aila','arginelli'],[row('aila','shared'),row('arginelli','shared'),row('arginelli','itf-event','itf')])
 ]);
 assert.equal(data.players,2);assert.equal(data.presences,3);assert.equal(data.tournaments,2);
 assert.deepEqual(data.groups.main,{players:1,loadedPlayers:1,presences:1,tournaments:1});
 assert.equal(data.groups.others.players,2);assert.equal(data.circuits.fitp.presences,2);
 assert.equal(data.status,'complete');
});
test('new reads follow additions and removals, including an empty observed list',async()=>{
 let ids=['aila'];let reads=0;
 const load=group=>{reads++;return snapshot(group,group==='main'?ids:[],ids.map(id=>row(id,'t')))};
 assert.equal((await loadObservedCoverage(load)).players,1);
 ids=['aila','arginelli'];assert.equal((await loadObservedCoverage(load)).presences,2);
 ids=['arginelli'];assert.equal((await loadObservedCoverage(load)).players,1);
 ids=[];const empty=await loadObservedCoverage(load);assert.equal(empty.players,0);assert.equal(empty.presences,0);assert.equal(empty.status,'complete');assert.equal(reads,8);
 await assert.rejects(loadObservedCoverage(()=>Promise.reject(Error('D1_unavailable'))),/D1_unavailable/);
 await assert.rejects(loadObservedCoverage(()=>snapshot('main',[])),/group_mismatch/);
 const partial=summarizeObservedCoverage([{...snapshot('main',['unresolved']),players:[]},snapshot('others',[])]);
 assert.equal(partial.status,'incomplete');assert.match(renderObservedCoverage(partial),/Copertura parziale/);
});
test('saved static 521 is replaced while diagnostic status and causes remain visible',()=>{
 const html='<html><nav></nav><section class="card"><h2>Copertura</h2><p>Giocatori: 23</p><p>Presenze visibili: 521</p><p>Stato complessivo: yellow</p><div class="coverage-causes">Presenze da verificare</div></section></html>';
 const current=attachObservedCoverage(html);
 assert.doesNotMatch(current,/521|Giocatori: 23/);assert.match(current,/Copertura corrente|copertura corrente/);assert.match(current,/Presenze da verificare/);assert.match(current,/Stato complessivo: yellow/);assert.equal(attachObservedCoverage(current),current);
});
test('coverage refreshes on opening, explicit click and return to the tab without polling',async()=>{
 let calls=0;const listeners={},windowListeners={},button={addEventListener(e,fn){listeners.click=fn}},host={};
 const document={visibilityState:'visible',getElementById:id=>id==='admin-coverage-content'?host:id==='admin-coverage-refresh'?button:null,addEventListener(e,fn){listeners[e]=fn}};
 vm.runInNewContext(OBSERVED_COVERAGE_CLIENT,{document,window:{addEventListener(e,fn){windowListeners[e]=fn}},AbortSignal,fetch:async(url,options)=>{assert.equal(url,'/admin/coverage');assert.equal(options.cache,'no-store');calls++;return {ok:true,json:async()=>({html:'Reading '+calls})}}});
 await new Promise(r=>setImmediate(r));assert.equal(calls,1);
 await listeners.click();assert.equal(calls,2);assert.equal(host.innerHTML,'Reading 2');
 listeners.visibilitychange();await new Promise(r=>setImmediate(r));assert.equal(calls,3);
 windowListeners.pageshow({persisted:true});await new Promise(r=>setImmediate(r));assert.equal(calls,4);
 assert.doesNotMatch(OBSERVED_COVERAGE_CLIENT,/setInterval|setTimeout/);
});

const owner='user-federico-181099',auth={Authorization:'Basic '+btoa('admin:test-only')};
function seed(d,id,native,group){
 const p={id,name:id==='arginelli'?'Carlotta Arginelli':'Aila Zennaro',userAdded:true,sourceKey:'itf|id:'+native,sourceCircuit:'itf',sourcePlayerId:native,worldTennisId:native};
 d.execute('INSERT INTO user_app_player_additions VALUES(?,?,?,?,?)',[owner,id,p.sourceKey,JSON.stringify(p),'2026-12-12']);
 d.execute(`INSERT INTO ${group==='main'?'user_app_players':'user_app_other_players'} VALUES(?,?,?)`,[owner,id,'2026-12-12']);
 d.execute('INSERT INTO tournaments VALUES(?,?,?,?,?,?)',['t-'+id,'itf','t-'+id,'2026-12-01','2026-12-07',JSON.stringify({name:'Tournament '+id,startDate:'2026-12-01',endDate:'2026-12-07'})]);
 d.execute('INSERT INTO matches VALUES(?,?,?,?,?)',['m-'+id,'t-'+id,'itf','2026-12-02',JSON.stringify({event:'GS14',score:'6-2 6-3',status:'completed'})]);
 d.execute('INSERT INTO match_participants VALUES(?,?,?,?,?,?,?,?,?)',['m-'+id,'self',native,p.name,p.name.toLowerCase(),'ITA',0,1,'{}']);
}
test('production admin endpoint reuses personal history and responds to real player removals with no read-side writes',async()=>{
 const d=database({identityMapping:true}),original=globalThis.fetch;globalThis.fetch=async()=>({ok:true,json:async()=>({tournaments:[]})});
 try{
  seed(d,'aila','800000010','main');seed(d,'arginelli','800000011','others');
  const env={DB:d.db,ADMIN_TOKEN:'test-only'};
  const get=async()=>{const before=d.writes(),r=await worker.fetch(new Request('https://app/admin/coverage',{headers:auth}),env);assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'no-store');const result=await r.json();assert.equal(d.writes(),before);return result.coverage;};
  let coverage=await get();assert.equal(coverage.players,2);assert.equal(coverage.presences,2);assert.equal(coverage.groups.others.players,1);
  d.execute('INSERT INTO user_app_players VALUES(?,?,?)',[owner,'arginelli','2026-12-12']);
  coverage=await get();assert.equal(coverage.players,2);assert.equal(coverage.presences,2);assert.equal(coverage.groups.main.players,2);
  for(const group of ['main','others']){
   const r=await worker.fetch(new Request('https://app/app/api/courtwatch-player?playerId=arginelli',{method:'DELETE',headers:{Origin:'https://app','Cf-Access-Authenticated-User-Email':'federico181099@gmail.com','X-CourtWatch-Group':group}}),env);
   assert.equal(r.status,200);
  }
  coverage=await get();assert.equal(coverage.players,1);assert.equal(coverage.presences,1);assert.equal(coverage.groups.others.players,0);
  d.execute("INSERT INTO manual_overrides(id,entity_type,entity_id,action,payload,active,created_at,updated_at) VALUES('hide-aila','player','aila','hide','{}',1,'2026-12-12','2026-12-12')");
  coverage=await get();assert.equal(coverage.players,1);assert.equal(coverage.presences,1);assert.equal(coverage.status,'complete');
 }finally{globalThis.fetch=original;d.close()}
});
test('coverage requires existing admin authentication before any D1 read',async()=>{
 const env={ADMIN_TOKEN:'test-only',DB:{prepare(){throw Error('must_not_read')}}};
 const response=await worker.fetch(new Request('https://app/admin/coverage'),env);assert.equal(response.status,401);
});
