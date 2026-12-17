import fs from 'node:fs/promises';import {spawn} from 'node:child_process';
import {retryItfRegions} from './itf-map-region-retry.mjs';
import {FROM,TODAY,HORIZON_DAYS,REGIONS,addDays,iso,writeJson} from './itf-common.mjs';
const regions=[...Object.keys(REGIONS),'other'],input=process.env.ITF_MAP_RETRY_INPUT_DIR;
if(!input)throw Error('itf_map_retry_input_directory_required');
const initial={},deadline=Date.now()+18*60000;
for(const region of regions){try{initial[region]=JSON.parse(await fs.readFile(`${input}/tournaments-${region}.json`,'utf8'));}catch(error){if(error.code!=='ENOENT'&&!(error instanceof SyntaxError))throw error;}}
const result=await retryItfRegions({regions,initial,coverageFrom:FROM,coverageUntil:iso(addDays(new Date(TODAY+'T00:00:00Z'),HORIZON_DAYS)),deadline,onProgress:event=>console.log('ITF_MAP_REGION_RETRY='+JSON.stringify(event)),acquire:async(region,{remainingMs})=>{
 const path=`dist/v3/shards/itf/tournaments-${region}.json`;await fs.rm(path,{force:true});
 const code=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['src/v3/discover-itf-tournaments-shard.mjs'],{env:{...process.env,ITF_REGION_SHARD:region},stdio:'inherit',timeout:Math.max(1,Math.min(remainingMs,6*60000))});child.on('error',reject);child.on('close',(code,signal)=>resolve(signal?-1:code));});
 let doc;try{doc=JSON.parse(await fs.readFile(path,'utf8'));}catch{}
 if(code!==0)throw Object.assign(Error(code===-1?'region_acquisition_timed_out':'region_acquisition_failed'),{document:doc});return doc;
}});
for(const region of regions)if(result.documents[region])await writeJson(`dist/v3/shards/itf/tournaments-${region}.json`,result.documents[region]);
const report={...result,documents:undefined,coverageFrom:FROM,coverageUntil:iso(addDays(new Date(TODAY+'T00:00:00Z'),HORIZON_DAYS))};
await writeJson('dist/v3/shards/itf/retry-summary.json',report);console.log('ITF_MAP_REGION_RETRY_SUMMARY='+JSON.stringify(report));
if(!result.complete)process.exitCode=2;
