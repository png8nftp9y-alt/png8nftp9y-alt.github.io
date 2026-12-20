import {privateR2Client} from '../cloudflare/app-api/lib/private-r2-client.mjs';
// The replay exposes only GET; neither the Worker nor evidence checks can write R2.
export function readOnlyReplayArchive(options={}){
 const {log=()=>{},...clientOptions}=options,client=privateR2Client(clientOptions);let started=0,completed=0,active=0,peak=0;
 const emit=row=>{try{log(row)}catch{}};
 return Object.freeze({async get(key){
  started++;peak=Math.max(peak,++active);const began=Date.now();
  try{const object=await client.get(key);completed++;if(completed===1||completed%25===0)emit({started,completed,active,peak,status:object?'success':'missing',headersMs:Date.now()-began});return object;}
  catch(error){emit({started,completed,active,peak,status:'failure',headersMs:Date.now()-began});throw error;}
  finally{active--;}
 }});
}
