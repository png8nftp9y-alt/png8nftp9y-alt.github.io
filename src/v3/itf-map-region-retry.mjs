// Keep the original regional source. Revisit only incomplete regions after the first pass.
export function completeItfRegion(doc,region,{coverageFrom,coverageUntil}){
 return Boolean(doc?.version===1&&doc.shard===region&&doc.status==='itf_tournament_region_shard_complete'&&Array.isArray(doc.errors)&&!doc.errors.length&&doc.coverageFrom===coverageFrom&&doc.coverageUntil===coverageUntil&&Array.isArray(doc.tournaments)&&doc.tournamentsFound===doc.tournaments.length&&new Set(doc.tournaments.map(t=>t.competitionId)).size===doc.tournaments.length&&doc.tournaments.every(t=>t.competitionId&&t.startDate&&t.endDate&&t.startDate<=t.endDate&&t.endDate>=coverageFrom&&t.startDate<=coverageUntil));
}
export async function retryItfRegions({regions,initial={},acquire,coverageFrom,coverageUntil,retryDelays=Array(18).fill(60000),deadline=Infinity,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),onProgress=()=>{}}){
 const documents={...initial},pending=new Map(),attempts={},reused=[],recovered=[];
 for(const region of regions){if(completeItfRegion(documents[region],region,{coverageFrom,coverageUntil}))reused.push(region);else pending.set(region,{region,reason:documents[region]?'incomplete_region':'missing_region_artifact',attempts:0});}
 for(const delay of retryDelays){
  if(!pending.size||now()+delay>=deadline)break;
  await sleep(delay);
  for(const region of [...pending.keys()]){
   if(now()>=deadline)break;
   attempts[region]=(attempts[region]||0)+1;onProgress({event:'retry',region,attempt:attempts[region]});
   try{
    const doc=await acquire(region,{remainingMs:deadline-now()});
    if(!completeItfRegion(doc,region,{coverageFrom,coverageUntil}))throw Object.assign(Error('region_still_incomplete'),{document:doc});
    documents[region]=doc;pending.delete(region);recovered.push(region);onProgress({event:'recovered',region,tournaments:doc.tournaments.length});
   }catch(error){
    const partial=error.document;if(partial?.shard===region&&partial.coverageFrom===coverageFrom&&partial.coverageUntil===coverageUntil&&Array.isArray(partial.tournaments)&&partial.tournaments.length>(documents[region]?.tournaments?.length||0))documents[region]=partial;
    pending.set(region,{region,reason:error.message,attempts:attempts[region]});onProgress({event:'pending',region,reason:error.message,attempt:attempts[region]});
   }
  }
 }
 return {version:1,complete:!pending.size,reused,recovered,pending:[...pending.values()],attempts,documents};
}
