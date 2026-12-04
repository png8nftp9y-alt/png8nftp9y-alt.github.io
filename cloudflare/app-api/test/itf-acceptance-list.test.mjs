import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import {itfAcceptanceListResponse} from '../lib/itf-acceptance-list.mjs';
const id='J-J30-SUI-2026-006';const document={version:1,circuit:'itf',competitionId:id,name:'J30 Agno',acquiredAt:'2026-10-28T12:00:00Z',kind:'last_nonempty_acquired_acceptance',entries:[{name:'Aila Zennaro',gender:'Girls',section:'Q',position:4,nationality:'ITA',ranking:1200},{name:'Other Player',gender:'Boys',section:'MD',position:1},{name:'Alternate Player',gender:'Girls',section:'A',position:2},{name:'Withdrawn Player',gender:'Girls',section:'W',position:null}]};
test('one tournament object supplies the archived roster without external ITF calls or database scans',async()=>{
 let reads=0;const response=await itfAcceptanceListResponse({get:async key=>{reads++;assert.equal(key,`itf/acceptance-lists/current/${id}.json`);return {size:1000,json:async()=>document}}},id.toLowerCase(),'girls');
 assert.equal(reads,1);assert.equal(response.status,200);assert.match(response.headers.get('Content-Type'),/text\/html/);assert.equal(response.headers.get('Cache-Control'),'no-store');
 const html=await response.text();for(const text of ['Boys','Girls','Qualificazioni','Alternates','Ritirati','Aila Zennaro','1200'])assert.ok(html.includes(text),text);
});
test('missing archive, temporary failure and invalid tournament remain distinguishable',async()=>{
 assert.equal((await itfAcceptanceListResponse({get:async()=>null},id)).status,404);
 assert.equal((await itfAcceptanceListResponse(null,id)).status,503);
 assert.equal((await itfAcceptanceListResponse({get:async()=>{throw Error('network')}},id)).status,503);
 assert.equal((await itfAcceptanceListResponse({get:()=>assert.fail('must not read')},'../../secret')).status,400);
 assert.equal((await itfAcceptanceListResponse({get:async()=>({json:async()=>({...document,competitionId:'OTHER'})})},id)).status,503);
});
test('all stored names/countries/genders are escaped and missing dates/positions are never invented',async()=>{
 const doc={...document,acquiredAt:null,name:'<script>bad</script>',entries:[{name:'<img src=x>',gender:'<svg>',nationality:'<bad>',section:'MD',position:null,ranking:null}]};
 const html=await (await itfAcceptanceListResponse({get:async()=>({json:async()=>doc})},id)).text();assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));assert.doesNotMatch(html,/Data di acquisizione|Acquisita il|Lista archiviata/);assert.match(html,/Ranking/);assert.ok(html.includes('—'));
});
test('ITF hero button points to the authenticated local archive for observed and catalogue tournaments',()=>{
 const source=fs.readFileSync(new URL('../../../v3.js',import.meta.url),'utf8'),ctx={URL,circuit:t=>t.circuit};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('function tournamentAcceptanceUrl('),source.indexOf('function itfAcceptanceListUrl(')),ctx);
 for(const extra of [{},{catalogueOnly:true},{entryStatus:'official_draw',drawConfirmed:true}])assert.equal(ctx.tournamentAcceptanceUrl({circuit:'itf',competitionId:id,itfAcceptanceAvailable:true,...extra}),'/app/api/tournament-acceptance-list?competitionId='+id);
 assert.equal(ctx.tournamentAcceptanceUrl({circuit:'itf',competitionId:'bad'}),'');assert.equal(ctx.tournamentAcceptanceUrl({circuit:'itf',competitionId:id,manualEvent:true}),'');
 assert.equal(ctx.tournamentAcceptanceUrl({circuit:'itf',competitionId:id}), '');
 const api=fs.readFileSync(new URL('../src/index.js',import.meta.url),'utf8');assert.ok(api.indexOf("apiPath==='/tournament-acceptance-list'")>api.indexOf("if(!user)return privateJson"));assert.match(api,/itfAcceptanceListResponse\(env\.ARCHIVE/);
});
test('real Worker route authenticates before reading the archive and needs no participant/opponent scan',async()=>{
 const {default:worker}=await import('../src/index.js'),{database}=await import('./search-sqlite-fixture.mjs');const d=database({identityMapping:true});let reads=0;
 try{
  const source=fs.readFileSync(new URL('../src/index.js',import.meta.url),'utf8'),email=source.match(/email:\s*['"]([^'"]+)['"]/)?.[1];assert.ok(email);
  const archive={get:async()=>{reads++;return {json:async()=>document}}};
  const url='https://courtwatch.example/app/api/tournament-acceptance-list?competitionId='+id+'&gender=girls';
  const unauthorized=await worker.fetch(new Request(url),{DB:d.db,ARCHIVE:archive});assert.equal(unauthorized.status,401);assert.equal(reads,0);
  const db={...d.db,prepare(sql){assert.doesNotMatch(sql,/\b(?:opponent_entry_profiles|match_participants)\b/i);return d.db.prepare(sql);}};
  const response=await worker.fetch(new Request(url,{headers:{'Cf-Access-Authenticated-User-Email':email}}),{DB:db,ARCHIVE:archive});assert.equal(response.status,200);assert.equal(reads,1);assert.match(await response.text(),/Aila Zennaro/);
 }finally{d.close();}
});

