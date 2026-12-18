import {acquireLiveWindow} from './itf-oop-live-window.mjs';
import {cancellationEvidence} from './itf-cancelled-tournaments.mjs';
import {createOopReader} from './itf-oop-http.mjs';
import {createOopBrowserSource} from './itf-oop-browser.mjs';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {HISTORY_FROM,TODAY} from './itf-common.mjs';
import {OOP_ORIGIN,OOP_API as API,canonicalOopUrl} from './itf-oop-site.mjs';
import {acquireOop,fetchOopJson,parseOopDays,parseOopDay} from './itf-oop-source.mjs';
import {awsOopStore,OopPublisher} from './itf-oop-store.mjs';
import {ITF_OOP_PREFIX} from '../../cloudflare/app-api/lib/itf-oop.mjs';
const shift=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
export function selectOopTournaments(tournaments,mode,today,state={},retryGaps=false){
 return tournaments.filter(t=>{
  if(cancellationEvidence(t))return false;
  if(!t.competitionId||!t.startDate||!t.endDate||!/^https:\/\/www\.(?:itftennis\.com|world\.tennis)\/en\/tournament\//.test(t.sourceUrl||''))return false;
  if(mode==='live')return (t.qualificationStartDate||t.startDate)<=shift(today,1)&&t.endDate>=shift(today,-3);
  const previous=state[t.competitionId.toUpperCase()];return t.endDate>=HISTORY_FROM&&t.endDate<today&&(!previous||['error'].includes(previous.status)||retryGaps&&previous.status==='gap');
 }).sort((a,b)=>a.startDate.localeCompare(b.startDate)||a.competitionId.localeCompare(b.competitionId));
}
export async function historicalOopCatalogue({get=fetchOopJson,today=TODAY}={}){
 const until=shift(today,-1),tournaments=[],seen=new Set();let skip=0,total=Infinity;
 while(skip<total){
  const q=new URLSearchParams({circuitCode:'JT',searchString:'',skip:String(skip),take:'100',nationCodes:'',zoneCodes:'',dateFrom:shift(HISTORY_FROM,-14),dateTo:until,indoorOutdoor:'',categories:'',isOrderAscending:'true',orderField:'StartDate',surfaceCodes:'',singlesDrawFormat:''});
  const raw=await get(`${API}/GetCalendar?${q}`,OOP_ORIGIN+'/en/tournament-calendar/world-tennis-tour-juniors-calendar/');
  if(!Array.isArray(raw?.items)||!Number.isInteger(Number(raw.totalItems))||Number(raw.totalItems)<0)throw Error('itf_oop_calendar_schema');
  total=Number(raw.totalItems);if(!raw.items.length&&skip<total)throw Error('itf_oop_calendar_incomplete');
  for(const t of raw.items){
   const competitionId=String(t.tournamentKey||'').toUpperCase();if(!/^J-[A-Z0-9-]+$/.test(competitionId)||seen.has(competitionId))throw Error('itf_oop_calendar_duplicate_or_missing_key');seen.add(competitionId);
   const sourceUrl=canonicalOopUrl(new URL(t.tournamentLink,OOP_ORIGIN).href);
   const source=new URL(sourceUrl);if(source.origin!==OOP_ORIGIN||!source.pathname.toUpperCase().endsWith('/'+competitionId+'/')||!/^\d{4}-\d{2}-\d{2}/.test(String(t.startDate||''))||!/^\d{4}-\d{2}-\d{2}/.test(String(t.endDate||'')))throw Error('itf_oop_calendar_invalid_tournament');
   tournaments.push({competitionId,tournamentName:t.tournamentName||t.name||'',startDate:String(t.startDate||'').slice(0,10),endDate:String(t.endDate||'').slice(0,10),location:[t.venue,t.hostNation].filter(Boolean).join(', '),sourceUrl});
  }
  skip+=raw.items.length;if(skip>10000)throw Error('itf_oop_calendar_pagination_limit');
 }
 if(!tournaments.length)throw Error('itf_oop_historical_catalogue_unexpectedly_empty');
 return {version:1,coverageFrom:HISTORY_FROM,coverageUntil:until,tournaments};
}
export async function runOop({mode,store,repairCompetition='',repairDate='',get=fetchOopJson,catalogue,today=TODAY,batchSize=8,retryGaps=false,liveRetryDelays=Array(18).fill(60000),deadline=Date.now()+18*60000,onSourceFailure=event=>console.warn(JSON.stringify({event:'itf_oop_source_failure',...event}))}={}){
 if(!['live','history'].includes(mode))throw Error('Invalid ITF OOP mode');
 const reader=createOopReader({read:get,deadline,onFailure:onSourceFailure});
 const saved=await store.get(`${ITF_OOP_PREFIX}/${mode}/checkpoint.json`),publisher=new OopPublisher(store,mode,saved,{defer:true});
 // Explicit manual repair: one tournament/day, no calendar scan or chained history.
 if(repairCompetition||repairDate){
  if(mode!=='live'||!/^J-[A-Z0-9-]+$/.test(repairCompetition)||!/^\d{4}-\d{2}-\d{2}$/.test(repairDate)||new Date(repairDate+'T00:00:00Z').toISOString().slice(0,10)!==repairDate||repairDate<HISTORY_FROM||repairDate>shift(today,1))throw Error('itf_oop_invalid_targeted_day');
  const tournament=catalogue?.tournaments?.find(t=>String(t.competitionId).toUpperCase()===repairCompetition);
  if(!tournament||repairDate<shift(tournament.qualificationStartDate||tournament.startDate,-7)||repairDate>tournament.endDate)throw Error('itf_oop_targeted_tournament_day_not_in_catalogue');
  const days=parseOopDays(await reader(`${API}/GetOrderOfPlayDays?tournamentKey=${repairCompetition.toLowerCase()}`,tournament.sourceUrl)),day=days.find(d=>d.date===repairDate);
  if(!day)throw Error('itf_oop_targeted_day_not_published');
  const matches=parseOopDay(await reader(`${API}/GetOrderOfPlay?orderOfPlayDayId=${day.id}`,tournament.sourceUrl),tournament,day,new Date().toISOString());
  if(!matches.length)throw Error('itf_oop_targeted_day_empty_preserved');
  const outcome=await publisher.publishWindow({competitionId:repairCompetition,days:[day],matches});await publisher.checkpoint();
  return {version:1,mode:'live',targetedRepair:true,status:outcome.omitted.length?'partial':'green',processed:[{competitionId:repairCompetition,date:repairDate,days:1,matches:matches.length}],omitted:outcome.omitted,failures:[],remaining:0,sourceRequests:reader.stats,bucketWrites:publisher.writes};
 }
 if(mode==='history'){
  catalogue=await store.get(`${ITF_OOP_PREFIX}/history/catalogue.json`);
  if(!catalogue||catalogue.coverageFrom!==HISTORY_FROM||catalogue.coverageUntil<shift(today,-1)){
   catalogue=await historicalOopCatalogue({get:reader,today});await store.put(`${ITF_OOP_PREFIX}/history/catalogue.json`,catalogue);
  }
 }
 if(!Array.isArray(catalogue?.tournaments))throw Error('itf_oop_missing_catalogue');
 const cancelledExcluded=catalogue.tournaments.filter(t=>cancellationEvidence(t)&&(mode==='history'?t.endDate>=HISTORY_FROM&&t.endDate<today:(t.qualificationStartDate||t.startDate)<=shift(today,1)&&t.endDate>=shift(today,-3))).map(t=>t.competitionId);
 const queue=selectOopTournaments(catalogue.tournaments,mode,today,publisher.state.competitions,retryGaps);
 const selected=mode==='history'?queue.slice(0,batchSize):queue,failures=[],processed=[],gaps=[],unpublished=[];
 if(mode==='live'){const result=await acquireLiveWindow({selected,publisher,store,get:reader,today,deadline,retryDelays:liveRetryDelays});return {...result,cancelledExcluded};}
 for(const tournament of selected){
  if(Date.now()>deadline){failures.push({competitionId:tournament.competitionId,reason:'batch_time_budget_exceeded'});break;}
  const id=tournament.competitionId.toUpperCase(),previous=publisher.state.competitions[id];
  try{
   const snapshot=await acquireOop(tournament,{get:reader,previousDays:previous?.days||[],deadline});
   if(mode==='history')snapshot.matches=snapshot.matches.filter(m=>m.date>=HISTORY_FROM);
   // The live engine rereads every published day even if already acquired.
   if(mode==='history'&&(!snapshot.days.length||!snapshot.matches.length)){
    publisher.state.competitions[id]={...previous,status:'gap',reason:'official_oop_unavailable_or_empty'};gaps.push(id);continue;
   }
   await publisher.publish(snapshot);if(!snapshot.days.length){unpublished.push({competitionId:id,evidence:'official_GetOrderOfPlayDays_empty_array'});continue;}processed.push({competitionId:id,days:snapshot.days.length,matches:snapshot.matches.length});
  }catch(error){
   failures.push({competitionId:id,reason:error.message,...(error.diagnostic?{diagnostic:error.diagnostic}:{})});
   // Keep the last good publication and its inventory. Errors never certify empty.
   if(!previous)publisher.state.competitions[id]={status:'error',reason:error.message};
  }
 }
 // At most one PUT per changed player bucket in this batch, then its checkpoint.
 await publisher.checkpoint();
 const remaining=mode==='history'?selectOopTournaments(catalogue.tournaments,mode,today,publisher.state.competitions,false).length:0;
 const allGaps=Object.entries(publisher.state.competitions).filter(([,v])=>v.status==='gap').map(([competitionId,v])=>({competitionId,reason:v.reason}));
 return {version:1,mode,generatedAt:new Date().toISOString(),status:failures.length?'red':mode==='history'&&remaining===0&&allGaps.length?'partial':'green',historyFrom:HISTORY_FROM,selected:selected.length,cancelledExcluded,processed,unpublished,sourceRequests:reader.stats,failures,gaps:allGaps,remaining,bucketWrites:publisher.writes,historyComplete:mode==='history'&&remaining===0&&allGaps.length===0&&failures.length===0};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const mode=process.argv[2];let result,browser;
 try{
  const catalogue=mode==='live'?JSON.parse(await fs.readFile('dist/v3/source_itf_tournaments.json','utf8')):null;
  if(process.env.ITF_OOP_TRANSPORT==='browser')browser=await createOopBrowserSource();
  else if(process.env.ITF_OOP_TRANSPORT&&!['direct','authorized_acquirer'].includes(process.env.ITF_OOP_TRANSPORT))throw Error('itf_oop_unknown_transport');
  result=await runOop({mode,repairCompetition:String(process.env.ITF_OOP_REPAIR_COMPETITION||'').trim().toUpperCase(),repairDate:String(process.env.ITF_OOP_REPAIR_DATE||'').trim(),store:awsOopStore(),catalogue,...(browser?{get:browser.read}:{}),batchSize:Number(process.env.ITF_OOP_BATCH_SIZE||8),retryGaps:process.env.ITF_OOP_RETRY_GAPS==='true'});
  result.transport=browser?'browser_session':'direct_or_configured_acquirer';if(browser)result.browser=browser.stats;
 }catch(error){result={mode,status:'red',failures:[{reason:error.message,...(error.diagnostic?{diagnostic:error.diagnostic}:{})}]};}
 finally{await browser?.close();}
 await fs.mkdir('dist/v3/itf-oop',{recursive:true});await fs.writeFile(`dist/v3/itf-oop/${mode}-summary.json`,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result,null,2));
 if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,`\n## ITF OOP ${mode}\n\nStato: **${result.status}** · acquisiti: ${result.processed?.length||0} · rimanenti: ${result.remaining??'?'} · lacune: ${result.gaps?.length||0}\n\n\`\`\`json\n${JSON.stringify(result,null,2)}\n\`\`\`\n`);
 if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,`remaining=${result.remaining||0}\n`);
 if(result.status==='red'||result.targetedRepair&&result.status!=='green')process.exitCode=2;else if(mode==='history'&&result.status!=='green')process.exitCode=2;
}
