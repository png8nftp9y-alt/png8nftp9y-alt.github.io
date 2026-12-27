import {parseProfileReference} from './opponent-profile-r2-format.mjs';
import {readOpponentProfilePayload} from './opponent-profile-r2-reader.mjs';

// Match the existing source hash policy: these acquisition timestamps do not
// change profile contents. Keep the prior complete payload, rather than deleting
// metadata or regenerating an archive merely because another player changed.
const technical=new Set(['fetchedAt','observedAt','generatedAt','lastSeenAt']);
function comparable(value){
 if(Array.isArray(value))return value.map(comparable);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).filter(k=>!technical.has(k)).sort().map(k=>[k,comparable(value[k])]));
 return value;
}
export async function hydrateChangedOpponentReferences(remote,incoming,{archive}={}){
 const wanted=new Set(incoming.map(r=>r.circuit+'|'+r.sourcePlayerId)),out=new Array(remote.length);let next=0;
 async function worker(){for(;;){const i=next++;if(i>=remote.length)return;const row=remote[i];out[i]=wanted.has(row.circuit+'|'+row.source_player_id)&&parseProfileReference(row.payload)?{...row,payload:await readOpponentProfilePayload(row,{archive,requireR2:true})}:row;}}
 const results=await Promise.allSettled(Array.from({length:Math.min(4,remote.length)},worker));
 const failure=results.find(r=>r.status==='rejected');if(failure)throw failure.reason;return out;
}
export function reuseUnchangedOpponentContent(current,incoming){
 const byId=new Map(current.map(r=>[r.circuit+'|'+r.sourcePlayerId,r]));let reused=0;
 const rows=incoming.map(row=>{
  const previous=byId.get(row.circuit+'|'+row.sourcePlayerId);
  if(!previous||previous.payload===row.payload||parseProfileReference(previous.payload))return row;
  if(previous.normalizedName!==row.normalizedName||previous.displayName!==row.displayName)return row;
  if(JSON.stringify(comparable(JSON.parse(previous.payload)))!==JSON.stringify(comparable(JSON.parse(row.payload))))return row;
  reused++;return {...row,payload:previous.payload};
 });
 return {rows,reused};
}
