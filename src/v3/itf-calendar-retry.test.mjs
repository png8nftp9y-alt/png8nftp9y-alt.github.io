import test from 'node:test';
import assert from 'node:assert/strict';
import {requestCalendarPage} from './itf-calendar-retry.mjs';
const good={ok:true,status:200,json:{items:[{tournamentKey:'one'}],totalItems:1}};
test('successful page is requested once without waiting',async()=>{
 let calls=0;assert.equal(await requestCalendarPage('page',{request:async()=>{calls++;return good;},sleep:()=>assert.fail('unexpected wait')}),good);assert.equal(calls,1);
});
test('HTTP 200 invalid response retries only the same page with progressive waits',async()=>{
 const calls=[],waits=[],events=[];const responses=[{ok:true,status:200,json:null,responseKind:'html'},{ok:true,status:200,json:{}},good];
 assert.equal(await requestCalendarPage('page?skip=100',{request:async url=>{calls.push(url);return responses.shift();},sleep:async ms=>waits.push(ms),onRetry:event=>events.push(event)}),good);
 assert.deepEqual(calls,Array(3).fill('page?skip=100'));assert.deepEqual(waits,[5000,15000]);assert.equal(events[0].responseKind,'html');
});
test('transport error retries and recovers',async()=>{
 let calls=0;assert.equal(await requestCalendarPage('page',{request:async()=>{if(!calls++)throw Error('timeout');return good;},sleep:async()=>{}}),good);assert.equal(calls,2);
});
test('exhaustion throws with bounded attempts and safe response diagnostics',async()=>{
 let calls=0;const waits=[];
 await assert.rejects(requestCalendarPage('page',{request:async()=>{calls++;return {ok:true,status:200,json:null,responseKind:'html',contentType:'text/html'};},sleep:async ms=>waits.push(ms)}),e=>{assert.equal(e.message,'invalid_calendar_api_response_200');assert.equal(e.calendarDiagnostic.attempt,4);assert.equal(e.calendarDiagnostic.responseKind,'html');return true;});
 assert.equal(calls,4);assert.deepEqual(waits,[5000,15000,30000]);
});
test('later page failure does not repeat completed pages or duplicate their records',async()=>{
 const calls=[],items=[];let failed=false;
 for(const skip of [0,100]){
  const result=await requestCalendarPage('page?skip='+skip,{request:async url=>{calls.push(url);if(skip===100&&!failed){failed=true;return {ok:true,status:200,json:null};}return {ok:true,status:200,json:{items:[skip]}};},sleep:async()=>{}});
  items.push(...result.json.items);
 }
 assert.deepEqual(calls,['page?skip=0','page?skip=100','page?skip=100']);assert.deepEqual(items,[0,100]);
});
test('valid empty calendar page completes without retry',async()=>{
 let calls=0;const empty={ok:true,status:200,json:{items:[],totalItems:0}};assert.equal(await requestCalendarPage('page',{request:async()=>{calls++;return empty;},sleep:()=>assert.fail('unexpected wait')}),empty);assert.equal(calls,1);
});

// Exercise the actual shard pagination with a controlled source, without network calls.
export async function runShard(request,shard='europe'){
 const fs=await import('node:fs/promises'),vm=await import('node:vm');
 const source=(await fs.readFile(new URL('./discover-itf-tournaments-shard.mjs',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
 let output,exitCode=0;const warnings=[];
 const ctx={URL,process:{env:{ITF_REGION_SHARD:shard},exit:code=>{exitCode=code;}},console:{log:()=>{},warn:line=>warnings.push(JSON.parse(line))},NOW:'2026-12-06T08:00:00Z',TODAY:'2026-12-06',FROM:'2026-04-10',HISTORY_FROM:'2025-12-18',PAST_DAYS:240,HORIZON_DAYS:730,API:'https://example.test/tennis/api/TournamentApi',REGIONS:{europe:['ITA']},regionFor:()=> 'europe',request,writeJson:async(path,value)=>{output=value;},addDays:(d,n)=>new Date(d.getTime()+n*864e5),iso:d=>d.toISOString().slice(0,10),abs:x=>x,
 requestCalendarPage:(url,options)=>requestCalendarPage(url,{...options,sleep:async()=>{}})};
 await vm.runInNewContext('(async()=>{'+source+'})()',ctx);
 return {output,exitCode,warnings};
}
const tournament=i=>({tournamentKey:'J-J30-ITA-2026-00'+i,startDate:'2026-12-07',endDate:'2026-12-13',hostNationCode:'ITA',tournamentLink:'https://example.test/tournament/'+i+'/'});
test('real shard recovers a later failed page without re-fetching the first page',async()=>{
 const calls=[];let failed=false;
 const result=await runShard(async url=>{const skip=Number(url.searchParams.get('skip'));calls.push(skip);if(skip===1&&!failed){failed=true;return {ok:true,status:200,json:null,responseKind:'html'};}return {ok:true,status:200,json:{items:[tournament(skip+1)],totalItems:2}};});
 assert.deepEqual(calls,[0,1,1]);assert.equal(result.exitCode,0);assert.equal(result.output.tournamentsFound,2);assert.equal(result.output.errors.length,0);assert.equal(result.warnings.length,1);
});
test('real shard keeps successful pages but remains partial after retry exhaustion',async()=>{
 const calls=[];const result=await runShard(async url=>{const skip=Number(url.searchParams.get('skip'));calls.push(skip);return skip?{ok:true,status:200,json:null}:{ok:true,status:200,json:{items:[tournament(1)],totalItems:2}};});
 assert.deepEqual(calls,[0,1,1,1,1]);assert.equal(result.exitCode,2);assert.equal(result.output.tournamentsFound,1);assert.equal(result.output.errors[0].skip,1);assert.equal(result.output.errors[0].diagnostic.attempt,4);assert.equal(result.output.status,'itf_tournament_region_shard_partial');
});

test('an explicit Incapsula challenge stops after one request without retry or wait',async()=>{
 let calls=0;await assert.rejects(requestCalendarPage('page',{request:async()=>{calls++;return {ok:true,status:200,incapsula:true,responseKind:'incapsula_challenge'};},sleep:()=>assert.fail('challenge must not retry')}),e=>e.calendarDiagnostic.attempt===1&&e.calendarDiagnostic.responseKind==='incapsula_challenge');assert.equal(calls,1);
});
