import {readFileSync} from 'node:fs';
import {publishPartialRanking} from '../lib/itf-junior-ranking-partial.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {progressiveSnapshot} from '../lib/progressive-snapshot.mjs';
import worker from '../src/index.js';
import {database} from './search-sqlite-fixture.mjs';
const read=async reader=>JSON.parse(new TextDecoder().decode((await reader.read()).value).trim());
test('real API publishes current registrations and recent Agenda before blocked old history, then completes the same stream',async()=>{
 const d=database({identityMapping:true});let release,fullStarted=false,block=true;
 const gate=new Promise(resolve=>release=resolve);
 try{
  await d.query(readFileSync(new URL('../migrations/0022_opponent_entry_profiles.sql',import.meta.url),'utf8'));
  const owner='user-federico-181099',card='123456789',p={id:'cw-fast',name:'Fast Player',userAdded:true,sourceKey:'fitp|'+card,sourceCircuit:'fitp',sourcePlayerId:card,membershipCard:card};
  d.execute('INSERT INTO user_app_player_additions VALUES(?,?,?,?,?)',[owner,p.id,p.sourceKey,JSON.stringify(p),'2026-01-01']);d.execute('INSERT INTO user_app_other_players VALUES(?,?,?)',[owner,p.id,'2026-01-01']);
  const today=new Date().toISOString().slice(0,10),event={competitionId:'BRALLO',name:'Recovered Brallo',startDate:'2026-08-02',endDate:'2026-08-08',entryStatus:'iscritto'};
  d.execute('INSERT INTO opponent_entry_profiles VALUES(?,?,?,?,?,?)',['fitp',card,'fast player',p.name,JSON.stringify({circuit:'fitp',sourcePlayerId:card,tournaments:[event],withdrawnTournaments:[{competitionId:'CANCELLED',name:'Cancelled event',startDate:today,endDate:today,status:'withdrawn',entryStatus:'withdrawn'}]}),today]);
  await d.query(`INSERT INTO tournaments VALUES('history-event','fitp','HISTORY','2026-01-01','${today}','{}');INSERT INTO matches VALUES('past-match','history-event','fitp','2026-01-02','{"event":"SM","score":"6-1 6-2"}');INSERT INTO matches VALUES('current-match','history-event','fitp','${today}','{"event":"SM","score":"6-4 6-3"}');`);
  for(const mid of ['past-match','current-match']){d.execute('INSERT INTO match_participants VALUES(?,?,?,?,?,?,?,?,?)',[mid,'self',card,p.name,'fast player','ITA',0,1,'{}']);d.execute('INSERT INTO match_participants VALUES(?,?,?,?,?,?,?,?,?)',[mid,'other','987654321','Other Player','other player','ITA',1,0,'{}']);}
  function wrap(stmt,sql){return new Proxy(stmt,{get(t,k){const v=t[k];if(k==='bind')return(...args)=>{const bound=v.apply(t,args);let full=false;try{full=sql.includes('candidate_matches AS MATERIALIZED')&&JSON.parse(args[0]).some(q=>q.since===null)}catch{}return new Proxy(bound,{get(b,key){const value=b[key];if(key==='all'&&full&&block)return async()=>{fullStarted=true;await gate;return value.call(b)};return typeof value==='function'?value.bind(b):value}})};return typeof v==='function'?v.bind(t):v}})}
  const DB={prepare:sql=>wrap(d.db.prepare(sql),sql),batch:s=>d.db.batch(s)},request=(stream,range='')=>worker.fetch(new Request('https://example.test/app/api/app-snapshot'+(stream?'?streamRankings=1':'')+range,{headers:{'Cf-Access-Authenticated-User-Email':'federico181099@gmail.com','X-CourtWatch-Group':'others'}}),{DB});
  const writes=d.writes(),response=await request(true),reader=response.body.getReader(),first=await read(reader);
  assert.equal(first.type,'snapshot');assert.equal(first.historyPending,true);assert(first.data.tournaments.some(t=>t.competitionId==='BRALLO'));assert.equal(first.data.tournaments.find(t=>t.competitionId==='CANCELLED').status,'withdrawn');assert(first.data.matches.some(m=>m.matchId==='current-match'));assert.equal(first.data.matches.some(m=>m.matchId==='past-match'),false);
  await new Promise(resolve=>setImmediate(resolve));assert.equal(fullStarted,true,'old history is pending, not blocking the first response');block=false;release();
  const history=await read(reader);assert.equal(history.type,'history');assert(history.data.matches.some(m=>m.matchId==='past-match'));assert(history.data.matches.some(m=>m.matchId==='current-match'));assert.equal((await read(reader)).type,'rankings');assert.equal((await reader.read()).done,true);
  const expected=await(await request(false)).json();assert.deepEqual(history.data.matches,expected.matches);assert.deepEqual(history.data.tournaments,expected.tournaments);assert.equal(d.writes(),writes);
  block=true;fullStarted=false;
  const focused=await request(true,'&view=agenda&from=2026-01-02&until=2026-01-02'),focusedReader=focused.body.getReader(),day=await read(focusedReader);
  assert.equal(day.type,'snapshot');assert.equal(day.historyPending,undefined);assert.equal(day.data.matchHistoryComplete,false);assert(day.data.matches.some(m=>m.matchId==='past-match'));assert.equal(day.data.matches.some(m=>m.matchId==='current-match'),false);
  assert.equal((await read(focusedReader)).type,'rankings');assert.equal((await focusedReader.read()).done,true);assert.equal(fullStarted,false,'focused navigation must not launch every old history');
  const invalid=await request(true,'&view=agenda&from=2026-02-31&until=2026-02-31');assert.equal(invalid.status,400);
 }finally{release?.();d.close()}
});
test('complete tournaments/matches are delivered before blocked rankings, on the same uncached response',async()=>{
 let finish;const gate=new Promise(resolve=>finish=resolve);
 const snapshot={group:'others',players:[{id:'p',name:'Player',nationality:'ITA'}],tournaments:[{id:'t'}],matches:[{id:'m',playerId:'p',score:'6-1 6-2'}]};
 const response=progressiveSnapshot(snapshot,async()=>{await gate;return{...snapshot,players:[{...snapshot.players[0],tennisEuropeRanking:'n°10'}]}});
 assert.equal(response.headers.get('Cache-Control'),'no-store');const reader=response.body.getReader();
 const first=await read(reader);assert.equal(first.type,'snapshot');assert.deepEqual(first.data,snapshot);
 finish();const second=await read(reader);assert.equal(second.type,'rankings');assert.equal(second.data.players[0].tennisEuropeRanking,'n°10');assert.equal(second.data.players[0].name,undefined);assert.equal(second.data.matches[0].score,undefined);assert.equal(second.data.tournaments,undefined);assert.equal((await reader.read()).done,true);
});
test('a ranking failure retains the complete first response and emits no private error details',async()=>{
 const response=progressiveSnapshot({group:'main',players:[],matches:[],tournaments:[{id:'kept'}]},async()=>{throw Error('private SQL details')});
 const reader=response.body.getReader();assert.equal((await read(reader)).data.tournaments[0].id,'kept');assert.deepEqual(await read(reader),{type:'rankings_error'});assert.equal((await reader.read()).done,true);
});
test('real full snapshot returns before ranking SELECT resolves; final fields match ordinary JSON with zero writes',async t=>{
 // Exercise the G14 publication in its own season, including the real API date defaults.
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-11-15T14:00:00Z')});
 const d=database({identityMapping:true});let release,block=false,rankingStarted=false;
 try{
  await d.query(readFileSync(new URL('../lib/itf-junior-ranking-schema.sql',import.meta.url),'utf8'));
  await publishPartialRanking({category:'G',status:'partial',rankingDate:'2026-11-09',capturedAt:'2026-11-15T13:00:00Z',total:1000,items:[{playerId:800000001,rank:321,points:100,playerGivenName:'Case',playerFamilyName:'Player',playerNationalityCode:'ITA',gender:'F'}]},{query:sql=>d.query(sql),execute:sql=>d.query(sql.join('\n'))});
  const owner='user-federico-181099',p={id:'cw-progressive',name:'Case Player',sex:'F',birthYear:2012,userAdded:true,sourceKey:'itf|id:800000001',sourceCircuit:'itf',sourcePlayerId:'800000001',worldTennisId:'800000001'};
  d.execute('INSERT INTO user_app_player_additions VALUES(?,?,?,?,?)',[owner,p.id,p.sourceKey,JSON.stringify(p),'2026-11-03']);
  for(const table of ['user_app_players','user_app_other_players'])d.execute(`INSERT INTO ${table} VALUES(?,?,?)`,[owner,p.id,'2026-11-03']);
  d.execute('INSERT INTO tennis_europe_ranking_history(profile_id,ranking_date,publication_id,week_label,category,ranking,display_name,normalized_name,source_url,captured_at) VALUES(?,?,?,?,?,?,?,?,?,?)',['profile','2026-11-03','pub','week','G14',10,p.name,'case player','https://example.test','2026-11-03']);
  function wrap(statement,sql){return new Proxy(statement,{get(t,k){const v=t[k];if(k==='bind')return(...args)=>wrap(v.apply(t,args),sql);if(k==='all'&&block&&sql.includes('FROM tennis_europe_ranking_history WHERE normalized_name IN'))return async(...args)=>{rankingStarted=true;await new Promise(resolve=>release=resolve);return v.apply(t,args)};return typeof v==='function'?v.bind(t):v;}})}
  const DB={prepare:sql=>wrap(d.db.prepare(sql),sql),batch:s=>d.db.batch(s)};
  const request=(group,stream)=>worker.fetch(new Request('https://example.test/app/api/app-snapshot'+(stream?'?streamRankings=1':''),{headers:{'Cf-Access-Authenticated-User-Email':'federico181099@gmail.com','X-CourtWatch-Group':group}}),{DB});
  const before=d.writes();
  for(const group of ['main','others']){
   block=false;const expected=await(await request(group,false)).json();
   block=true;rankingStarted=false;const response=await request(group,true);assert.equal(response.status,200);const reader=response.body.getReader(),first=await read(reader);
   assert.equal(first.type,'snapshot');assert.deepEqual(first.data.tournaments,expected.tournaments);assert.deepEqual(first.data.matches,expected.matches);assert.equal(first.data.group,group);
   const history=await read(reader);assert.equal(history.type,'history');assert.deepEqual(history.data.matches,expected.matches);assert.deepEqual(history.data.tournaments,expected.tournaments);await new Promise(resolve=>setImmediate(resolve));assert.equal(rankingStarted,true);release();const frame=await read(reader);assert.equal(frame.type,'rankings');assert.equal(frame.data.players[0].itfJuniorRanking.ranking,321);assert.equal(frame.data.players[0].itfJuniorRanking.partial,true);assert.deepEqual(frame.data.players[0].itfJuniorRanking,expected.players[0].itfJuniorRanking);assert.equal(frame.data.players[0].tennisEuropeRanking,expected.players[0].tennisEuropeRanking);assert.deepEqual(frame.data.players[0].tennisEuropeRankings,expected.players[0].tennisEuropeRankings);assert.deepEqual(frame.data.players[0].tennisEuropeLatestRankingDates,expected.players[0].tennisEuropeLatestRankingDates);await reader.cancel();
  }
  assert.equal(d.writes(),before);
 }finally{release?.();d.close()}
});
