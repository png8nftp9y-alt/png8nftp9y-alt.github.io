import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {spawnSync} from 'node:child_process';
import {completeItfRegion,retryItfRegions} from './itf-map-region-retry.mjs';
const regions=['europe','americas','asia_pacific','africa_middle_east','other'],coverageFrom='2026-04-21',coverageUntil='2028-12-16';
const doc=(region,complete=true,n=1)=>({version:1,shard:region,status:complete?'itf_tournament_region_shard_complete':'itf_tournament_region_shard_partial',coverageFrom,coverageUntil,tournamentsFound:n,tournaments:Array.from({length:n},(_,i)=>({competitionId:region+'-'+i,startDate:'2026-12-17',endDate:'2026-12-20'})),errors:complete?[]:[{error:'source_failed'}]});
const initial=()=>Object.fromEntries(regions.map(r=>[r,doc(r)]));
const opts={regions,coverageFrom,coverageUntil,sleep:async()=>{},retryDelays:[60000,60000]};
test('only the failed region is retried and all successful first-pass regions are reused unchanged',async()=>{
 const source=initial();source.americas=doc('americas',false);const calls=[],waits=[];
 const r=await retryItfRegions({...opts,initial:source,sleep:async ms=>waits.push(ms),acquire:async region=>{calls.push(region);return doc(region);}});
 assert.equal(r.complete,true);assert.deepEqual(calls,['americas']);assert.deepEqual(waits,[60000]);assert.equal(r.documents.europe,source.europe);assert.equal(r.reused.length,4);assert.deepEqual(r.recovered,['americas']);
});
test('a recovered region leaves the queue while another failed region alone receives a second retry',async()=>{
 const source=initial();source.americas=doc('americas',false);source.other=doc('other',false);const calls=[];let fail=true;
 const r=await retryItfRegions({...opts,initial:source,acquire:async region=>{calls.push(region);if(region==='other'&&fail){fail=false;throw Error('protected');}return doc(region);}});
 assert.equal(r.complete,true);assert.deepEqual(calls,['americas','other','other']);
});
test('all-green input needs no additional request or retry delay',async()=>{
 const r=await retryItfRegions({...opts,initial:initial(),acquire:()=>assert.fail('unnecessary source call'),sleep:()=>assert.fail('unnecessary sleep')});assert.equal(r.complete,true);assert.equal(r.reused.length,5);
});
test('missing evidence is reacquired and never accepted from an unrelated region or wrong window',async()=>{
 const source=initial();delete source.americas;let r=await retryItfRegions({...opts,initial:source,acquire:async()=>doc('americas')});assert.equal(r.complete,true);assert.deepEqual(r.recovered,['americas']);
 for(const candidate of [doc('europe'),{...doc('americas'),coverageFrom:'2026-04-22'},{...doc('americas'),tournaments:[doc('americas').tournaments[0],doc('americas').tournaments[0]],tournamentsFound:2}]){
  r=await retryItfRegions({...opts,initial:source,acquire:async()=>candidate});assert.equal(r.complete,false);assert.equal(r.pending[0].region,'americas');
 }
});
test('bounded exhaustion stays incomplete and keeps the larger partial evidence without altering successful regions',async()=>{
 const source=initial();source.americas=doc('americas',false,2);
 const r=await retryItfRegions({...opts,initial:source,acquire:async()=>doc('americas',false,1)});assert.equal(r.complete,false);assert.equal(r.attempts.americas,2);assert.equal(r.documents.americas.tournaments.length,2);assert.equal(r.documents.other,source.other);
});
test('a retry round that would cross the deadline does not start',async()=>{
 const source=initial();source.americas=doc('americas',false);const r=await retryItfRegions({...opts,initial:source,deadline:60000,now:()=>0,sleep:()=>assert.fail('outside budget'),acquire:()=>assert.fail('outside budget')});assert.equal(r.complete,false);assert.equal(r.pending.length,1);
});
test('workflow restores regional acquisition and gates publishing on final validation rather than first-attempt success',async()=>{
 const w=await fs.readFile(new URL('../../.github/workflows/courtwatch-v3-itf-tournaments-sharded.yml',import.meta.url),'utf8');
 assert.match(w,/ITF_REGION_SHARD=\$\{\{ matrix.region \}\} node src\/v3\/discover-itf-tournaments-shard.mjs/);assert.doesNotMatch(w,/ITF_REGION_SHARD=global|partition-itf-global-calendar/);assert.match(w,/needs: \[engine-source, retry-shards\]/);assert.match(w,/Recover only failed regions and verify all five/);
 assert.match(w,/!cancelled\(\) && needs.engine-source.result == 'success'/);assert.match(w,/node src\/v3\/retry-itf-map-regions.mjs/);
});
test('real retry CLI accepts complete artefacts without fetching ITF and rewrites all five for publication',async()=>{
 const dir=await fs.mkdtemp(join(tmpdir(),'itf-map-region-test-'));
 try{
  const input=join(dir,'input');await fs.mkdir(input);for(const r of regions)await fs.writeFile(join(input,`tournaments-${r}.json`),JSON.stringify(doc(r)));
  const script=new URL('./retry-itf-map-regions.mjs',import.meta.url);const result=spawnSync(process.execPath,[script.pathname],{cwd:dir,env:{...process.env,ITF_MAP_RETRY_INPUT_DIR:input,ITF_CALENDAR_RUN_CREATED_AT:'2026-12-17T02:00:00Z',ITF_COVERAGE_FROM:'',ITF_PAST_DAYS:'240',ITF_HORIZON_DAYS:'730'},encoding:'utf8',timeout:10000});
  assert.equal(result.status,0,result.stderr+result.stdout);const summary=JSON.parse(await fs.readFile(join(dir,'dist/v3/shards/itf/retry-summary.json'),'utf8'));assert.equal(summary.complete,true);assert.equal(summary.reused.length,5);assert.deepEqual(summary.attempts,{});for(const r of regions)assert.deepEqual(JSON.parse(await fs.readFile(join(dir,`dist/v3/shards/itf/tournaments-${r}.json`),'utf8')),doc(r));
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
