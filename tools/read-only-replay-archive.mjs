import {immutableReplayCache} from './lib/immutable-replay-cache.mjs';
import {privateR2Client} from '../cloudflare/app-api/lib/private-r2-client.mjs';
// The replay exposes only GET; neither the Worker nor evidence checks can write R2.
export function readOnlyReplayArchive(options={}){
 const {log=()=>{},...clientOptions}=options,raw=privateR2Client(clientOptions),metrics={hit:0,miss:0,network:0,coalesced:0,write_failed:0};
 const client=immutableReplayCache(raw,{env:clientOptions.env||process.env,directory:process.env.COURTWATCH_R2_REPLAY_CACHE_DIR||'',onMetrics:kind=>{metrics[kind]++;}});let started=0,completed=0,active=0,peak=0;
 const emit=row=>{try{log(row)}catch{}};
 return Object.freeze({async get(key){
  started++;peak=Math.max(peak,++active);const began=Date.now();
  try{const object=await client.get(key);completed++;if(completed===1||completed%25===0)emit({started,completed,active,peak,cache:{...metrics},status:object?'success':'missing',headersMs:Date.now()-began});return object;}
  catch(error){emit({started,completed,active,peak,status:'failure',headersMs:Date.now()-began});throw error;}
  finally{active--;}
 }});
}
