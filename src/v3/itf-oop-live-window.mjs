import {OOP_API as API} from './itf-oop-site.mjs';
import {parseOopDays,parseOopDay} from './itf-oop-source.mjs';
import {ITF_OOP_PREFIX} from '../../cloudflare/app-api/lib/itf-oop.mjs';
export const liveStatusKey=`${ITF_OOP_PREFIX}/live/status.json`;
const shift=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
export const oopWindow=today=>({from:shift(today,-2),until:shift(today,1),today,timeZone:'Europe/Rome'});
const blocked=e=>e.message==='itf_oop_access_protected';
// Retry only failed current/future tasks, after all first-pass acquisitions.
// Keep the ordinary source/session unchanged: no challenge solving or alternate identity.
export async function acquireLiveWindow({selected,publisher,store,get,today,deadline=Infinity,retryDelays=Array(18).fill(60000),sleep=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date().toISOString()}={}){
 const window=oopWindow(today),last=await store.get(liveStatusKey),coverage={...(last?.coverage||{})},tasks=[],pending=new Map(),unpublished=[],processed=[],warnings=[],successful=new Map();
 const key=t=>`${t.tournament.competitionId}|${t.day?.id||'inventory'}`;
 const describe=t=>({competitionId:t.tournament.competitionId,name:t.tournament.name||t.tournament.tournamentName||'',stage:t.day?'oop_day':'days_inventory',...(t.day?{date:t.day.date,orderOfPlayDayId:t.day.id}:{})});
 const record=(t,status,extra={})=>{const k=key(t);coverage[k]={...coverage[k],...describe(t),status,lastAttemptAt:now(),attempts:t.attempts||0,...extra};};
 const snapshots=new Map(selected.map(t=>[t.competitionId,{competitionId:t.competitionId,days:[],matches:[]}]));
 async function attempt(t){
  t.attempts=(t.attempts||0)+1;
  try{
   if(Date.now()>deadline)throw Error('batch_time_budget_exceeded');
   if(!t.day){
    const days=parseOopDays(await get(`${API}/GetOrderOfPlayDays?tournamentKey=${encodeURIComponent(t.tournament.competitionId.toLowerCase())}`,t.tournament.sourceUrl));
    if(!days.length&&publisher.state.competitions[t.tournament.competitionId]?.matches>0)throw Error('itf_oop_inventory_disappeared');
    record(t,'read',{lastSuccessAt:now(),reason:null,availableDays:days});pending.delete(key(t));
    if(!days.length)unpublished.push({competitionId:t.tournament.competitionId,evidence:'official_GetOrderOfPlayDays_empty_array'});
    // Prioritize today and tomorrow, then the two previous days. Future dates beyond
    // tomorrow and earlier dates remain in R2 but are not reread by this live engine.
    for(const day of days.filter(d=>d.date>=window.from&&d.date<=window.until).sort((a,b)=>(a.date<today)-(b.date<today)||a.date.localeCompare(b.date)))tasks.push({tournament:t.tournament,day});
   }else{
    const rows=parseOopDay(await get(`${API}/GetOrderOfPlay?orderOfPlayDayId=${encodeURIComponent(t.day.id)}`,t.tournament.sourceUrl),t.tournament,t.day,now());
    const snapshot=snapshots.get(t.tournament.competitionId);snapshot.days.push(t.day);snapshot.matches.push(...rows);
    record(t,'read',{lastSuccessAt:now(),reason:null,matches:rows.length});pending.delete(key(t));
    successful.set(key(t),{...describe(t),matches:rows.length});
   }
  }catch(error){
   const issue={...describe(t),reason:error.message,attempts:t.attempts,diagnostic:{stage:t.day?'oop_day':'days_inventory',...error.diagnostic},critical:!t.day||t.day.date>=today};
   // A previous day is a visible warning, never silently certified or erased.
   record(t,blocked(error)?'blocked':'incomplete',{reason:error.message,diagnostic:issue.diagnostic});
   pending.set(key(t),{task:t,issue,retry:blocked(error)&&issue.critical});
  }
 }
 for(const tournament of selected){tasks.push({tournament});while(tasks.length)await attempt(tasks.shift());}
 for(const delay of retryDelays){
  const retry=[...pending.values()].filter(p=>p.retry);if(!retry.length||Date.now()+delay>=deadline)break;
  await sleep(delay);
  for(const {task} of retry){await attempt(task);while(tasks.length)await attempt(tasks.shift());}
 }
 const failures=[];
 for(const {issue} of pending.values())(issue.critical?failures:warnings).push(issue);
 // Each successfully read day contributes its latest programs/results even if
 // another day failed. Old rows are retained by native match identity.
 for(const [id,snapshot] of snapshots){
  if(!snapshot.days.length)continue;
  const rows=new Map();for(const row of snapshot.matches.sort((a,b)=>a.date.localeCompare(b.date))){const old=rows.get(row.sourceMatchId);if(old?.status==='completed'&&row.status!=='completed')continue;rows.set(row.sourceMatchId,row);}
  snapshot.matches=[...rows.values()].sort((a,b)=>a.sourceMatchId.localeCompare(b.sourceMatchId));
  try{
   const publication=await publisher.publishWindow(snapshot);
   for(const missing of publication.omitted||[]){
    const issue={competitionId:id,stage:'publication',reason:'itf_oop_match_missing_from_reread_day',...missing,critical:missing.date>=today};
    (issue.critical?failures:warnings).push(issue);
    const c=coverage[`${id}|${missing.orderOfPlayDayId}`];if(c){c.status='incomplete';c.reason=issue.reason;}
   }
   processed.push({competitionId:id,days:snapshot.days.length,matches:snapshot.matches.length});
  }
  catch(error){failures.push({competitionId:id,stage:'publication',reason:error.message,critical:true});}
 }
 await publisher.checkpoint();
 const publicationFailed=new Set(failures.filter(f=>f.stage==='publication').map(f=>f.competitionId));
 for(const t of successful.values())if(!publicationFailed.has(t.competitionId)){const c=coverage[`${t.competitionId}|${t.orderOfPlayDayId}`];c.lastPublishedAt=now();}
 const selectedIds=new Set(selected.map(t=>t.competitionId));
 // Keep only current tournament/window details; archived matches are unaffected.
 for(const [k,row] of Object.entries(coverage))if(!selectedIds.has(row.competitionId)||row.date&&(row.date<window.from||row.date>window.until))delete coverage[k];
 const result={version:1,mode:'live',generatedAt:now(),window,status:failures.length?'red':warnings.length?'partial':'green',selected:selected.length,processed,unpublished,failures,warnings,pending:[...pending.values()].filter(p=>p.retry).map(p=>p.issue),coverage,remaining:0,historyComplete:false,bucketWrites:publisher.writes+1,sourceRequests:get.stats||{},runUrl:process.env.GITHUB_RUN_ID?`https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`:''};
 // One small monitoring object per run, not one write per request or match.
 await store.put(liveStatusKey,result);return result;
}
