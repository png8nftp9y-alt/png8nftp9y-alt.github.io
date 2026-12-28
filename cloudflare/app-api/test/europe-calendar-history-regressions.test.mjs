import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {personalLiveEntry} from '../lib/personal-live-entry.mjs';
import {canonicalEuropeDoublesSources,historyFromSources} from '../lib/personal-tennis-europe-history.mjs';
import {fitpClubLocation} from '../lib/fitp-club-location.mjs';
import {parseFitpSheet,enrichFitpMetadata} from '../lib/fitp-player-metadata.mjs';
import {fetchTournamentPresentation} from '../lib/personal-tournament-presentation.mjs';
import {searchWindow} from '../../../src/v3/tennis-europe-search-window.mjs';
import worker from '../src/index.js';import {database} from './search-sqlite-fixture.mjs';
const vilas='867E61DA-051E-42C7-B7D6-9CDFE5EE74D9',ferrero='C9BF81D2-4FEB-4A5D-B408-F6ED8124E5F0';
const ids=['3692d252-43b5-43eb-801a-83cd853bc620','875ca69e-f501-479c-8159-a6ce76f27a39','6dd08573-8d14-4459-a3b2-808d734b9223','5765bc98-db23-49c5-afcb-56c57ace79bc'];
const names=['Samuel Tigani','Mattia Bongiovanni','Tomas Gabor','Jakub Kyncl'];
function member(match,index,team,winner=0){return {match_id:match,participant_key:String(index),source_player_id:ids[index],display_name:names[index],normalized_name:names[index].toLowerCase(),nationality:index<2?'ITA':index===2?'GBR':'CZE',team_index:team,is_winner:winner,payload:'{}'}}
function samples(){
 const people=[member('wrong-final',0,0),member('wrong-final',1,1),...ids.map((_,i)=>member('correct-final',i,i<2?0:1,i<2?1:0))];
 const source=(id,status,score)=>({match_id:id,tournament_id:'vilas',source_tournament_id:vilas,played_date:'2026-10-25',tournament_payload:JSON.stringify({competitionId:vilas,name:'XIII Guillermo Vilas Trophy U14',startDate:'2026-10-17',endDate:'2026-10-25'}),match_payload:JSON.stringify({competitionId:vilas,event:'BD14 - Boys Doubles 14 Main Draw',round:'Final',drawUrl:'https://te.tournamentsoftware.com/sport/draw.aspx?id='+vilas+'&draw=5',status,score}),history_participants:JSON.stringify(people.filter(p=>p.match_id===id))});
 return {people,sources:[source('wrong-final','scheduled',''),source('correct-final','completed','6-1 6-4')]};
}
test('all started Europe acceptance-only rows are excluded; future intentions and positive draw proof remain',()=>{
 const base={circuit:'tennis-europe',competitionId:ferrero,startDate:'2026-11-14',endDate:'2026-11-22'};
 for(const acceptanceCode of ['MD','Q','A','WC','LL','']){
  const out=personalLiveEntry({...base,acceptanceCode,acceptancePosition:15},'2026-11-14');assert.equal(out.status,'excluded');assert.equal(out.entryStatus,'absent_from_draw');assert.equal(out.calendarDecision,'removed_started_not_in_draw');
  assert.equal(personalLiveEntry(out,'2026-12-28').status,'excluded','negative evidence must never become positive proof');
  assert.notEqual(personalLiveEntry({...base,acceptanceCode},'2026-11-13').status,'excluded');
 }
 for(const proof of [{drawConfirmed:true},{entryStatus:'official_draw'},{entryStatus:'started_confirmed_in_draw'}])assert.notEqual(personalLiveEntry({...base,...proof},'2026-12-28').status,'excluded');
 assert.notEqual(personalLiveEntry({...base,manual:true},'2026-12-28').status,'excluded');
 for(const circuit of ['fitp','itf'])assert.notEqual(personalLiveEntry({...base,circuit},'2026-12-28').status,'excluded');
});
test('Vilas incomplete partner-opposition copy disappears for both players while raw evidence is preserved',()=>{
 const {people,sources}=samples(),before=JSON.stringify(sources);
 assert.deepEqual(canonicalEuropeDoublesSources(sources,people).map(s=>s.match_id),['correct-final']);
 for(let i=0;i<2;i++){
  const result=historyFromSources({id:'person-'+i,name:names[i]},'tennis-europe',ids[i],new Set(),sources);
  assert.equal(result.matches.length,1);assert.equal(result.matches[0].partner,names[1-i]);assert.equal(result.matches[0].opponent,'Tomas Gabor / Jakub Kyncl');assert.equal(result.matches[0].matchType,'doubles');assert.equal(result.matches[0].score,'6-1 6-4');
 }
 assert.equal(JSON.stringify(sources),before);
});
test('doubles cleanup never drops singles, another draw/date/round, scored rows or an unproved pending encounter',()=>{
 const {sources,people}=samples(),wrong=sources[0],good=sources[1];
 assert.equal(canonicalEuropeDoublesSources([wrong],people).length,1);
 for(const patch of [{event:'BS14 - Boys Singles 14 Main Draw'},{drawUrl:'https://te.tournamentsoftware.com/sport/draw.aspx?id='+vilas+'&draw=7'},{round:'Semi final'},{roundRobin:true},{score:'3-2'},{manual:true}]){
  const changed={...wrong,match_payload:JSON.stringify({...JSON.parse(wrong.match_payload),...patch})};assert.equal(canonicalEuropeDoublesSources([changed,good],people).length,2);
 }
 assert.equal(canonicalEuropeDoublesSources([{...wrong,played_date:'2026-10-24'},good],people).length,2);
 assert.equal(canonicalEuropeDoublesSources([wrong,good,{...good,match_id:'other-result'}],[...people,...people.filter(p=>p.match_id==='correct-final').map(p=>({...p,match_id:'other-result'}))]).length,3);
});
test('Bongiovanni official club survives the real FITP parser; exact geography lookup adds no request',async()=>{
 const sheet=parseFitpSheet({player:{MembershipCard:'4525191989',tennis_club_name:"AT DILETTANTISTICA 'CLAUDIO E GEO GIUSEPPUCCI' MACERATA"}},'4525191989');
 assert.deepEqual(fitpClubLocation(sheet.club),{city:'Macerata',region:'Marche'});
 const person={membershipCard:'4525191989',club:sheet.club};await enrichFitpMetadata({prepare(){throw Error('unexpected query')}},[person],new Map());assert.equal(person.fitpClubCity,'Macerata');assert.equal(person.fitpClubRegion,'Marche');
});
test('archived exact-ID conditions enrich personal/opponent histories and current metadata still wins',async()=>{
 const fetcher=async url=>({ok:true,json:async()=>url.endsWith('tournaments_sharded.json')?{metadataByCompetitionId:{[vilas]:{surface:'Clay',environment:'Outdoor'},OLD:{surface:'Hard',environment:'Indoor'}},tournaments:[{competitionId:'OLD',surface:'Clay',environment:'Outdoor'}]}:{tournaments:[]}});
 const map=await fetchTournamentPresentation('tennis-europe',fetcher);assert.equal(map.get('tennis-europe|'+vilas).surface,'Clay');assert.equal(map.get('tennis-europe|'+vilas).environment,'Outdoor');assert.equal(map.get('tennis-europe|OLD').surface,'Clay');assert.equal(map.has('itf|'+vilas),false);
});
test('real map and archive maintenance retain conditions without widening the rolling discovery window',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cw-conditions-'));
 try{
  const put=(name,data)=>{const file=path.join(dir,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(data))};
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome'}).format(new Date()),window=searchWindow(today);
  put('dist/v3/source_tennis_europe_tournaments_sharded.json',{tournaments:[],metadataByCompetitionId:{[vilas]:{surface:'Clay',environment:'Outdoor'}}});
  put('history/tennis_europe_tournament_catalog.json',{tournaments:{OLDER:{competitionId:'OLDER',surface:'Hard',environment:'Indoor'}}});
  for(let shard=0;shard<4;shard++)put('dist/v3/shards/tennis-europe/tournaments-'+shard+'.json',{shard,status:'te_tournament_shard_complete',coverageFrom:window.from,coverageUntil:window.until,tournaments:Array.from({length:25},(_,i)=>({competitionId:'T-'+(shard*25+i),tournamentName:'Tournament '+i,location:'City, Country',startDate:today,endDate:today,tournamentCategory:'Category 2',surface:'Clay',environment:'Outdoor'})),errors:[]});
  const run=spawnSync(process.execPath,[new URL('../../../src/v3/merge-tennis-europe-tournament-shards.mjs',import.meta.url).pathname],{cwd:dir,encoding:'utf8'});assert.equal(run.status,0,run.stdout+run.stderr);
  const map=JSON.parse(fs.readFileSync(path.join(dir,'dist/v3/source_tennis_europe_tournaments_sharded.json')));assert.equal(map.tournaments.length,100);assert.equal(map.metadataByCompetitionId[vilas].surface,'Clay');assert.equal(map.metadataByCompetitionId.OLDER.environment,'Indoor');assert.equal(map.metadataByCompetitionId['T-0'].surface,'Clay');assert.equal(map.tournaments.some(t=>t.competitionId===vilas),false);
  put('dist/v3/source_tennis_europe_entries_sharded.json',{status:'tennis_europe_acceptance_complete',shards:Array(16).fill({}),entries:[],errors:[]});
  const maintain=spawnSync(process.execPath,[new URL('../../../src/v3/maintain-tennis-europe-database.mjs',import.meta.url).pathname],{cwd:dir,encoding:'utf8'});assert.equal(maintain.status,0,maintain.stdout+maintain.stderr);
  const archive=JSON.parse(fs.readFileSync(path.join(dir,'history/tennis_europe_tournament_catalog.json')));assert.equal(archive.tournaments['T-0'].surface,'Clay');assert.equal(archive.tournaments.OLDER.environment,'Indoor');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('authenticated API excludes Gomez acceptance-only calendar row and projects one real doubles final for player and opponent, with no writes',async()=>{
 const d=database({identityMapping:true});
 try{
  await d.query(fs.readFileSync(new URL('../migrations/0022_opponent_entry_profiles.sql',import.meta.url),'utf8'));
  const owner='user-federico-181099',gomez={id:'gomez',name:'Federico Gomez Bayona',sourceKey:'tennis-europe|id:a174276d-5b2e-466d-8111-d4b678e10cea',sourceCircuit:'tennis-europe',sourcePlayerId:'a174276d-5b2e-466d-8111-d4b678e10cea',userAdded:true},tigani={id:'tigani',name:names[0],sourceKey:'tennis-europe|id:'+ids[0],sourceCircuit:'tennis-europe',sourcePlayerId:ids[0],userAdded:true};
  for(const p of [gomez,tigani]){d.execute('INSERT INTO user_app_player_additions VALUES(?,?,?,?,?)',[owner,p.id,p.sourceKey,JSON.stringify(p),'2026-01-01']);d.execute('INSERT INTO user_app_other_players VALUES(?,?,?)',[owner,p.id,'2026-01-01']);}
  d.execute('INSERT INTO opponent_entry_profiles VALUES(?,?,?,?,?,?)',['tennis-europe',gomez.sourcePlayerId,'federico gomez bayona',gomez.name,JSON.stringify({tournaments:[{competitionId:ferrero,name:'JC FERRERO TENNIS EUROPE U16',startDate:'2026-11-14',endDate:'2026-11-22',acceptanceCode:'A',acceptancePosition:15}]}),'2026-12-28']);
  const {sources,people}=samples();d.execute('INSERT INTO tournaments VALUES(?,?,?,?,?,?)',['vilas','tennis-europe',vilas,'2026-10-17','2026-10-25',sources[0].tournament_payload]);
  for(const s of sources)d.execute('INSERT INTO matches VALUES(?,?,?,?,?)',[s.match_id,'vilas','tennis-europe',s.played_date,s.match_payload]);
  for(const p of people)d.execute('INSERT INTO match_participants VALUES(?,?,?,?,?,?,?,?,?)',[p.match_id,p.participant_key,p.source_player_id,p.display_name,p.normalized_name,p.nationality,p.team_index,p.is_winner,p.payload]);
  d.publishRuntimeDocuments({'dist/v3/source_tennis_europe_tournaments_sharded.json':{status:'tennis_europe_tournaments_complete',metadataByCompetitionId:{[vilas]:{surface:'Clay',environment:'Outdoor'}},tournaments:[{competitionId:'CURRENT',surface:'Hard',environment:'Outdoor'}]}});
  const before=d.writes(),headers={'Cf-Access-Authenticated-User-Email':'federico181099@gmail.com','X-CourtWatch-Group':'others'},response=await worker.fetch(new Request('https://app.test/app/api/app-snapshot',{headers}),{DB:d.db});assert.equal(response.status,200);const body=await response.json();
  const entry=body.tournaments.find(t=>t.playerId==='gomez'&&t.competitionId===ferrero);assert(entry);assert.equal(entry.status,'excluded');
  const matches=body.matches.filter(m=>m.playerId==='tigani');assert.equal(matches.length,1);assert.equal(matches[0].partner,names[1]);assert.equal(matches[0].opponent,'Tomas Gabor / Jakub Kyncl');
  assert.equal(body.tournaments.find(t=>t.playerId==='tigani'&&t.competitionId===vilas).surface,'Clay');
  const url=new URL('https://app.test/app/api/opponent-profile');url.searchParams.set('profileId',ids[1]);url.searchParams.set('name',names[1]);url.searchParams.set('asOf','2026-12-28');
  const other=await worker.fetch(new Request(url,{headers}),{DB:d.db});assert.equal(other.status,200);const profile=await other.json(),event=profile.tournaments.find(t=>t.competitionId===vilas);assert(event);assert.equal(event.matches.length,1);assert.equal(event.matches[0].partners[0].name,names[0]);assert.equal(event.surface,'Clay');assert.equal(d.writes(),before);
 }finally{d.close()}
});
