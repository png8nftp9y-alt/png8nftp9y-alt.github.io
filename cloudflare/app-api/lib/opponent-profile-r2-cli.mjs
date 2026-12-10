// Resolve only tagged opponent-profile payloads. Normal D1 reads add no R2 calls.
import {parseProfileReference} from './opponent-profile-r2-format.mjs';
import {readOpponentProfilePayload} from './opponent-profile-r2-reader.mjs';
export async function hydrateOpponentProfileRows(rows,{archive}={}){
 const result=new Array(rows.length);let next=0,failure=null,clientPromise=archive?Promise.resolve(archive):null;
 function client(){return clientPromise??=(import('./private-r2-client.mjs').then(({privateR2Client})=>privateR2Client()));}
 async function worker(){while(!failure){const index=next++;if(index>=rows.length)return;try{
  const row=rows[index],reference=parseProfileReference(row?.payload);if(!reference){result[index]=row;continue;}
  const payload=await readOpponentProfilePayload(row,{archive:await client(),requireR2:true});result[index]={...row,payload,_opponentR2Reference:row.payload};
 }catch(error){failure??=error;}}}
 await Promise.allSettled(Array.from({length:Math.min(4,rows.length)},worker)).then(results=>{for(const r of results)if(r.status==='rejected')failure??=r.reason;});
 if(failure)throw failure;return result;
}
