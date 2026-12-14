import {API,request} from './itf-common.mjs';
import {officialItfPlayerId} from '../../cloudflare/app-api/lib/itf-oop.mjs';

// Contracts verified against ITF's official bundle.js module 208 and
// 11.bundle.js module 430 (OrderOfPlay), 14 December 2026.
export function oopDate(value){
 const text=String(value||'').trim();
 if(/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(text)){const day=text.slice(0,10);if(new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day)return day;}
 // Require an explicit four-digit year: never infer a historic day from today.
 if(!/\b\d{4}\b/.test(text)||!/[a-z]{3}/i.test(text))throw Error('itf_oop_unrecognized_date:'+text);
 const ms=Date.parse(text.replace(/(\d)(st|nd|rd|th)\b/g,'$1')+' UTC');
 if(!Number.isFinite(ms))throw Error('itf_oop_unrecognized_date:'+text);
 return new Date(ms).toISOString().slice(0,10);
}
export function parseOopDays(raw){
 if(!Array.isArray(raw))throw Error('itf_oop_invalid_days_schema');
 const days=raw.map(day=>{
  const id=String(day?.orderOfPlayDayId||'');if(!/^\d+$/.test(id))throw Error('itf_oop_invalid_day_id');
  return {id,date:oopDate(day.playDateString)};
 });
 if(new Set(days.map(d=>d.id)).size!==days.length)throw Error('itf_oop_duplicate_days');
 return days.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
}
function player(raw){
 if(!raw)return null;
 const officialId=officialItfPlayerId(raw),name=[raw.givenName,raw.familyName].filter(Boolean).join(' ').trim();
 if(!name)return null;
 return {officialId,sourcePlayerId:String(raw.playerId||''),name,nationality:String(raw.nationality||''),profileLink:String(raw.profileLink||'')};
}
function scores(teams){
 const a=teams[0].scores,b=teams[1].scores;
 if(!Array.isArray(a)||!Array.isArray(b))throw Error('itf_oop_invalid_scores');
 const formatted=[];for(let i=0;i<Math.max(a.length,b.length);i++){
  if(a[i]==null&&b[i]==null)continue;
  if(a[i]==null||b[i]==null)throw Error('itf_oop_incomplete_score_pair');
  const part=s=>{if(!/^\d+$/.test(String(s.score)))throw Error('itf_oop_invalid_score');return String(s.score)+(s.losingScore!=null?`(${s.losingScore})`:'');};
  formatted.push(part(a[i])+'-'+part(b[i]));
 }return formatted.join(' ');
}
export function parseOopDay(raw,tournament,day,observedAt){
 if(!Array.isArray(raw))throw Error('itf_oop_invalid_courts_schema');
 const rows=[],seen=new Set();
 for(const court of raw){
  if(!Array.isArray(court.matches))throw Error('itf_oop_invalid_matches_schema');
  for(const match of court.matches){
   const sourceMatchId=String(match.matchId||'');if(!sourceMatchId||!/^[a-z0-9-]+$/i.test(sourceMatchId))throw Error('itf_oop_invalid_match_id');
   if(seen.has(sourceMatchId))throw Error('itf_oop_duplicate_match');seen.add(sourceMatchId);
   if(!Array.isArray(match.teams)||match.teams.length!==2)throw Error('itf_oop_invalid_teams');
   const teams=match.teams.map(team=>{
    if(!Array.isArray(team.players))throw Error('itf_oop_invalid_players');
    return {players:team.players.map(player).filter(Boolean),isWinner:team.isWinner===true,seeding:team.seeding??null,entryStatus:String(team.entryStatus||''),scores:team.scores};
   });
   if(teams.filter(t=>t.isWinner).length>1)throw Error('itf_oop_conflicting_winners');
   const schedule=String(match.schedule||''),exact=schedule.replace(/^(?:starting(?:\s+at)?|not\s+before)\s*/i,'').match(/^(\d{1,2})[:.](\d{2})(?:\s*(AM|PM))?$/i);
   let time='';if(exact){let hour=Number(exact[1]);if(exact[3]){if(hour<1||hour>12)throw Error('itf_oop_invalid_time');hour=hour%12+(/PM/i.test(exact[3])?12:0);}if(hour>23||Number(exact[2])>59)throw Error('itf_oop_invalid_time');time=String(hour).padStart(2,'0')+':'+exact[2];}
   const score=scores(teams),complete=teams.some(t=>t.isWinner),event=String(match.eventDesc||match.matchDescription||'');
   rows.push({sourceMatchId,competitionId:tournament.competitionId.toUpperCase(),date:day.date,orderOfPlayDayId:day.id,observedAt,sourceUrl:tournament.sourceUrl.replace(/\/$/,'')+'/order-of-play/',tournament:{name:tournament.name||tournament.tournamentName||'',location:tournament.location||'',startDate:tournament.startDate,endDate:tournament.endDate,sourceUrl:tournament.sourceUrl},tournamentName:tournament.name||tournament.tournamentName||'',event,draw:event,round:String(match.roundGroupDesc||''),eventClassificationCode:String(match.eventClassificationCode||''),matchType:teams.some(t=>t.players.length>1)?'doubles':'singles',court:String(court.courtName||''),courtMatchNumber:match.matchNumber??null,time,scheduleLabel:schedule,notBefore:/^not\s+before/i.test(schedule),followedBy:/followed\s+by/i.test(schedule),afterRest:/after\s+rest/i.test(schedule),retired:match.resultStatusCode==='RET',walkover:match.resultStatusCode==='WO',status:complete?'completed':'scheduled',resultStatusCode:String(match.resultStatusCode||''),resultStatusDesc:String(match.resultStatusDesc||''),playStatusCode:String(match.playStatusCode||''),playStatusDesc:String(match.playStatusDesc||''),score,teams});
  }
 }
 return rows;
}
export async function fetchOopJson(url,sourceUrl,{fetcher=fetch,env=process.env}={}){
 const endpoint=String(env.ITF_ACQUISITION_URL||'').replace(/\/v1\/factsheet\/?$/,'/v1/fetch');
 if(endpoint&&env.ITF_ACQUIRER_TOKEN){
  const r=await fetcher(endpoint,{method:'POST',signal:AbortSignal.timeout(60000),headers:{authorization:`Bearer ${env.ITF_ACQUIRER_TOKEN}`,'content-type':'application/json'},body:JSON.stringify({url,referer:sourceUrl,responseType:'json'})});
  if(!r.ok)throw Error('itf_oop_acquirer_http_'+r.status);
  const data=await r.json();if(!data.ok||data.responseKind!=='json'||data.json==null)throw Error('itf_oop_source_unavailable_'+(data.status||data.responseKind||'unknown'));
  return data.json;
 }
 const r=await request(url);if(!r.ok||r.incapsula||!r.json)throw Error('itf_oop_source_http_'+r.status);
 return r.json;
}
export async function acquireOop(tournament,{get=fetchOopJson,now=new Date().toISOString(),previousDays=[],deadline=Infinity}={}){
 const days=parseOopDays(await get(`${API}/GetOrderOfPlayDays?tournamentKey=${encodeURIComponent(tournament.competitionId.toLowerCase())}`,tournament.sourceUrl));
 const missing=previousDays.filter(id=>!days.some(day=>day.id===id));if(missing.length)throw Error('itf_oop_days_disappeared:'+missing.join(','));
 const matches=new Map();for(const day of days){
  if(Date.now()>deadline)throw Error('batch_time_budget_exceeded');
  const raw=await get(`${API}/GetOrderOfPlay?orderOfPlayDayId=${encodeURIComponent(day.id)}`,tournament.sourceUrl);
  for(const row of parseOopDay(raw,tournament,day,now)){
   const previous=matches.get(row.sourceMatchId);if(previous?.status==='completed'&&row.status!=='completed')throw Error('itf_oop_completed_match_regressed');
   matches.set(row.sourceMatchId,row);
  }
 }
 return {competitionId:tournament.competitionId.toUpperCase(),days,matches:[...matches.values()].sort((a,b)=>a.sourceMatchId.localeCompare(b.sourceMatchId))};
}
