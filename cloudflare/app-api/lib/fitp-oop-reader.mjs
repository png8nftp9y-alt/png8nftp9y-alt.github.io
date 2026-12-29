import {cleanFitpRows} from './fitp-live-normalize.mjs';
export async function fitpOopRows(bucket,players,tournaments){
 if(!bucket?.get||!players.length)return [];
 const allowed=new Set(players.map(x=>x.id)),rows=new Map();
 const aliases=new Map();
 for(const t of tournaments)if(t.circuit==='fitp')for(const id of [t.competitionId,t.sourceCompetitionId].filter(Boolean))aliases.set(t.playerId+'|'+String(id).toUpperCase(),t);
 {
 const doc=await fitpDoc(bucket);
 for(const [id,list] of Object.entries(doc))for(const row of list){
 if(!allowed.has(row.playerId)||row.source!=='fitp_oop'||row.circuit!=='fitp'||row.competitionId!==id)continue;
 const t=aliases.get(row.playerId+'|'+id.toUpperCase());
 const k=row.playerId+'|'+row.id,prev=rows.get(k);
 if(prev?.score&&!row.score)continue;
 rows.set(k,{...row,competitionId:t?.competitionId||id,tournamentName:t?.name||t?.tournamentName||row.tournamentName||'Torneo FITP'});
 }
 }
 return structuredClone([...rows.values()]).map(({sides,ownSide,...m})=>m);
}

const cache=new WeakMap();
async function fitpDoc(bucket){
 const now=Date.now(),hit=cache.get(bucket);
 if(hit&&hit.until>now)return hit.doc;
 const object=await bucket.get('fitp/oop-v1/live/matches.json');
 const doc=object?await object.json():{};
 if(!doc||typeof doc!=='object'||!Object.values(doc).every(Array.isArray))throw Error('invalid_fitp_snapshot');
 for(const id of Object.keys(doc))doc[id]=cleanFitpRows(doc[id]);
 cache.set(bucket,{doc,until:now+60000});return doc;
}
export async function fitpOpponent(bucket,card,history,exclude,ageEntries=[]){
 if(!bucket?.get||!/^\d{6,12}$/.test(String(card||'')))return history;
 const out=history.slice();
 for(const [competitionId,list] of Object.entries(await fitpDoc(bucket))){
 const hits=new Map();
 for(const m of list){
 if(m.source!=='fitp_oop'||m.competitionId!==competitionId||!m.sides)continue;
 const sides=m.sides,side=sides.findIndex(t=>t.some(p=>p.profileId===String(card)));
 if(side<0||sides.flat().filter(p=>p.profileId===String(card)).length!==1)continue;
 const self=sides[side].find(p=>p.profileId===String(card));
 const event=self.entryAge||m.event;
 if(event&&m.fitpStart&&!ageEntries.some(t=>t.startDate===m.fitpStart&&t.event===event))ageEntries.push({startDate:m.fitpStart,event});
 if(m.id===exclude)continue;
 const {sides:discard,playerId,playerName,opponent,partner,playerSeed,playerEntryType,opponentEntryTypes,opponentSeeds,partnerSeeds,partnerEntryTypes,opponentSourceIds,partnerSourceIds,ownSide,...base}=m;
 const won=m.outcomeConfirmed===true&&typeof m.won==='boolean'?(side===ownSide?m.won:!m.won):undefined;
 hits.set(m.id,{...base,won,advances:won,opponents:sides[1-side],partners:sides[side].filter(p=>p.profileId!==String(card))});
 }
 if(!hits.size)continue;
 const i=out.findIndex(t=>t.circuit==='fitp'&&[t.competitionId,t.sourceCompetitionId].some(v=>String(v||'').toUpperCase()===competitionId));
 const first=hits.values().next().value,prev=out[i]||{};
 const all=new Map((prev.matches||[]).map(m=>[m.matchId||m.id||JSON.stringify(m),m]));
 for(const [k,v] of hits)all.set(k,v);
 const t={competitionId,name:first.tournamentName,startDate:first.fitpStart,endDate:first.fitpEnd,...prev,circuit:'fitp',drawConfirmed:true,matches:[...all.values()],historyMatchCount:all.size};
 if(i<0)out.push(t);else out[i]=t;
 }
 return out;
}

const categoryCache=new WeakMap();
export async function fitpSinglesCategories(bucket){
 const now=Date.now(),hit=categoryCache.get(bucket);
 if(hit&&hit.until>now)return hit.pending;
 const pending=(async()=>{
  const object=await bucket.get('fitp/oop-v1/live/singles-categories.json');
  return object?await object.json():{};
 })();
 categoryCache.set(bucket,{until:now+60000,pending});
 try{return await pending;}
 catch(error){
  if(categoryCache.get(bucket)?.pending===pending)categoryCache.delete(bucket);
  throw error;
 }
}
