import {ITF_OOP_PREFIX,oopBucketKey} from '../../cloudflare/app-api/lib/itf-oop.mjs';
import {OopPublisher} from './itf-oop-store.mjs';
import {parseOopDays,parseOopDay} from './itf-oop-source.mjs';
import {OOP_API,canonicalOopUrl} from './itf-oop-site.mjs';
import {agendaSourceMinutes,agendaSourcePosition} from './agenda-time.mjs';
import {itfBye,itfWalkover} from './itf-match-display.mjs';
export const REPAIR_SCHEMA=2;
export const repairKey=mode=>`${ITF_OOP_PREFIX}/schedule-repair-v2/${mode}.json`;
export function needsScheduleRepair(row){
 if(itfBye(row)||itfWalkover(row))return false;
 if(!agendaSourcePosition(row))return true;
 if(Number.isFinite(agendaSourceMinutes(row)))return false;
 return row.scheduleRevision!==REPAIR_SCHEMA||missingAnchor(row);
}
const missingAnchor=row=>!itfBye(row)&&!itfWalkover(row)&&!Number.isFinite(agendaSourceMinutes(row))&&(!(Number(row.scheduleAnchorMatchNumber)>0)||!Number.isFinite(agendaSourceMinutes({time:row.scheduleAnchorTime})));
const counts=state=>({remaining:Object.values(state.tasks).filter(t=>t.status==='pending').length,gaps:Object.values(state.tasks).filter(t=>t.status==='gap').length,completed:Object.values(state.tasks).filter(t=>t.status==='complete').length});
// Only checkpoint-indexed acquired player buckets. No LIST, calendar crawl,
// reset, missing-object-as-empty, or unobserved subset clock reconstruction.
export async function repairAcquiredSchedules({mode,store,get,batchSize=2,retryGaps=false,deadline=Date.now()+12*60000,now=()=>new Date().toISOString()}={}){
 if(!['live','history'].includes(mode)||!Number.isInteger(batchSize)||batchSize<1||batchSize>8)throw Error('invalid_schedule_repair_scope');
 const checkpoint=await store.get(`${ITF_OOP_PREFIX}/${mode}/checkpoint.json`);
 if(checkpoint&&(checkpoint.version!==1||!checkpoint.competitions))throw Error('invalid_oop_checkpoint');
 let state=await store.get(repairKey(mode));
 if(state&&(state.version!==REPAIR_SCHEMA||state.mode!==mode||!state.tasks))throw Error('invalid_schedule_repair_checkpoint');
 if(!state)state={version:REPAIR_SCHEMA,mode,startedAt:now(),scope:'already_acquired_at_start',tasks:Object.fromEntries(Object.entries(checkpoint?.competitions||{}).filter(([,v])=>v.matches>0).sort(([a],[b])=>a.localeCompare(b)).map(([id])=>[id,{status:'pending'}]))};
 if(retryGaps)for(const task of Object.values(state.tasks))if(task.status==='gap')task.status='pending';
 const selected=Object.entries(state.tasks).filter(([,t])=>t.status==='pending').slice(0,batchSize),processed=[];
 if(!selected.length&&state.summary)return {...state.summary,processed:[]};
 for(const [id,task]of selected){
  if(Date.now()>deadline)break;
  try{
   const current=await store.get(`${ITF_OOP_PREFIX}/${mode}/checkpoint.json`),record=current?.competitions?.[id];if(!record?.buckets)throw Error('acquired_checkpoint_missing');
   const rows=new Map();for(const b of record.buckets){
    if(Date.now()>deadline)throw Error('batch_time_budget_exceeded');
    const doc=await store.get(oopBucketKey(mode,b));if(doc?.version!==1||!doc.players)throw Error('acquired_bucket_missing_or_invalid:'+b);
    for(const list of Object.values(doc.players))for(const row of list)if(row.competitionId===id){const old=rows.get(row.sourceMatchId);if(!old||String(row.observedAt)>String(old.observedAt))rows.set(row.sourceMatchId,row);}
   }
   if(!rows.size)throw Error('acquired_rows_missing');
   const wantedDates=task.retryDates?.length?task.retryDates:[...new Set([...rows.values()].filter(needsScheduleRepair).map(r=>r.date))].sort(),alreadyMissing=[...rows.values()].filter(r=>r.scheduleRevision===REPAIR_SCHEMA&&missingAnchor(r));
   if(!wantedDates.length){Object.assign(task,{status:alreadyMissing.length?'gap':'complete',reason:alreadyMissing.length?'official_start_clock_unavailable':'already_valid',retryDates:[...new Set(alreadyMissing.map(r=>r.date))],checkedAt:now()});processed.push({competitionId:id,sourceReads:0,repairedDays:0});continue;}
   if(wantedDates.some(d=>!/^\d{4}-\d{2}-\d{2}$/.test(d)))throw Error('invalid_acquired_date');
   const sample=[...rows.values()].find(r=>r.tournament?.sourceUrl||r.sourceUrl),rawUrl=sample?.tournament?.sourceUrl||sample?.sourceUrl;if(!rawUrl)throw Error('acquired_source_url_missing');
   const sourceUrl=canonicalOopUrl(rawUrl).replace(/\/order-of-play\/?$/,'/'),tournament={...sample.tournament,sourceUrl,competitionId:id};
   const days=parseOopDays(await get(`${OOP_API}/GetOrderOfPlayDays?tournamentKey=${id.toLowerCase()}`,sourceUrl)),successful=[],incoming=[],failedDates=[],issues=[];let sourceReads=1;
   for(const date of wantedDates){
    if(Date.now()>deadline){failedDates.push(date);issues.push({date,reason:'batch_time_budget_exceeded'});continue;}
    try{const day=days.find(d=>d.date===date);if(!day)throw Error('official_day_no_longer_published');
     sourceReads++;const fresh=parseOopDay(await get(`${OOP_API}/GetOrderOfPlay?orderOfPlayDayId=${day.id}`,sourceUrl),tournament,day,now());if(!fresh.length)throw Error('official_day_empty_preserved');
     if(fresh.some(r=>missingAnchor(r)&&rows.has(r.sourceMatchId)&&!missingAnchor(rows.get(r.sourceMatchId))))throw Error("clock_regression_preserved");
     successful.push(day);incoming.push(...fresh);
     if(fresh.some(missingAnchor)){failedDates.push(date);issues.push({date,reason:'official_start_clock_unavailable'});}
    }catch(error){failedDates.push(date);issues.push({date,reason:error.message});}
   }
   if(successful.length){const publisher=new OopPublisher(store,mode,current,{defer:true}),outcome=await publisher.publishWindow({competitionId:id,days:successful,matches:incoming});await publisher.checkpoint();
    for(const omitted of outcome.omitted)if(!itfBye(rows.get(omitted.sourceMatchId)||{})){failedDates.push(omitted.date);issues.push({...omitted,reason:'source_match_omitted_preserved'});}
   }
   Object.assign(task,{status:failedDates.length?'gap':'complete',retryDates:[...new Set(failedDates)],issues,checkedAt:now()});processed.push({competitionId:id,sourceReads,repairedDays:successful.length,issues});
  }catch(error){Object.assign(task,{status:'gap',reason:error.message,checkedAt:now()});processed.push({competitionId:id,reason:error.message});}
 }
 const totals=counts(state),repairComplete=totals.remaining===0&&totals.gaps===0;
 const result={version:REPAIR_SCHEMA,mode,generatedAt:now(),...totals,repairComplete,status:totals.gaps?'partial':totals.remaining?'running':'green',processed,scope:state.scope,issues:Object.entries(state.tasks).filter(([,t])=>t.status==='gap').map(([competitionId,t])=>({competitionId,...t}))};
 state.summary=result;await store.put(repairKey(mode),state);return result;
}
