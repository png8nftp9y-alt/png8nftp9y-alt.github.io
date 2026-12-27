export async function fitpOopRows(bucket,players,tournaments){
 if(!bucket?.get||!players.length)return [];
 const allowed=new Set(players.map(x=>x.id)),rows=new Map();
 const aliases=new Map();
 for(const t of tournaments)if(t.circuit==='fitp')for(const id of [t.competitionId,t.sourceCompetitionId].filter(Boolean))aliases.set(t.playerId+'|'+String(id).toUpperCase(),t);
 {
 const obj=await bucket.get('fitp/oop-v1/live/matches.json');if(!obj)return [];
 for(const [id,list] of Object.entries(await obj.json()))for(const row of list){
 if(!allowed.has(row.playerId)||row.source!=='fitp_oop'||row.circuit!=='fitp'||row.competitionId!==id)continue;
 const t=aliases.get(row.playerId+'|'+id.toUpperCase());
 const k=row.playerId+'|'+row.id,prev=rows.get(k);
 if(prev?.score&&!row.score)continue;
 rows.set(k,{...row,competitionId:t?.competitionId||id,tournamentName:t?.name||t?.tournamentName||row.tournamentName||'Torneo FITP'});
 }
 }
 return [...rows.values()];
}
