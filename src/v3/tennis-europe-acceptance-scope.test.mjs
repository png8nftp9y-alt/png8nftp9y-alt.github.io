import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const oldId='5968E358-FA12-4802-A23A-8861154B3A6D';
const key=(id,player='gregorio-puccio')=>`${player}|${id}|BS12`;
function relation(id=oldId,extra={}) {
 return {key:key(id),circuit:'tennis-europe',playerId:'gregorio-puccio',playerName:'Gregorio Puccio',competitionId:id,tournamentName:'Historical tournament',startDate:'2000-08-23',endDate:'2000-08-30',acceptanceEvent:'BS12',acceptanceCode:'W',acceptancePosition:3,calendarListLabel:'W-3',acceptanceList:'Withdrawn',activeInLatestAcceptance:true,monitoringStatus:'active',calendarVisibleNow:true,calendarState:'draw_check_pending_or_empty',permanenceStatus:'pending_t_minus_1_engine',lastAcceptanceSeenAt:'2000-09-28T00:40:00Z',acceptanceRemovedAt:null,timeline:[{at:'2000-09-28T00:40:00Z',state:'acceptance_present',acceptanceCode:'W'}],...extra};
}
function run({relations=[relation()],included=false,entries=[],invalid=false}={},check) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cw-te-scope-'));
 try {
  const put=(p,v)=>{const f=path.join(dir,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(v));};
  const read=p=>JSON.parse(fs.readFileSync(path.join(dir,p),'utf8'));
  const tournaments=Array.from({length:100},(_,i)=>({competitionId:`CURRENT-${i}`,startDate:'2099-01-01',endDate:'2099-01-07',tournamentName:`Current ${i}`}));
  if(included)tournaments[0]={competitionId:oldId,startDate:'2000-08-23',endDate:'2000-08-30'};
  put('players.json',{players:[{id:'gregorio-puccio',circuits:['Tennis Europe']}]});
  put('dist/v3/source_tennis_europe_tournaments_sharded.json',{status:'tennis_europe_sharded_tournament_map_complete',coverageFrom:'2000-01-01',coverageUntil:'2099-12-31',tournaments,errors:[]});
  put('dist/v3/source_tennis_europe_entries_sharded.json',{status:'tennis_europe_acceptance_complete',entries,shards:Array.from({length:invalid?15:16},(_,i)=>({shard:i})),errors:[]});
  put('dist/v3/source_tennis_europe_entries.json',{entries:[]});
  put('dist/v3/source_tennis_europe_draw_audit.json',{audit:[]});
  put('history/tennis_europe_tournament_catalog.json',{tournaments:{[oldId]:{competitionId:oldId,tournamentName:'Krakow Cup',startDate:'2000-08-23',endDate:'2000-08-30'}}});
  put('history/tennis_europe_player_tournament_db.json',{relations:Object.fromEntries(relations.map(r=>[r.key,r]))});
  const before=fs.readFileSync(path.join(dir,'history/tennis_europe_player_tournament_db.json'),'utf8');
  const result=spawnSync(process.execPath,[new URL('./maintain-tennis-europe-database.mjs',import.meta.url).pathname],{cwd:dir,encoding:'utf8'});
  if(invalid){assert.notEqual(result.status,0);assert.equal(fs.readFileSync(path.join(dir,'history/tennis_europe_player_tournament_db.json'),'utf8'),before);return;}
  assert.equal(result.status,0,result.stderr);
  check({read,dir,db:read('history/tennis_europe_player_tournament_db.json'),audit:read('history/tennis_europe_database_audit.json'),history:read('dist/v3/source_tennis_europe_history_entries.json')});
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
}
test('Puccio withdrawn row outside the map is unchanged and creates no historical pending error',()=>run({},({db,audit,history,dir})=>{
 assert.deepEqual(db.relations[key(oldId)],relation());assert.equal(audit.outsideCurrentScanRelations,1);assert.equal(audit.acceptanceAbsencesDetectedThisRun,0);assert.equal(audit.retainedPendingDrawVerificationEntries,0);assert.equal(history.entries.length,0);
 const put=(p,v)=>fs.writeFileSync(path.join(dir,p),JSON.stringify(v));
 put('history/tennis_europe_participant_database_audit.json',{status:'green',historicalTournamentSnapshots:100,participantsRead:1000});
 const result=spawnSync(process.execPath,[new URL('./validate-tennis-europe-system.mjs',import.meta.url).pathname],{cwd:dir,encoding:'utf8'});
 assert.equal(result.status,0,result.stdout+result.stderr);
}));
test('positive permanent history outside the map remains visible without changed timeline',()=>{
 const r=relation(oldId,{permanenceStatus:'draw_confirmed_permanent',calendarState:'draw_confirmed',acceptanceCode:'',acceptanceList:''});
 run({relations:[r]},({db,history})=>{assert.deepEqual(db.relations[r.key],r);assert.equal(history.entries.length,1);assert.equal(history.entries[0].calendarState,'draw_confirmed');});
});
test('previous rejections and genuine pending cases outside map are preserved, not certified',()=>{
 const r=relation(oldId,{permanenceStatus:'retained_pending_draw_verification',activeInLatestAcceptance:false});
 const rejected=relation('REJECTED',{key:key('REJECTED'),permanenceStatus:'rejected_by_complete_singles_draws',calendarVisibleNow:false,activeInLatestAcceptance:false});
 run({relations:[r,rejected]},({db,audit,history})=>{assert.deepEqual(db.relations[r.key],r);assert.deepEqual(db.relations[rejected.key],rejected);assert.equal(audit.retainedPendingDrawVerificationEntries,1);assert.equal(history.entries.length,1);});
});
test('a tournament actually scanned still records a genuine historical absence',()=>run({included:true},({db,audit})=>{assert.equal(db.relations[key(oldId)].activeInLatestAcceptance,false);assert.equal(db.relations[key(oldId)].permanenceStatus,'retained_pending_draw_verification');assert.equal(audit.historicalListsNoLongerReturnedThisRun,1);assert.equal(audit.outsideCurrentScanRelations,0);}));
test('future scanned absence still removes live visibility',()=>{
 const r=relation(oldId,{startDate:'2099-01-01',endDate:'2099-01-07',acceptanceCode:'MD',acceptanceList:'Main'});
 run({included:true,relations:[r]},({db,audit})=>{assert.equal(db.relations[r.key].calendarVisibleNow,false);assert.equal(db.relations[r.key].permanenceStatus,'not_on_live_calendar');assert.equal(audit.possiblePreTournamentWithdrawalsThisRun,1);});
});
test('present scanned acceptance remains active',()=>run({included:true,entries:[relation(oldId,{acceptanceCode:'MD',acceptanceList:'Main'})]},({db,audit})=>{assert.equal(db.relations[key(oldId)].activeInLatestAcceptance,true);assert.equal(db.relations[key(oldId)].acceptanceCode,'MD');assert.equal(audit.acceptanceAbsencesDetectedThisRun,0);}));
test('incomplete scan still fails without updating history',()=>run({invalid:true}));