import {acceptanceListHtml,loadItfAcceptanceAvailability,decorateItfAcceptanceAvailability,withItfAcceptanceAvailability} from '../lib/itf-acceptance-list.mjs';
test('category tabs select one roster, default Boys, and hide archival annotations',()=>{
 const boys=acceptanceListHtml(document),girls=acceptanceListHtml(document,'girls');
 assert.match(boys,/Other Player/);assert.doesNotMatch(boys,/Aila Zennaro/);
 assert.match(girls,/Aila Zennaro/);assert.doesNotMatch(girls,/Other Player/);
 assert.match(girls,/gender=girls" aria-current="page"/);
 for(const html of [boys,girls])assert.doesNotMatch(html,/Lista archiviata|Ultima copia|Acquisita il|28\/10\/2026/);
 const onlyGirls=acceptanceListHtml({...document,entries:document.entries.filter(e=>e.gender==='Girls')});assert.match(onlyGirls,/Aila Zennaro/);
});
test('availability reads only the shared index once, coalesces requests and never offers absent lists',async()=>{
 let reads=0;const archive={get:async key=>{reads++;assert.equal(key,'itf/acceptance-lists/index.json');return {json:async()=>({version:1,tournaments:{[id]:{entries:4,hash:'a'.repeat(64)},'J-J30-FRA-2026-001':{entries:0,hash:'b'.repeat(64)}}})}}};
 const [a,b]=await Promise.all([loadItfAcceptanceAvailability(archive),loadItfAcceptanceAvailability(archive)]);assert.equal(reads,1);assert.deepEqual([...a],[id]);assert.deepEqual(a,b);
 const rows=decorateItfAcceptanceAvailability([{circuit:'itf',competitionId:id},{circuit:'itf',competitionId:'J-J30-FRA-2026-001'},{circuit:'tennis-europe'}],a);assert.equal(rows[0].itfAcceptanceAvailable,true);assert.equal(rows[1].itfAcceptanceAvailable,false);assert.ok(!('itfAcceptanceAvailable' in rows[2]));
 const result=await withItfAcceptanceAvailability(archive,{tournament:{circuit:'itf',competitionId:id}});assert.equal(result.tournament.itfAcceptanceAvailable,true);assert.equal(reads,1);
 for(const bad of [null,{get:async()=>null},{get:async()=>{throw Error('offline')}},{get:async()=>({json:async()=>({version:2})})}])assert.equal((await loadItfAcceptanceAvailability(bad)).size,0);
});
test('initial authenticated snapshot carries availability before the tournament hero renders',async()=>{
 const {default:worker}=await import('../src/index.js'),{database}=await import('./search-sqlite-fixture.mjs');const d=database({identityMapping:true});
 try{
  const user='user-federico-181099',player='fixture-acceptance-player';
  d.execute('INSERT INTO app_players(seq,id,payload) VALUES(?,?,?)',[1,player,JSON.stringify({id:player,name:'Fixture Player'})]);
  d.execute('INSERT INTO user_app_players VALUES(?,?,?)',[user,player,'2026-11-29']);
  for(const [seq,competitionId] of [[1,id],[2,'J-J30-FRA-2026-001']])d.execute('INSERT INTO app_tournaments(seq,player_id,competition_id,circuit,payload) VALUES(?,?,?,?,?)',[seq,player,competitionId,'itf',JSON.stringify({id:'fixture-'+seq,playerId:player,circuit:'itf',competitionId,name:'Fixture tournament',startDate:'2026-12-01',endDate:'2026-12-07'})]);
  let reads=0;const archive={get:async key=>{assert.equal(key,'itf/acceptance-lists/index.json');reads++;return {json:async()=>({version:1,tournaments:{[id]:{entries:4,hash:'a'.repeat(64)}}})}}};
  const response=await worker.fetch(new Request('https://test/app/api/app-snapshot?playerId='+player,{headers:{'Cf-Access-Authenticated-User-Email':'federico181099@gmail.com'}}),{DB:d.db,ARCHIVE:archive});
  assert.equal(response.status,200,await response.clone().text());const snapshot=await response.json();
  assert.equal(snapshot.tournaments.find(t=>t.competitionId===id).itfAcceptanceAvailable,true);
  assert.equal(snapshot.tournaments.find(t=>t.competitionId==='J-J30-FRA-2026-001').itfAcceptanceAvailable,false);assert.equal(reads,1);
 }finally{d.close();}
});

test('unavailable ranking renders an empty cell, without a dash or absent-rank label',()=>{
 const html=acceptanceListHtml({...document,entries:[{name:'Unranked Player',gender:'Boys',section:'MD',position:1,ranking:null,nationality:'ITA'},{name:'Ranked Player',gender:'Boys',section:'MD',position:2,ranking:469,nationality:'ITA'}]});
 assert.match(html,/<td>Unranked Player<\/td><td>ITA<\/td><td><\/td>/);
 assert.match(html,/<td>Ranked Player<\/td><td>ITA<\/td><td>469<\/td>/);
 assert.doesNotMatch(html,/—|No ranking|non classificato/);
});

test('dash is restricted to unranked entries; old nulls and unavailable values remain blank',async()=>{
 const entries=[{name:'Certified',ranking:null,rankingStatus:'unranked'},{name:'Unavailable',ranking:null,rankingStatus:'unavailable'},{name:'Legacy',ranking:null},{name:'Still ranked',ranking:100,rankingStatus:'unranked'}].map(e=>({...e,gender:'Girls',section:'MD',position:1}));
 const html=await(await itfAcceptanceListResponse({get:async()=>({json:async()=>({...document,entries})})},id,'girls')).text();
 for(const [name,rank] of [['Certified','-'],['Unavailable',''],['Legacy',''],['Still ranked','100']])assert.ok(html.includes(`<td>${name}</td><td>—</td><td>${rank}</td>`));
 assert.equal((html.match(/<td>-<\/td>/g)||[]).length,1);
});

test('historical archive null stays blank while explicit errors display N/A',async()=>{
 const entries=[{name:'Historical',ranking:null},{name:'NoRank',ranking:null,rankingStatus:'unranked'},{name:'Error',ranking:null,rankingStatus:'error'},{name:'Valid',ranking:469,rankingStatus:'error'}].map(e=>({...e,gender:'Girls',section:'MD',position:1}));
 const html=await(await itfAcceptanceListResponse({get:async()=>({json:async()=>({...document,entries})})},id,'girls')).text();
 for(const [name,label] of [['Historical',''],['NoRank','-'],['Error','N/A'],['Valid','469']])assert.ok(html.includes(`<td>${name}</td><td>—</td><td>${label}</td>`));
});
