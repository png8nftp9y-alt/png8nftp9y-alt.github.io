import {collectCalendarAtTail} from './itf-calendar-tail-queue.mjs';
import {requestCalendarPage} from './itf-calendar-retry.mjs';
import {NOW,TODAY,FROM,HISTORY_FROM,PAST_DAYS,HORIZON_DAYS,API,REGIONS,regionFor,request,writeJson,addDays,iso,abs} from './itf-common.mjs';
const SHARD=process.env.ITF_REGION_SHARD||'europe';
if(![...Object.keys(REGIONS),'other','global'].includes(SHARD))throw new Error(`Unknown ITF region shard ${SHARD}`);
const UNTIL=iso(addDays(new Date(TODAY+'T00:00:00Z'),HORIZON_DAYS)),TAKE=100;
const nationBatches=['other','global'].includes(SHARD)?['']:(()=>{const c=REGIONS[SHARD],o=[];for(let i=0;i<c.length;i+=20)o.push(c.slice(i,i+20).join(','));return o;})();
const tournaments=new Map(),queries=[],errors=[],rawIds=new Set();let globalTotal=null,receivedItems=0;
function record(x){
 const id=String(x.tournamentKey||'').toUpperCase(),startDate=String(x.startDate||'').slice(0,10),endDate=String(x.endDate||'').slice(0,10),country=String(x.hostNationCode||'').toUpperCase(),region=regionFor(country);
 if(SHARD==='global'&&(!id||!/^\d{4}-\d{2}-\d{2}$/.test(startDate)||!/^\d{4}-\d{2}-\d{2}$/.test(endDate)||startDate>endDate||endDate<FROM||startDate>UNTIL||rawIds.has(id)))throw Error('global_calendar_invalid_or_duplicate_record');
 if(!id||!startDate||!endDate||endDate<FROM||startDate>UNTIL)return;
 if(SHARD==='other'&&region!=='other')return;
 rawIds.add(id);const sourceUrl=abs(x.tournamentLink);
 tournaments.set(id,{circuit:'itf',competitionId:id,tournamentName:x.tournamentName||x.name||x.promotionalName||id,promotionalName:x.promotionalName||'',location:[x.venue,x.hostNation].filter(Boolean).join(', '),venue:x.venue||'',hostNation:x.hostNation||'',hostNationCode:country,region,category:x.category||'',surface:x.surfaceDesc||'',surfaceCode:x.surfaceCode||'',indoorOutdoor:x.indoorOrOutDoor||'',startDate,endDate,sourceUrl,acceptanceListUrl:sourceUrl+'acceptance-list/',drawsResultsUrl:sourceUrl+'draws-and-results/',lastSeen:NOW,metadataSource:'official_itf_calendar_api'});
}
if(SHARD==='global'){
 const calendarUrl=skip=>{
  const u=new URL(`${API}/GetCalendar`);
  for(const[k,v]of Object.entries({circuitCode:'JT',searchString:'',skip:String(skip),take:String(TAKE),nationCodes:'',zoneCodes:'',dateFrom:FROM,dateTo:UNTIL,indoorOutdoor:'',categories:'',isOrderAscending:'true',orderField:'StartDate',surfaceCodes:'',singlesDrawFormat:''}))u.searchParams.set(k,v);
  return u;
 };
 const queue=await collectCalendarAtTail({requestPage:skip=>requestCalendarPage(calendarUrl(skip),{request,delays:[]}),take:TAKE,deadline:Date.now()+18*60000,onProgress:event=>console.warn(JSON.stringify({status:'itf_calendar_tail_queue',...event}))});
 globalTotal=queue.totalItems;receivedItems=queue.receivedItems;queries.push(...queue.queries);
 errors.push(...queue.pending.map(p=>({nationCodes:'GLOBAL',skip:p.skip,error:p.reason,diagnostic:p.diagnostic,attempts:p.attempts,retryable:p.retryable})));
 for(const page of queue.pages)for(const x of page.items)try{record(x);}catch(error){errors.push({nationCodes:'GLOBAL',skip:page.skip,error:error.message});}
 if(!queue.complete&&!errors.length)errors.push({error:'global_calendar_incomplete'});
}else{
for(const nationCodes of nationBatches){
 let skip=0,total=Infinity;
 while(skip<total){
  const u=new URL(`${API}/GetCalendar`);
  for(const[k,v]of Object.entries({circuitCode:'JT',searchString:'',skip:String(skip),take:String(TAKE),nationCodes,zoneCodes:'',dateFrom:FROM,dateTo:UNTIL,indoorOutdoor:'',categories:'',isOrderAscending:'true',orderField:'StartDate',surfaceCodes:'',singlesDrawFormat:''}))u.searchParams.set(k,v);
  try{
   const r=await requestCalendarPage(u,{request,onRetry:event=>console.warn(JSON.stringify({status:'itf_calendar_page_retry',shard:SHARD,nationCodes:nationCodes||'GLOBAL',skip,...event}))});
   if(SHARD==='global'){
    const n=Number(r.json.totalItems);
    if(r.json.totalItems==null||!Number.isSafeInteger(n)||n<0||globalTotal!==null&&n!==globalTotal)throw Error('global_calendar_total_missing_or_changed');
    globalTotal=n;
    if(skip+r.json.items.length>n||!r.json.items.length&&skip<n)throw Error('global_calendar_pagination_incomplete');
   }
   for(const x of r.json.items)record(x);
   total=Number(r.json.totalItems)||r.json.items.length;receivedItems+=r.json.items.length;
   queries.push({nationCodes:nationCodes||'GLOBAL',skip,take:TAKE,items:r.json.items.length,totalItems:total});
   if(!r.json.items.length)break;
   skip+=r.json.items.length;if(skip>10000)throw Error('calendar_pagination_saturated');
  }catch(e){errors.push({nationCodes:nationCodes||'GLOBAL',skip,error:e.message,...(e.calendarDiagnostic?{diagnostic:e.calendarDiagnostic}:{})});break;}
 }
}
}
if(SHARD==='global'&&!errors.length&&(globalTotal!==receivedItems||globalTotal!==tournaments.size))errors.push({error:'global_calendar_count_mismatch',totalItems:globalTotal,receivedItems,uniqueItems:tournaments.size});
const list=[...tournaments.values()].sort((a,b)=>a.startDate.localeCompare(b.startDate)||a.competitionId.localeCompare(b.competitionId));
const out={version:1,generatedAt:NOW,status:SHARD==='global'?(errors.length?'itf_tournament_global_calendar_partial':'itf_tournament_global_calendar_complete'):(errors.length?'itf_tournament_region_shard_partial':'itf_tournament_region_shard_complete'),shard:SHARD,coverageMode:'rolling_window_with_permanent_database',historyFrom:HISTORY_FROM,coverageFrom:FROM,coverageUntil:UNTIL,pastDays:PAST_DAYS,horizonDays:HORIZON_DAYS,...(SHARD==='global'?{globalCalendar:{allNations:true,totalItems:globalTotal,receivedItems}}:{}),queries,tournamentsFound:list.length,tournaments:list,errors};
await writeJson(`dist/v3/shards/itf/tournaments-${SHARD}.json`,out);console.log(JSON.stringify({...out,tournaments:undefined},null,2));if(errors.length)process.exit(2);
