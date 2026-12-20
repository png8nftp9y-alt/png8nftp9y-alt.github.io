// One authenticated response: complete match/tournament data first, rankings later.
const playerKeys=['itfJuniorRanking','tennisEuropeRankings','tennisEuropeRankingDates','tennisEuropeRanking','tennisEuropeLatestRankingDates'];
const matchKey=key=>/^(?:player|partner|opponent)(?:Te|Itf)/.test(key);
export function snapshotRankingPatch(snapshot){
 return {group:snapshot.group,
  players:snapshot.players.map(p=>({id:p.id,...Object.fromEntries(playerKeys.filter(k=>Object.hasOwn(p,k)).map(k=>[k,p[k]]))})),
  matches:snapshot.matches.map(m=>({id:m.id,matchId:m.matchId,playerId:m.playerId,...Object.fromEntries(Object.entries(m).filter(([k])=>matchKey(k)))}))};
}
export function progressiveSnapshot(snapshot,completeRankings,{completeHistory}={}){
 const encoder=new TextEncoder(),work=new AbortController();let cancelled=false;
 const body=new ReadableStream({
  start(controller){
   const send=value=>{if(!cancelled)controller.enqueue(encoder.encode(JSON.stringify(value)+'\n'))};
   send({type:'snapshot',data:snapshot,...(completeHistory?{historyPending:true}:{})});
   const started=Date.now();
   Promise.resolve().then(async()=>{
    if(cancelled)return;
    if(completeHistory){
     try{const history=await completeHistory(work.signal);send({type:'history',data:history,durationMs:Date.now()-started});}
     catch{send({type:'history_error'});return;}
    }
    if(cancelled)return;
    try{const ranked=await completeRankings();send({type:'rankings',data:snapshotRankingPatch(ranked),durationMs:Date.now()-started});}
    catch{send({type:'rankings_error'});}
   }).finally(()=>{if(!cancelled)controller.close()});
  },cancel(){cancelled=true;work.abort()}
 });
 return new Response(body,{headers:{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'}});
}
