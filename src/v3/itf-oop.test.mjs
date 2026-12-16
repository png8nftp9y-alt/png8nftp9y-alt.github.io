import {createOopReader} from './itf-oop-http.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {acquireOop,parseOopDays,parseOopDay,fetchOopJson} from './itf-oop-source.mjs';
import {OopPublisher} from './itf-oop-store.mjs';
import {runOop,selectOopTournaments,historicalOopCatalogue} from './run-itf-oop.mjs';
import {readItfOop,oopBucket,oopBucketKey,ITF_OOP_PREFIX,mergeItfOopMatches} from '../../cloudflare/app-api/lib/itf-oop.mjs';
// Synthetic contract fixture. Field names verified in the official ITF React OOP.
const tournament={competitionId:'J-J30-ITA-2026-001',tournamentName:'Contract fixture',sourceUrl:'https://www.itftennis.com/en/tournament/j30-test/ita/2026/j-j30-ita-2026-001/',startDate:'2026-12-14',endDate:'2026-12-20'};
const player=(id,givenName)=>({playerId:42,givenName,familyName:'Fixture',nationality:'ITA',profileLink:`/en/players/${givenName.toLowerCase()}-fixture/${id}/ita/jt/s/overview/`});
const raw=(schedule='Starting at 09:00',score=false)=>[{courtName:'Court 1',matches:[{matchId:123,eventDesc:'Boys Singles',eventClassificationCode:'Q',roundGroupDesc:'First Round',matchNumber:1,schedule,resultStatusCode:score?'RET':'',playStatusCode:score?'':'NP',teams:[{players:[player('800123456','First'),null],scores:score?[{score:6,losingScore:null}]:[null],isWinner:score,seeding:2,entryStatus:'WC'},{players:[player('800123457','Second'),null],scores:score?[{score:4,losingScore:null}]:[null],isWinner:false}]}]}];
const days=[{orderOfPlayDayId:101,playDateString:'Monday 14 December 2026'}];
const snapshot=(schedule,score)=>({competitionId:tournament.competitionId,days:parseOopDays(days),matches:parseOopDay(raw(schedule,score),tournament,parseOopDays(days)[0],'2026-12-14T08:00:00Z')});
function memory(){const data=new Map(),puts=[];return {data,puts,async get(key){return structuredClone(data.get(key)||null);},async put(key,value){puts.push(key);data.set(key,structuredClone(value));}};}
const official=async url=>url.includes('GetOrderOfPlayDays')?days:raw();
test('official API contract, dates, court, relative times and results come from OOP',async()=>{
 const calls=[],result=await acquireOop(tournament,{get:async u=>{calls.push(u);return official(u);}});
 assert.match(calls[0],/GetOrderOfPlayDays\?tournamentKey=j-j30/);assert.match(calls[1],/GetOrderOfPlay\?orderOfPlayDayId=101$/);assert.ok(calls.every(u=>!u.includes('Drawsheet')));
 assert.equal(result.matches[0].date,'2026-12-14');assert.equal(result.matches[0].time,'09:00');assert.equal(result.matches[0].court,'Court 1');
 assert.equal(snapshot('Not before 2:30 PM',true).matches[0].time,'14:30');assert.equal(snapshot('Not before 2:30 PM',true).matches[0].notBefore,true);
 assert.equal(snapshot('Followed by',false).matches[0].time,'');assert.equal(snapshot('Followed by',false).matches[0].followedBy,true);
 assert.equal(snapshot('After rest',false).matches[0].afterRest,true);assert.equal(snapshot('TBA',false).matches[0].time,'');
 assert.equal(snapshot('09:00',true).matches[0].score,'6-4');assert.equal(snapshot('09:00',true).matches[0].retired,true);
 assert.throws(()=>parseOopDays([{orderOfPlayDayId:1,playDateString:'14 December'}]),/unrecognized_date/);
 assert.throws(()=>parseOopDay({},tournament,parseOopDays(days)[0],''),/invalid_courts/);
});
test('double teams and score perspective remain correct for both teammates',async()=>{
 const fixture=raw('09:00',true);fixture[0].matches[0].teams[0].players[1]=player('800123458','Partner');
 const rows=parseOopDay(fixture,tournament,parseOopDays(days)[0],'2026-12-14T08:00:00Z'),store=memory(),pub=new OopPublisher(store,'live');
 await pub.publish({...snapshot(),matches:rows});
 const bucket={get:async key=>store.data.has(key)?{json:async()=>store.data.get(key)}:null};
 const result=await readItfOop(bucket,[{id:'one',name:'First'},{id:'two',name:'Second'},{id:'partner',name:'Partner'}],p=>({one:'800123456',two:'800123457',partner:'800123458'})[p.id]);
 assert.equal(result.matches.length,3);assert.equal(result.matches[0].partner,'Partner Fixture');assert.equal(result.matches[0].matchType,'doubles');
 assert.equal(result.matches[1].score,'4-6');assert.equal(result.matches[1].won,false);assert.equal(result.matches[2].won,true);
});
test('changed programs are reread; unchanged data cause no additional writes',async()=>{
 const store=memory(),pub=new OopPublisher(store,'live');await pub.publish(snapshot('09:00',false));await pub.checkpoint();const count=store.puts.length;
 const same=snapshot('09:00',false);same.matches[0].observedAt='2026-12-14T10:00:00Z';assert.equal(await pub.publish(same),false);await pub.checkpoint();assert.equal(store.puts.length,count);
 await pub.publish(snapshot('11:00',true));await pub.checkpoint();assert.ok(store.puts.length>count);assert.equal(store.data.get(oopBucketKey('live',oopBucket('800123456'))).players['800123456'][0].score,'6-4');
});
test('one batch coalesces shared player buckets across tournaments into one write',async()=>{
 const store=memory(),pub=new OopPublisher(store,'live',null,{defer:true}),first=snapshot('09:00',false),second=snapshot('11:00',false);
 second.competitionId='J-J30-ITA-2026-002';second.matches=second.matches.map(m=>({...m,competitionId:second.competitionId}));
 await pub.publish(first);await pub.publish(second);assert.equal(store.puts.length,0);await pub.checkpoint();
 const key=oopBucketKey('live',oopBucket('800123456'));assert.equal(store.puts.filter(k=>k===key).length,1);assert.equal(store.data.get(key).players['800123456'].length,2);
});
test('disappearing source data or failed acquisition preserve the last good publication',async()=>{
 const store=memory(),pub=new OopPublisher(store,'live');await pub.publish(snapshot('09:00',true));await pub.checkpoint();const before=JSON.stringify([...store.data].filter(([key])=>!key.endsWith('/status.json')));
 await assert.rejects(()=>pub.publish({...snapshot(),matches:[]}),/disappeared/);assert.equal(JSON.stringify([...store.data].filter(([key])=>!key.endsWith('/status.json'))),before);
 await assert.rejects(()=>pub.publish(snapshot('09:00',false)),/completed_result_disappeared/);assert.equal(JSON.stringify([...store.data].filter(([key])=>!key.endsWith('/status.json'))),before);
 await assert.rejects(()=>acquireOop(tournament,{previousDays:['101'],get:async()=>[]}),/days_disappeared/);
 const result=await runOop({mode:'live',liveRetryDelays:[],store,get:async()=>{throw Error('HTTP403');},catalogue:{tournaments:[tournament]},today:'2026-12-14'});
 assert.equal(result.status,'red');assert.equal(JSON.stringify([...store.data].filter(([key])=>!key.endsWith('/status.json'))),before);
});
test('history and live use independent objects; older history cannot overwrite newer live',async()=>{
 const store=memory(),live=new OopPublisher(store,'live'),history=new OopPublisher(store,'history');
 const old=snapshot('09:00',false);old.matches[0].observedAt='2026-12-13T23:00:00Z';await history.publish(old);await live.publish(snapshot('11:00',true));
 const bucket={get:async key=>store.data.has(key)?{json:async()=>store.data.get(key)}:null};
 const result=await readItfOop(bucket,[{id:'watch',name:'First'}],()=> '800123456');assert.equal(result.matches.length,1);assert.equal(result.matches[0].time,'11:00');assert.equal(result.matches[0].won,true);
 const merged=mergeItfOopMatches([{id:'legacy',matchId:'legacy',sourceMatchId:'123',playerId:'watch',competitionId:tournament.competitionId,circuit:'itf',rank:4}],result.matches);
 assert.equal(merged.length,1);assert.equal(merged[0].id,'legacy');assert.equal(merged[0].rank,4);assert.equal(merged[0].score,'6-4');
});
test('history discovers the missing calendar interval from December 2025 and resumes batches',async()=>{
 const historyTournament={...tournament,startDate:'2025-12-18',endDate:'2025-12-24'};
 const urls=[],catalogue=await historicalOopCatalogue({today:'2026-12-14',get:async url=>{urls.push(url);return {totalItems:1,items:[{tournamentKey:historyTournament.competitionId,tournamentLink:historyTournament.sourceUrl,startDate:historyTournament.startDate,endDate:historyTournament.endDate}]};}});
 assert.equal(new URL(urls[0]).searchParams.get('dateFrom'),'2025-12-04');assert.equal(catalogue.coverageFrom,'2025-12-18');
 const store=memory();await store.put(`${ITF_OOP_PREFIX}/history/catalogue.json`,{...catalogue,tournaments:[historyTournament]});
 const get=async url=>url.includes('GetOrderOfPlayDays')?[{orderOfPlayDayId:1,playDateString:'18 December 2025'}]:raw();
 const first=await runOop({mode:'history',store,get,today:'2026-12-14'});assert.equal(first.historyComplete,true);
 const count=store.puts.length;const second=await runOop({mode:'history',store,get:()=>{throw Error('Must not refetch complete history');},today:'2026-12-14'});assert.equal(second.selected,0);assert.equal(store.puts.length,count);
 const state=store.data.get(`${ITF_OOP_PREFIX}/history/checkpoint.json`);assert.equal(state.competitions[historyTournament.competitionId].status,'complete');
});
test('unavailable historic OOP is an explicit gap, never a completed recovery',async()=>{
 const store=memory();await store.put(`${ITF_OOP_PREFIX}/history/catalogue.json`,{version:1,coverageFrom:'2025-12-18',coverageUntil:'2026-12-13',tournaments:[{...tournament,startDate:'2026-12-01',endDate:'2026-12-07'}]});
 const result=await runOop({mode:'history',store,get:async()=>[],today:'2026-12-14'});assert.equal(result.status,'partial');assert.equal(result.historyComplete,false);assert.equal(result.gaps.length,1);
});
test('live has no dependency on T-1 tasks and includes T-1 plus final-result grace',()=>{
 const values=[{...tournament,startDate:'2026-12-15'},{...tournament,startDate:'2026-12-16'}];
 assert.equal(selectOopTournaments(values,'live','2026-12-14').length,1);
});
test('authorized source errors are visible and HTML cannot be interpreted as empty JSON',async()=>{
 await assert.rejects(()=>fetchOopJson('https://www.itftennis.com/tennis/api/TournamentApi/GetOrderOfPlay?orderOfPlayDayId=1','',{env:{ITF_ACQUISITION_URL:'https://acquirer.invalid/v1/fetch',ITF_ACQUIRER_TOKEN:'fixture'},fetcher:async()=>Response.json({ok:false,status:403,responseKind:'incapsula_challenge'})}),/access_protected/);
});
test('live is registered in workflow diagnostics, monitoring and the watchdog',async()=>{
 const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
 assert.match(await read('cloudflare/watchdog/src/scheduler.mjs'),/id: "itf-oop-live", workflow: "courtwatch-itf-oop-live.yml"/);
 assert.match(await read('cloudflare/app-api/lib/admin-operational-workflows.mjs'),/courtwatch-itf-oop-live.yml/);
 assert.match(await read('src/v3/operational-workflow-status.mjs'),/courtwatch-itf-oop-live.yml/);
});

