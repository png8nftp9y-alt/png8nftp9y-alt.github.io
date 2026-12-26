import test from 'node:test';import assert from 'node:assert/strict';import {searchWindow} from './tennis-europe-search-window.mjs';
for(const [day,from,until] of [['2026-12-26','2026-10-26','2027-12-26'],['2026-12-27','2026-10-27','2027-12-27'],['2028-02-29','2027-12-29','2029-02-28'],['2026-04-30','2026-02-28','2027-04-30']])test(day,()=>assert.deepEqual(searchWindow(day),{from,until}));
test('invalid dates rejected',()=>assert.throws(()=>searchWindow('2026-02-30')));
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {execFileSync} from 'node:child_process';
test('four complete shards merge under the new window without modifying permanent history',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cw-europe-window-'));
 try{
  const put=(p,value)=>{const f=path.join(dir,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(value));};
  for(const name of ['merge-tennis-europe-tournament-shards.mjs','tennis-europe-search-window.mjs']){const f=path.join(dir,'src/v3',name);fs.mkdirSync(path.dirname(f),{recursive:true});fs.copyFileSync(new URL(name,import.meta.url),f);}
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome'}).format(new Date()),window=searchWindow(today);
  const rows=Array.from({length:100},(_,i)=>({competitionId:'T'+i,tournamentName:'Tournament '+i,startDate:today,endDate:today,location:'City',tournamentCategory:'Category 1'}));
  for(let i=0;i<4;i++)put('dist/v3/shards/tennis-europe/tournaments-'+i+'.json',{shard:String(i),status:'te_tournament_shard_complete',coverageFrom:window.from,coverageUntil:window.until,tournaments:rows.filter((_,n)=>n%4===i),errors:[]});
  put('dist/v3/source_tennis_europe_tournaments_sharded.json',{status:'tennis_europe_sharded_tournament_map_complete',tournaments:rows,categoriesByCompetitionId:{T0:'Category 1'}});
  put('history/tennis_europe_tournament_catalog.json',{tournaments:{KUFSTEIN:{competitionId:'KUFSTEIN',startDate:'2026-07-18',endDate:'2026-07-25'}}});
  const archive=fs.readFileSync(path.join(dir,'history/tennis_europe_tournament_catalog.json'),'utf8');
  execFileSync(process.execPath,[path.join(dir,'src/v3/merge-tennis-europe-tournament-shards.mjs')],{cwd:dir,stdio:'pipe'});
  const out=JSON.parse(fs.readFileSync(path.join(dir,'dist/v3/source_tennis_europe_tournaments_sharded.json'),'utf8'));
  assert.equal(out.status,'tennis_europe_sharded_tournament_map_complete');assert.equal(out.tournaments.length,100);assert.equal(out.coverageFrom,window.from);assert.equal(out.coverageUntil,window.until);
  assert.equal(fs.readFileSync(path.join(dir,'history/tennis_europe_tournament_catalog.json'),'utf8'),archive);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
