import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';
import {collectCalendarAtTail} from './itf-calendar-tail-queue.mjs';
import {partitionGlobalItfCalendar} from './itf-global-calendar-partitions.mjs';import {requestCalendarPage} from './itf-calendar-retry.mjs';
const regions=['europe','americas','asia_pacific','africa_middle_east','other'],countries=['ITA','USA','JPN','RSA','ZZZ'];
const regionFor=country=>regions[countries.indexOf(country)]||'other';
const options=region=>({region,regions,regionFor,coverageFrom:'2026-04-10',coverageUntil:'2028-12-05'});
const item=i=>({tournamentKey:'J-J30-XXX-2026-'+i,startDate:'2026-12-07',endDate:'2026-12-13',hostNationCode:countries[i%5],tournamentLink:'https://example.test/tournament/'+i+'/'});
async function acquire(request){
 const source=(await fs.readFile(new URL('./discover-itf-tournaments-shard.mjs',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');let output,exitCode=0;
 const ctx={collectCalendarAtTail:opts=>collectCalendarAtTail({...opts,retryDelays:[0,0],sleep:async()=>{}}),URL,process:{env:{ITF_REGION_SHARD:'global'},exit:code=>{exitCode=code;}},console:{log:()=>{},warn:()=>{}},NOW:'2026-12-06T08:00:00Z',TODAY:'2026-12-06',FROM:'2026-04-10',HISTORY_FROM:'2025-12-18',PAST_DAYS:240,HORIZON_DAYS:730,API:'https://example.test/tennis/api/TournamentApi',REGIONS:Object.fromEntries(regions.slice(0,4).map((r,i)=>[r,[countries[i]]])),regionFor,request,writeJson:async(path,value)=>{output=value;},addDays:(d,n)=>new Date(d.getTime()+n*864e5),iso:d=>d.toISOString().slice(0,10),abs:x=>x,requestCalendarPage:(url,opts)=>requestCalendarPage(url,{...opts,sleep:async()=>{}})};
 await vm.runInNewContext('(async()=>{'+source+'})()',ctx);return {output:JSON.parse(JSON.stringify(output)),exitCode};
}
const fixture=async n=>acquire(async url=>{const skip=Number(url.searchParams.get('skip'));return {ok:true,status:200,json:{totalItems:n,items:Array.from({length:Math.min(100,n-skip)},(_,i)=>item(skip+i))}};});
test('one 1051-tournament global response is paginated once and partitions conserve every tournament including Americas',async()=>{
 const calls=[];const {output,exitCode}=await acquire(async url=>{assert.equal(url.searchParams.get('nationCodes'),'');const skip=Number(url.searchParams.get('skip'));calls.push(skip);return {ok:true,status:200,json:{totalItems:1051,items:Array.from({length:Math.min(100,1051-skip)},(_,i)=>item(skip+i))}};});
 assert.equal(exitCode,0);assert.deepEqual(calls,Array.from({length:11},(_,i)=>i*100));assert.equal(output.tournamentsFound,1051);
 const partitions=regions.map(region=>partitionGlobalItfCalendar(output,options(region))),all=partitions.flatMap(p=>p.tournaments.map(t=>t.competitionId));
 assert.equal(all.length,1051);assert.equal(new Set(all).size,1051);assert.equal(partitions[1].tournaments.length,210);assert.equal(new Set(partitions.map(p=>p.sourceCalendarSha256)).size,1);assert.equal(calls.length,11);
});
test('truncated pages, changed totals and duplicate tournaments cannot certify a global calendar',async()=>{
 for(const kind of ['empty','changed','duplicate','missing-total']){
  const r=await acquire(async url=>{const skip=Number(url.searchParams.get('skip'));return {ok:true,status:200,json:{...(kind==='missing-total'?{}:{totalItems:kind==='changed'&&skip?3:2}),items:kind==='empty'&&skip?[]:[item(kind==='duplicate'?0:skip)]}};});
  assert.equal(r.exitCode,2,kind);assert.equal(r.output.status,'itf_tournament_global_calendar_partial',kind);assert.throws(()=>partitionGlobalItfCalendar(r.output,options('americas')),/not_complete/);
 }
});
test('partial, stale, wrong-region, duplicated and inconsistent global artifacts are rejected locally',async()=>{
 const {output}=await fixture(10);
 for(const mutate of [d=>{d.status='itf_tournament_global_calendar_partial';},d=>{d.coverageFrom='2026-04-11';},d=>{d.tournaments[0].region='americas';},d=>{d.tournaments[1].competitionId=d.tournaments[0].competitionId;},d=>{d.globalCalendar.totalItems++;}]){
  const d=structuredClone(output);mutate(d);assert.throws(()=>partitionGlobalItfCalendar(d,options('americas')));
 }
 assert.throws(()=>partitionGlobalItfCalendar(output,options('unknown')),/unknown_region/);
});
test('global challenge remains red after bounded tail retries using the identical calendar query',async()=>{
 let calls=0;const r=await acquire(async()=>{calls++;return {ok:true,status:200,incapsula:true,responseKind:'incapsula_challenge'};});
 assert.equal(calls,3);assert.equal(r.exitCode,2);assert.equal(r.output.globalCalendar.receivedItems,0);
});
test('workflow obtains one global artifact, partitions locally and keeps publication dependent on all regions',async()=>{
 const workflow=await fs.readFile(new URL('../../.github/workflows/courtwatch-v3-itf-tournaments-sharded.yml',import.meta.url),'utf8');
 assert.equal((workflow.match(/node src\/v3\/discover-itf-tournaments-shard.mjs/g)||[]).length,1);assert.match(workflow,/ITF_REGION_SHARD=global/);assert.match(workflow,/needs: \[engine-source, calendar\]/);assert.match(workflow,/needs: \[engine-source, shard\]/);assert.match(workflow,/node src\/v3\/partition-itf-global-calendar.mjs/);assert.match(workflow,/name: itf-calendar-global/);
});

test('real global collector retries a failed page after the first pass and publishes every returned tournament once',async()=>{
 const calls=[];let failed=false;
 const result=await acquire(async url=>{const skip=Number(url.searchParams.get('skip'));calls.push(skip);if(skip===100&&!failed){failed=true;return {ok:true,status:200,incapsula:true,responseKind:'incapsula_challenge'};}return {ok:true,status:200,json:{totalItems:250,items:Array.from({length:Math.min(100,250-skip)},(_,i)=>item(skip+i))}};});
 assert.deepEqual(calls,[0,100,200,100]);assert.equal(result.exitCode,0);assert.equal(result.output.tournamentsFound,250);assert.equal(result.output.errors.length,0);assert.equal(new Set(result.output.tournaments.map(t=>t.competitionId)).size,250);
});