test('HTTP 200 security page is terminal protection, with endpoint evidence and no false unpublished state',async()=>{
 let calls=0;const failures=[];
 const read=(url,sourceUrl)=>fetchOopJson(url,sourceUrl,{env:{},fetcher:async()=>{calls++;return new Response('<html><script src="/_Incapsula_Resource?fixture"></script></html>',{status:200,headers:{'content-type':'text/html'}});}});
 const reader=createOopReader({read,sleep:async()=>{},onFailure:event=>failures.push(event)});
 await assert.rejects(()=>acquireOop(tournament,{get:reader}),error=>{
  assert.equal(error.message,'itf_oop_access_protected');assert.equal(error.diagnostic.stage,'days_inventory');assert.equal(error.diagnostic.status,200);assert.equal(error.diagnostic.responseKind,'security_challenge');assert.equal(error.diagnostic.acquirerConfigured,false);return true;
 });
 assert.equal(calls,1);assert.equal(failures[0].retry,false);
});
test('only the transient failed OOP request is retried and completed responses remain cached',async()=>{
 const calls=new Map(),pauses=[],url='https://www.world.tennis/tennis/api/TournamentApi/GetOrderOfPlay?orderOfPlayDayId=102';
 const reader=createOopReader({sleep:async n=>pauses.push(n),read:(u,s)=>fetchOopJson(u,s,{env:{},fetcher:async request=>{
  calls.set(request,(calls.get(request)||0)+1);
  if(request===url&&calls.get(request)===1)return new Response('unavailable',{status:503});
  return Response.json(request.includes('GetOrderOfPlayDays')?[...days,{orderOfPlayDayId:102,playDateString:'15 December 2026'}]:raw());
 }})});
 await acquireOop(tournament,{get:reader});await acquireOop(tournament,{get:reader});
 assert.equal([...calls].find(([u])=>u.includes('GetOrderOfPlayDays'))[1],1);
 assert.equal([...calls].find(([u])=>u.endsWith('orderOfPlayDayId=101'))[1],1);
 assert.equal(calls.get(url),2);assert.equal(pauses.length,1);assert.equal(reader.stats.retries,1);
});
test('cancelled tournament is excluded and the full final three-day window is preserved',()=>{
 const ended={...tournament,startDate:'2026-12-07',endDate:'2026-12-11'};
 const cancelled={...ended,tournamentName:'J30 Fixture (CANCELLED)'};
 assert.equal(selectOopTournaments([ended,cancelled],'live','2026-12-14').length,1);
 assert.equal(selectOopTournaments([ended],'live','2026-12-15').length,0);
 assert.equal(selectOopTournaments([cancelled],'history','2026-12-14').length,0);
 assert.equal(selectOopTournaments([{...cancelled,sourceUrl:cancelled.sourceUrl.replace('www.itftennis.com','www.world.tennis')}],'live','2026-12-14').length,0);
});
test('only an official empty day array is unpublished; protection preserves last good data and stays red',async()=>{
 const store=memory();
 const empty=await runOop({mode:'live',liveRetryDelays:[],store,get:async()=>[],catalogue:{tournaments:[tournament]},today:'2026-12-14'});
 assert.equal(empty.status,'green');assert.equal(empty.processed.length,0);assert.equal(empty.unpublished[0].evidence,'official_GetOrderOfPlayDays_empty_array');
 const result=await runOop({mode:'live',liveRetryDelays:[],store,get:(url,s)=>fetchOopJson(url,s,{env:{},fetcher:async()=>new Response('<script src="/_Incapsula_Resource"></script>',{headers:{'content-type':'text/html'}})}),catalogue:{tournaments:[tournament]},today:'2026-12-14',onSourceFailure:()=>{}});
 assert.equal(result.status,'red');assert.equal(result.unpublished.length,0);assert.equal(result.failures[0].diagnostic.stage,'days_inventory');assert.equal(result.bucketWrites,1); // The only write is the small monitoring object.
});
test('null, malformed JSON, HTML and partial acquirer configuration are never accepted as unpublished OOP',async()=>{
 for(const body of ['null','<html>Unavailable</html>','bad json']){
  await assert.rejects(()=>acquireOop(tournament,{get:(url,s)=>fetchOopJson(url,s,{env:{},fetcher:async()=>new Response(body)})}));
 }
 await assert.rejects(()=>fetchOopJson('https://www.itftennis.com/tennis/api/TournamentApi/GetOrderOfPlayDays?tournamentKey=j-test','',{env:{ITF_ACQUISITION_URL:'https://fixture.invalid/v1/fetch'},fetcher:()=>{throw Error('Must not call an incompletely configured service');}}),/configuration_incomplete/);
});

