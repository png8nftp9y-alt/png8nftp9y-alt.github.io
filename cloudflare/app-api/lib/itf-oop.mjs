import {itfBye,itfWalkover} from '../../../src/v3/itf-match-display.mjs';
// Shared by acquisition and the Worker. Fixed R2 keys: no LIST operations.
export const ITF_OOP_PREFIX='itf/oop-v1';
export function oopBucket(id){let h=2166136261;for(const c of String(id))h=Math.imul(h^c.charCodeAt(0),16777619);return (h>>>0)%4096;}
export const oopBucketKey=(mode,bucket)=>`${ITF_OOP_PREFIX}/${mode}/players/${bucket}.json`;
export function officialItfPlayerId(player={}){
 const link=String(player.profileLink||'');
 let urlId='';try{const u=new URL(link,'https://www.itftennis.com');if(['www.itftennis.com','itftennis.com','www.world.tennis','world.tennis'].includes(u.hostname))urlId=u.pathname.match(/\/en\/players\/[^/]+\/(800\d{6})\//i)?.[1]||'';}catch{}
 const id=/^800\d{6}$/.test(String(player.playerId||''))?String(player.playerId):'';
 if(id&&urlId&&id!==urlId)throw Error('itf_oop_player_identity_conflict');
 return urlId||id;
}
const reverse=value=>String(value||'').split(' ').map(set=>{const m=set.match(/^(\d+)(\(\d+\))?-(\d+)(\(\d+\))?$/);return m?`${m[3]}${m[4]||''}-${m[1]}${m[2]||''}`:set;}).join(' ');
export function oopMatchKey(row){return `${String(row.competitionId||'').toUpperCase()}|${row.sourceMatchId||row.itfOopMatchId||''}`;}
export function projectOopMatch(row,player,id){
 if(itfBye(row))return null;
 if(itfWalkover(row))row={...row,walkover:true,score:'W/O',status:'completed'};
 const index=row.teams.findIndex(team=>team.players.some(p=>p.officialId===id));if(index<0)return null;
 const own=row.teams[index],opponents=row.teams.flatMap((team,i)=>i===index?[]:team.players),partners=own.players.filter(p=>p.officialId!==id);
 const participant=(p,team)=>({...p,id:p.officialId||'',profileId:p.officialId||'',worldTennisId:p.officialId||'',sourceCircuit:'itf',sourcePlayerId:p.officialId||'',nationalityCode:p.nationality||'',seed:team.seeding??null,entryType:team.entryStatus||''});
 const opponentPeople=row.teams.flatMap((team,i)=>i===index?[]:team.players.map(p=>participant(p,team))),partnerPeople=partners.map(p=>participant(p,own));
 const score=index===0?row.score:reverse(row.score),winners=row.teams.map((t,i)=>t.isWinner?i:null).filter(i=>i!==null),confirmed=winners.length===1;
 const matchId=`match_itf_oop_${row.competitionId.toLowerCase()}_${row.sourceMatchId}`;
 return {...row,id:matchId,matchId,playerId:player.id,playerName:player.name,circuit:'itf',itfOopMatchId:row.sourceMatchId,source:'itf_oop',playerItfProfileId:id,playerSeed:own.seeding??null,playerEntryType:own.entryStatus||'',players:row.teams.flatMap(t=>t.players.map(p=>participant(p,t))),opponents:opponentPeople,partners:partnerPeople,opponentSourceIds:opponents.map(p=>p.officialId),partnerSourceIds:partners.map(p=>p.officialId),opponentSeeds:opponentPeople.map(p=>p.seed),opponentEntryTypes:opponentPeople.map(p=>p.entryType),partnerSeeds:partnerPeople.map(p=>p.seed),partnerEntryTypes:partnerPeople.map(p=>p.entryType),scorePerspective:'player',score,result:score,opponent:opponents.map(p=>p.name).join(' / '),opponentOptions:opponents.map(p=>p.name),opponentNationalities:opponents.map(p=>p.nationality),opponentItfProfileIds:opponents.map(p=>p.officialId),partner:partners.map(p=>p.name).join(' / '),partnerNationalities:partners.map(p=>p.nationality),partnerItfProfileIds:partners.map(p=>p.officialId),teamIndex:index,outcomeConfirmed:confirmed,...(confirmed?{won:winners[0]===index,advances:winners[0]===index}:{won:undefined,advances:undefined})};
}

export async function readItfOop(bucket,players,identities){
 if(!bucket?.get)return {matches:[],tournaments:[],diagnostics:{bindingAvailable:false,players:players.map(p=>({playerId:p.id,officialId:identities(p)||'',matches:0})),errors:[]}};
 const wanted=players.map(p=>({p,id:identities(p)})).filter(x=>/^800\d{6}$/.test(x.id));
 const ids=[...new Set(wanted.map(x=>oopBucket(x.id)))],documents=new Map(),errors=[];
 // Bound concurrent object reads; one GET per mode/bucket, independent of user count.
 for(let offset=0;offset<ids.length;offset+=4)await Promise.all(ids.slice(offset,offset+4).flatMap(b=>['history','live'].map(async mode=>{
  try{const object=await bucket.get(oopBucketKey(mode,b));if(!object)return;const data=await object.json();if(data?.version!==1||!data.players)throw Error('invalid_itf_oop_bucket');documents.set(`${mode}|${b}`,data);}catch(error){errors.push({mode,bucket:b,reason:error.message});console.error('itf_oop_read_failed',{mode,bucket:b,reason:error.message});}
 })));
 const matches=[],tournaments=[];
 for(const {p,id} of wanted){
  const merged=new Map();
  for(const mode of ['history','live'])for(const row of documents.get(`${mode}|${oopBucket(id)}`)?.players?.[id]||[]){
   const key=oopMatchKey(row),previous=merged.get(key);
   if(!previous||row.observedAt>previous.observedAt||row.observedAt===previous.observedAt&&mode==='live')merged.set(key,row);
  }
  const tourneys=new Map();for(const row of merged.values()){
   const projected=projectOopMatch(row,p,id);if(projected)matches.push(projected);
   tourneys.set(row.competitionId,{...row.tournament,id:`itf_oop_${row.competitionId}`,circuit:'itf',competitionId:row.competitionId,playerId:p.id,playerName:p.name,calendarState:'draw_confirmed',entryStatus:'official_draw'});
  }tournaments.push(...tourneys.values());
 }
 return {matches,tournaments,diagnostics:{bindingAvailable:true,players:players.map(p=>({playerId:p.id,officialId:identities(p)||'',matches:matches.filter(m=>m.playerId===p.id).length})),objectsRead:[...documents.keys()],errors}};
}

export function mergeItfOopMatches(existing,incoming){
 const keys=new Map(incoming.map(m=>[`${m.playerId}|${oopMatchKey(m)}`,m]));
 const replacements=new Map();
 const kept=existing.filter(m=>{
  if(m.circuit!=='itf')return true;
  const key=`${m.playerId}|${oopMatchKey(m)}`;
  if((m.sourceMatchId||m.itfOopMatchId)&&keys.has(key)){replacements.set(keys.get(key),m);return false;}
  // Legacy draw IDs include an event segment; compare only the native ID suffix.
  const replacement=incoming.find(n=>n.playerId===m.playerId&&String(n.competitionId).toUpperCase()===String(m.competitionId).toUpperCase()&&String(m.matchId||m.id||'').endsWith('_'+n.sourceMatchId));
  if(replacement)replacements.set(replacement,m);return !replacement;
 });
 return [...kept,...incoming.map(row=>{const previous=replacements.get(row);return previous?{...previous,...row,...(!row.roundNumber&&previous.roundNumber?{roundNumber:previous.roundNumber}:{}),...(!row.eventClassificationCode&&previous.eventClassificationCode?{eventClassificationCode:previous.eventClassificationCode}:{}),id:previous.id,matchId:previous.matchId||previous.id}:row;})];
}