test('OOP browser transport reuses one normal session and closes it without an external acquirer',async()=>{
 const {createOopBrowserSource}=await import('./itf-oop-browser.mjs');
 const counts={launch:0,context:0,page:0,goto:0,api:0,close:0};let current='';
 const page={goto:async url=>{counts.goto++;current=url;return {status:()=>200};},url:()=>current,title:async()=> 'ITF Tournament',locator:selector=>selector==='body'?{innerText:async()=> 'Official ITF tournament information'}:{waitFor:async()=>{}},evaluate:async(fn,arg)=>{counts.api++;assert.match(arg.url,/^https:\/\/www\.world\.tennis\/tennis\/api\/TournamentApi\//);return {status:200,ok:true,contentType:'application/json',text:'[]'};}};
 const source=await createOopBrowserSource({settle:async()=>{},launch:async()=>{counts.launch++;return {newContext:async options=>{counts.context++;assert.deepEqual(options,{locale:'en-GB',timezoneId:'Europe/Rome'});return {newPage:async()=>{counts.page++;return page;}};},close:async()=>{counts.close++;}};}});
 const api='https://www.itftennis.com/tennis/api/TournamentApi/';
 await source.read(api+'GetOrderOfPlayDays?tournamentKey='+tournament.competitionId.toLowerCase(),tournament.sourceUrl);
 await source.read(api+'GetOrderOfPlay?orderOfPlayDayId=101',tournament.sourceUrl);
 await source.close();assert.deepEqual(counts,{launch:1,context:1,page:1,goto:1,api:2,close:1});
});
test('visible browser protection stops before any OOP API call or further navigation',async()=>{
 const {createOopBrowserSource}=await import('./itf-oop-browser.mjs');let navigations=0,api=0;
 const page={goto:async()=>{navigations++;return {status:()=>200};},title:async()=> 'Request unsuccessful',locator:()=>({innerText:async()=> 'Incapsula incident ID: fixture'}),evaluate:async()=>{api++;throw Error('Must not read protected content');}};
 const source=await createOopBrowserSource({settle:async()=>{},launch:async()=>({newContext:async()=>({newPage:async()=>page}),close:async()=>{}})});
 const reader=createOopReader({read:source.read,sleep:async()=>{},onFailure:()=>{}});
 await assert.rejects(()=>reader('https://www.itftennis.com/tennis/api/TournamentApi/GetOrderOfPlayDays?tournamentKey='+tournament.competitionId.toLowerCase(),tournament.sourceUrl),e=>e.message==='itf_oop_access_protected'&&e.diagnostic.transport==='browser_session'&&e.diagnostic.stage==='landing_page');
 assert.equal(navigations,1);assert.equal(api,0);await source.close();
});
test('browser API challenge remains a terminal error with no alternate transport',async()=>{
 const {createOopBrowserSource}=await import('./itf-oop-browser.mjs');let api=0;
 const page={goto:async()=>({status:()=>200}),url:()=>tournament.sourceUrl.replace('www.itftennis.com','www.world.tennis'),title:async()=> 'ITF',locator:s=>s==='body'?{innerText:async()=> 'Official tournament'}:{waitFor:async()=>{}},evaluate:async()=>{api++;return {status:200,ok:true,contentType:'text/html',text:'<script src="/_Incapsula_Resource"></script>'};}};
 const source=await createOopBrowserSource({settle:async()=>{},launch:async()=>({newContext:async()=>({newPage:async()=>page}),close:async()=>{}})});
 const reader=createOopReader({read:source.read,sleep:async()=>{},onFailure:()=>{}});
 await assert.rejects(()=>reader('https://www.itftennis.com/tennis/api/TournamentApi/GetOrderOfPlayDays?tournamentKey='+tournament.competitionId.toLowerCase(),tournament.sourceUrl),e=>e.message==='itf_oop_access_protected'&&e.diagnostic.transport==='browser_session');
 assert.equal(api,1);await source.close();
});
test('OOP browser validates official endpoints, tournament ownership and source pages',async()=>{
 const {oopBrowserLocation}=await import('./itf-oop-browser.mjs');
 const api='https://www.itftennis.com/tennis/api/TournamentApi/';
 for(const endpoint of ['https://outside.invalid/tennis/api/TournamentApi/GetOrderOfPlay?orderOfPlayDayId=1',api+'GetDrawsheet?x=1',api+'GetOrderOfPlayDays?tournamentKey=j-wrong',api+'GetOrderOfPlay?orderOfPlayDayId=not-a-day'])assert.throws(()=>oopBrowserLocation(endpoint,tournament.sourceUrl));
 assert.throws(()=>oopBrowserLocation(api+'GetOrderOfPlay?orderOfPlayDayId=1','https://outside.invalid/'));
 assert.equal(oopBrowserLocation(api+'GetCalendar?circuitCode=JT','https://www.itftennis.com/en/tournament-calendar/world-tennis-tour-juniors-calendar/').api,api.replace('www.itftennis.com','www.world.tennis')+'GetCalendar?circuitCode=JT');
});
test('both ITF OOP workflows select the browser transport used by the draw engine',async()=>{
 for(const mode of ['live','history']){
  const workflow=await readFile(new URL(`../../.github/workflows/courtwatch-itf-oop-${mode}.yml`,import.meta.url),'utf8');
  assert.match(workflow,/ITF_OOP_TRANSPORT: browser/);assert.match(workflow,/npm ci --ignore-scripts/);assert.match(workflow,/google-chrome --version/);
 }
});

test('OOP uses the canonical World Tennis origin already used by junior rankings',async()=>{
 const {canonicalOopUrl,OOP_API}=await import('./itf-oop-site.mjs');
 const {oopBrowserLocation}=await import('./itf-oop-browser.mjs');
 assert.equal(new URL(OOP_API).origin,'https://www.world.tennis');
 assert.equal(canonicalOopUrl(tournament.sourceUrl),tournament.sourceUrl.replace('www.itftennis.com','www.world.tennis'));
 assert.equal(oopBrowserLocation('https://www.itftennis.com/tennis/api/TournamentApi/GetOrderOfPlayDays?tournamentKey='+tournament.competitionId.toLowerCase(),tournament.sourceUrl).page,canonicalOopUrl(tournament.sourceUrl));
 assert.equal(selectOopTournaments([{...tournament,sourceUrl:canonicalOopUrl(tournament.sourceUrl)}],'live','2026-12-14').length,1);
 for(const value of ['https://www.world.tennis.evil.invalid/en/tournament/','http://www.world.tennis/en/tournament/','https://user:pass@www.world.tennis/en/tournament/'])assert.throws(()=>canonicalOopUrl(value));
});
test('canonical ITF profile links retain native identities for OOP and Agenda ownership',async()=>{
 const {officialItfPlayerId}=await import('../../cloudflare/app-api/lib/itf-oop.mjs');
 const {officialPlayerUrl,playerCircuitIdentities}=await import('../../cloudflare/app-api/lib/player-circuit-profiles.mjs');
 const url='https://www.world.tennis/en/players/first-fixture/800123456/ita/jt/s/overview/';
 assert.equal(officialItfPlayerId({playerId:42,profileLink:url}),'800123456');
 assert.equal(officialPlayerUrl('itf',{profileUrl:url}),url);
 assert.deepEqual(playerCircuitIdentities({circuitProfiles:[{circuit:'itf',url}]}),[{circuit:'itf',profileId:'800123456'}]);
 assert.throws(()=>officialItfPlayerId({playerId:'800999999',profileLink:url}),/identity_conflict/);
});
