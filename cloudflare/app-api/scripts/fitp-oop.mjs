import {cleanFitpRows} from '../lib/fitp-live-normalize.mjs';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

import {execFileSync} from 'node:child_process';
import {openReadOnlyD1} from '../lib/read-only-d1-client.mjs';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {selectedFitpLinksPlayers} from '../lib/fitp-draw-links-lite-producer.mjs';
import {fitpDrawLinks} from '../lib/fitp-draw-links.mjs';
import {pacedFitpFetch} from '../lib/fitp-paced-fetch.mjs';
import {singlesCategories,splitLive,acceptsSlot,updateSchedule,fitpGate,excludedOopPdf,activeFiles,phaseComplete,reuseClosed,fullPass,liveCatalog,mergeSlot,day,parse,drawRows,project,bindProfiles} from '../../../src/v3/fitp-oop.mjs';
const mode=process.argv[2],merge=process.argv[3]==='merge',count=8,index=Number(process.env.SHARD);
if(!['oop','results'].includes(mode)||!process.env.GITHUB_RUN_ID||(!merge&&(!Number.isInteger(index)||index<0||index>=count)))throw Error('invalid live job');
const run=process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT,deadline=Date.now()+(mode==='results'&&!merge?505000:205000);
const today=process.env.FITP_DAY||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
const archive=privateR2Client(),root='fitp/oop-v1/live',read=async k=>await (await archive.get(root+'/'+k+'.json'))?.json();
const state=await read(mode+'-state')||{},data=await read('matches')||{},publishedSchedule=await read('schedule'),schedule=publishedSchedule||{};
if(mode==='results'&&!publishedSchedule)throw Error('FITP schedule not published');
const entries=JSON.parse(readFileSync('dist/v3/source_fitp_tournaments.json')).tournaments;
if(!Array.isArray(entries)||!entries.length)throw Error('catalogo CourtWatch vuoto');
const all=liveCatalog(entries,today);
const eligible=mode==='oop'?all:all.filter(t=>schedule[t.competitionId]?.length);
const groups=splitLive(eligible,state,count);
const stage=i=>mode+'-stage-'+i;
if(merge){
 const summary={mode,at:new Date().toISOString(),targets:eligible.length,catalog:all.length,done:0,errors:0,deferred:0,retried:0,missing:[],blocked:false,failed:[]};
 const oldData=JSON.stringify(data),oldSlots=JSON.stringify(schedule);
 for(let i=0;i<count;i++){
  const part=await read(stage(i)),ids=groups[i].map(t=>t.competitionId);
  if(part?.run!==run||part.today!==today||JSON.stringify(part.ids)!==JSON.stringify(ids)){
   summary.missing.push(i);summary.deferred+=ids.length;continue;
  }
  for(const k of ['done','errors','deferred','retried','pdfRead','pdfSkipped','pdfReused','drawReused','pdfExcluded'])summary[k]=(summary[k]||0)+(part.stats[k]||0);
  if(part.stats.partial)summary.missing.push(i);
  summary.failed.push(...part.stats.failed);
  if(part.stats.blocked){summary.blocked=true;summary.stopReason=part.stats.stopReason;}
  for(const id of ids){
   if(part.state[id])state[id]=part.state[id];
   if(part.data[id])data[id]=part.data[id];
   if(mode==='oop'&&part.schedule[id])schedule[id]=part.schedule[id];
  }
 }
 summary.remaining=summary.targets-summary.done;
 summary.scheduled=all.reduce((n,t)=>n+(schedule[t.competitionId]?.length||0),0);
 summary.confirmedObserved=all.reduce((n,t)=>n+(data[t.competitionId]||[]).filter(m=>m.outcomeConfirmed).length,0);
 summary.initial=eligible.filter(t=>!state[t.competitionId]?.successAt).length;
 if(mode==='oop'){
  const active=new Set(all.map(t=>t.competitionId));
  for(const id of Object.keys(schedule))if(!active.has(id))delete schedule[id];
  if(JSON.stringify(schedule)!==oldSlots||!publishedSchedule)await archive.put(root+'/schedule.json',schedule);
 }
 if(JSON.stringify(data)!==oldData){
  const body=JSON.stringify(data);
  if(Buffer.byteLength(body)>16000000)throw Error('FITP snapshot capacity');
  await archive.put(root+'/matches.json',body);
  if(JSON.stringify(await read('matches'))!==body)throw Error('readback');
 }
 if(mode==='results'&&!summary.remaining&&!summary.missing.length){
  const values=new Map();
  for(const t of eligible)for(const [id,value] of Object.entries(state[t.competitionId]?.singlesCategories||{})){
   if(!values.has(id))values.set(id,new Set());
   values.get(id).add(value);
  }
  const categories=Object.fromEntries([...values].filter(([,v])=>v.size===1).map(([id,v])=>[id,[...v][0]]));
  if(JSON.stringify(await read('singles-categories'))!==JSON.stringify(categories))await archive.put(root+'/singles-categories.json',categories);
  console.log('FITP_SINGLES_CATEGORIES',Object.keys(categories).length);
 }
 await archive.put(root+'/'+mode+'-state.json',state);
 await archive.put(root+'/'+mode+'-coverage.json',summary);
 console.log('FITP_COVERAGE',JSON.stringify(summary));
 if(summary.remaining||summary.missing.length)process.exitCode=1;
}else{
const targets=groups[index],workers=1,metrics={pdfRead:0,pdfReused:0,pdfSkipped:0,drawReused:0,pdfExcluded:0};
const ids=targets.map(t=>t.competitionId);
const selectedPlayers=targets.length?await selectedFitpLinksPlayers(await openReadOnlyD1({archive,hydrateProfiles:false,hydrateMatches:false})):[];
const players=[...new Map(selectedPlayers.map(p=>[p.id,p])).values()];
console.log('FITP_SELECTION',{selected:selectedPlayers.length,unique:players.length});
const gate=fitpGate({halt:()=>Date.now()>=deadline});
const halt=()=>Boolean(gate.reason())||Date.now()>=deadline;
const lanes=Array.from({length:workers},()=>pacedFitpFetch(async(url,init)=>{
 await gate.before();
 init.signal=AbortSignal.timeout(12000);
 const r=await fetch(url,init);
 if([403,429].includes(r.status))gate.record(r.status,false);
 return r;
},{pauseMs:2000}));
const base='https://dp-myfit-test-function-v2.azurewebsites.net/api/';
async function load(request,path,body,pdf=false){
 if(halt())throw Error(gate.reason()?'FITP paused':'budget');

 const r=await request(base+path,()=>({method:body?'POST':'GET',headers:{Origin:'https://www.fitp.it',Referer:'https://www.fitp.it/Tornei/','Content-Type':'application/json'},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(12000)}));
 if(!r.ok){gate.record(r.status,false);throw Error('HTTP '+r.status);}
 const endpoint=path.split('?')[0].split('/').pop();
 function invalid(reason){
  gate.record(r.status,false);
  throw Error(endpoint+' HTTP '+r.status+' '+reason);
 }
 if(pdf){
 const bytes=Buffer.from(await r.arrayBuffer());
 if(bytes.length>15000000||bytes.subarray(0,5).toString()!=='%PDF-')invalid('formato documento');
 gate.record(r.status,true);
 return bytes;
 }
 const raw=await r.text();
 if(!raw.trim())invalid('empty');
 let value;
 try{value=JSON.parse(raw);if(typeof value==='string')value=JSON.parse(value);}
 catch{invalid('invalid JSON bytes='+Buffer.byteLength(raw));}
 if(endpoint==='tabellone'&&!Array.isArray(value?.results||value?.Results))invalid('missing results');
 if(endpoint==='dettaglio'&&!Array.isArray(value?.Tournaments))invalid('missing tournaments');
 if(endpoint==='list'&&!Array.isArray(value))invalid('missing list');
 gate.record(r.status,true);return value;
}
function decode(bytes){
 const xml=execFileSync('pdftotext',['-bbox','-','-'],{input:bytes,encoding:'utf8',timeout:8000,maxBuffer:15000000});
 return JSON.parse(execFileSync('python3',['src/v3/fitp-pdf.py'],{input:xml,timeout:8000,encoding:'utf8'}));
}

const hashOf=value=>createHash('sha256').update(value).digest('hex');
const queue=targets.sort((a,b)=>(state[a.competitionId]?.at||0)-(state[b.competitionId]?.at||0));
function fitpVenue(detail){
 const values=new Set((detail.Tournaments||[]).map(t=>String(t.TennisCourtType||'').trim().toLowerCase().replace(/’/g,"'")));
 const labels=new Set();
 for(const value of values)for(const v of value.split('/').map(x=>x.trim())){
  if(['al coperto','coperto','indoor'].includes(v))labels.add('INDOOR');
  else if(["all'aperto",'aperto','outdoor'].includes(v))labels.add('OUTDOOR');
  else return '';
 }
 return ['INDOOR','OUTDOOR'].filter(v=>labels.has(v)).join(' / ');
}
async function acquire(t,i,second){
 const loadPath=(...args)=>load(lanes[i],...args);
 if(second)console.log('FITP_RETRY',t.competitionId);
 const id=t.competitionId,owners=players;
 state[id]={...state[id],at:Date.now()};
 try{
 const prefix=root+'/catalog/'+id+'/',progress=state[id],published=schedule[id]||[];
 const detail=mode==='results'?await loadPath('v3/puc/competizione/dettaglio',{competitionUid:id}):{Tournaments:[]};
 if(mode==='results')progress.singlesCategories=singlesCategories(detail,owners);
 const sections=new Map(detail.Tournaments.flatMap(t=>(t.Sections||[]).map(x=>[x.SectionCode,x])));
 const closed=progress.closed||{},nextClosed={};
 let filesCache={};const nextFiles={};
 let savedDraws;
 const links=fitpDrawLinks(detail,id).filter(l=>published.some(s=>acceptsSlot(l.categoryCode,s))),games=[],slots=new Map(),conflicts=new Set();
 // One-time repair of the Giussano, Merate and Settimo schedules, only while live.
 const repairDay=['19022DB1-3EFF-416F-8939-695F3C1ED4E7','F0B63EEB-C4D3-4C42-BCE5-B4473E54BB40','D6413494-6DC1-421F-AB49-11694645D5EA'].includes(id)&&today>'2026-12-27'&&!progress.repairedDec27?'2026-12-27':'';
 let incomplete=false,stop=false,files=[],slotIssues=false;
 function failed(source,e){
  if(source.startsWith('OOP'))slotIssues=true;
  incomplete=true;console.warn(id,source,String(e.message).slice(0,90));
  if(halt()||/HTTP (403|429)|budget|FITP paused/.test(e.message))stop=true;
 }
 const checkpoint=progress.partial?await read('catalog/'+id+'/partial'):null;
 const phases={};
 if(mode==='results'&&!links.length)failed('DRAW',Error('no matching published phase'));
 for(const link of links){
  try{
   const section=sections.get(link.phaseId);
   const saved=checkpoint?.[link.phaseId];
   if(progress.drawLabelsV4&&saved&&Date.now()-saved.at<25*60000&&saved.tournamentId===link.tournamentId&&saved.winner===section?.HasWinner){
    phases[link.phaseId]=saved;games.push(...saved.rows);continue;
   }
   if(progress.drawLabelsV4&&reuseClosed(section,closed[link.phaseId],Date.now())){
    savedDraws??=await read('catalog/'+id+'/draws');
    const prior=Array.isArray(savedDraws)?savedDraws.filter(g=>g.phaseId===link.phaseId&&g.tournamentId===link.tournamentId):[];
    if(phaseComplete(prior)){games.push(...prior);nextClosed[link.phaseId]=closed[link.phaseId];metrics.drawReused++;continue;}
   }
   const body=await loadPath('v3/puc/competizione/tabellone?'+new URLSearchParams({tournamentId:link.tournamentId,phaseId:link.phaseId}));
   const phase=drawRows(link,body);games.push(...phase);
   if(phase.length)phases[link.phaseId]={at:Date.now(),tournamentId:link.tournamentId,winner:section?.HasWinner,rows:phase};
   if(section?.HasWinner===true&&phaseComplete(phase))nextClosed[link.phaseId]=Date.now();
  }catch(e){failed('DRAW',e);if(stop)break;}
 }
 const drawsComplete=!incomplete;
 if(mode==='results'){
  if(incomplete&&Object.keys(phases).length){await archive.put(prefix+'partial.json',phases);progress.partial=true;}
  else if(!incomplete)delete progress.partial;
  progress.cost=1+links.length;
 }
 if(mode==='oop'&&!stop)try{
  const list=await loadPath('v3/puc/competizione/ordine-di-gioco/list',{competitionId:id});
  if(!Array.isArray(list)||list.some(f=>typeof f!=='string'))throw Error('elenco orari');
  files=activeFiles(list,today);
  if(repairDay)files.push(...new Set(list.filter(file=>day(file)===repairDay)));
  metrics.pdfSkipped+=list.length-files.length;
 }catch(e){failed('OOP_LIST',e);}
 if(files.length&&progress.pdfV5)try{filesCache=await read('catalog/'+id+'/pdf-v5')||{};}catch{console.warn(id,'PDF cache unavailable');}
 for(const file of files){
 const d=day(file);
 const path='v2/puc/competizione/ordine-di-gioco/download?'+new URLSearchParams({competitionId:id,fileName:file});
 let parsed;
 try{
  const bytes=await loadPath(path,null,true),hash=hashOf(bytes);
  metrics.pdfRead++;
  const excluded=excludedOopPdf(id,file,hash);
  if(excluded){metrics.pdfExcluded++;console.log('FITP_OOP_EXCLUDED',JSON.stringify({id,file,hash,...excluded}));continue;}
  if(filesCache[path]?.layout===7&&filesCache[path]?.hash===hash&&Array.isArray(filesCache[path].parsed)&&(!d||filesCache[path].parsed.every(s=>s.date===d))){
   parsed=filesCache[path].parsed;metrics.pdfReused++;nextFiles[path]=filesCache[path];
  }else{
   const pages=decode(bytes);
   let invalid=false;
   for(const page of pages)if(page.noteRefs)console.log(id,'OOP_NOTE_REFERENCES',d,page.noteRefs);
   for(const page of pages)if(page.missed){invalid=true;console.warn(id,'PDF_COVERAGE',d,page.missed,page.total,page.issue||'cells');}
   parsed=parse(pages,file,(court,n)=>{invalid=true;console.warn(id,'OOP_CELL',d,court,n);});
   if(!parsed.length)throw Error('PDF senza incontri riconosciuti');
   if(invalid||parsed.some(m=>m.clockMissing))slotIssues=incomplete=true;
   else nextFiles[path]={hash,parsed,layout:7};
  }
 }catch(e){failed('OOP '+d,e);if(stop)break;continue;}
 for(const s of parsed){
  if(s.clockMissing)slotIssues=incomplete=true;
  if(!mergeSlot(slots,conflicts,{...s,orderOfPlayUrl:base+path}))slotIssues=incomplete=true;
 }
 }
 if(mode==='oop'&&slotIssues&&slots.size){
  const valid=[...slots.values()];
  schedule[id]=[...published.filter(s=>!valid.some(x=>x.date===s.date&&x.court===s.court&&x.courtMatchNumber===s.courtMatchNumber)),...valid];
 }
 if(mode==='oop'&&!slotIssues&&!stop){
  schedule[id]=updateSchedule(published,[...slots.values()],today);
  const repaired=[...slots.values()].filter(s=>repairDay&&s.date===repairDay);
  if(repaired.length){
   schedule[id]=[...schedule[id].filter(s=>s.date!==repairDay),...repaired];
   progress.repairedDec27=true;
   console.log('FITP_REPAIRED_DAY',id,repairDay,repaired.length);
  }
  progress.cost=1+files.length;
  const payload=JSON.stringify(nextFiles),digest=hashOf(payload);
  if(progress.pdfV5!==digest&&files.length)try{await archive.put(prefix+'pdf-v5.json',payload);progress.pdfV5=digest;}catch(e){failed('ARCHIVE',e);}
  if(!files.length)delete progress.pdfV5;
 }
 if(conflicts.size)console.warn(id,'OOP_CONFLICTS',conflicts.size);
 for(const [kind,items] of [['draws',games],['slots',[...slots.values()]]]){
  if(!items.length||(kind==='draws'&&!drawsComplete)||(kind==='slots'&&slotIssues&&state[id].slots))continue;
  const snapshot=JSON.stringify(items),hash=createHash('sha256').update(snapshot).digest('hex');
  if(state[id][kind]===hash)continue;
  try{await archive.put(root+'/catalog/'+id+'/'+kind+'.json',snapshot);state[id][kind]=hash;}
  catch(e){failed('ARCHIVE',e);}
 }
 if(drawsComplete&&games.length&&progress.draws===hashOf(JSON.stringify(games)))progress.closed=nextClosed;
 const program=schedule[id]||[];
 if(mode==='oop'&&program.length){
  const cached=await read('catalog/'+id+'/linked');
  if(Array.isArray(cached))games.push(...cached);
 }
 if(mode==='results'){
  bindProfiles(detail,games,owners);
  if(drawsComplete&&games.length){
   progress.drawLabelsV4=true;
   const fingerprint=hashOf(JSON.stringify(games));
   if(progress.linked!==fingerprint){await archive.put(prefix+'linked.json',games);progress.linked=fingerprint;}
  }
 }
 const rows=project({...t,name:detail.Description||t.name||t.tournamentName||'Torneo FITP'},owners,program,games,true);
 console.log('FITP_EVIDENCE',id,{missingDate:rows.filter(m=>!m.date).length,missingRound:rows.filter(m=>!m.round).length,confirmed:rows.filter(m=>m.outcomeConfirmed).length,unlinked:rows.filter(m=>m.opponentSourceIds?.includes('')).length});
 const old=data[id]||[],merged=new Map(old.map(x=>[x.playerId+'|'+x.id,x]));
 for(const row of rows){
 const k=row.playerId+'|'+row.id,prev=merged.get(k);
 if(prev?.score&&(!row.score||mode==='oop')){
  if(mode==='results'&&row.fitpDrawMatch&&prev.fitpDrawMatch===row.fitpDrawMatch){
   const updated={...prev};
   for(const f of ['playerSeed','playerEntryType','partnerSeeds','partnerEntryTypes','opponentSeeds','opponentEntryTypes'])
    if(row[f]&&(!Array.isArray(row[f])||row[f].some(Boolean)))updated[f]=row[f];
   merged.set(k,updated);
  }
  continue;
 }
 if(row.opponentPending&&old.some(m=>m.playerId===row.playerId&&m.date===row.date&&m.court===row.court&&m.courtMatchNumber===row.courtMatchNumber&&!m.opponentPending&&(m.score||incomplete)))continue;
 if(prev?.opponentPending&&row.opponentPending){
  merged.set(k,row);
  continue;
 }
 merged.set(k,{...prev,...row,date:row.date||prev?.date||''});
 }
 for(const [k,m] of merged)if(m.opponentPending&&rows.some(r=>!r.opponentPending&&r.date===m.date&&r.court===m.court&&r.courtMatchNumber===m.courtMatchNumber&&r.playerId===m.playerId))merged.delete(k);
 if(mode==='results'&&drawsComplete&&games.length){
  for(const [k,m] of merged)if(m.conditionalFitp&&!m.score&&m.date>=today&&!rows.some(r=>r.id===m.id&&r.playerId===m.playerId))merged.delete(k);
 }
 if(mode==='oop'&&!incomplete&&!slotIssues&&!stop&&drawsComplete&&slots.size){
  const fresh=new Set(rows.map(r=>r.playerId+'|'+r.id));
  for(const [k,m] of merged)if(!m.score&&m.date>=today&&[...slots.values()].some(slot=>slot.date===m.date)&&!fresh.has(k))merged.delete(k);
 }
 const venue=mode==='results'?fitpVenue(detail):old.find(m=>m.fitpEnvironment)?.fitpEnvironment;
 const next=cleanFitpRows([...merged.values()]).map(m=>{
  if(venue)return {...m,fitpEnvironment:venue};
  if(mode==='results'&&detail.Tournaments?.length&&m.fitpEnvironment){const copy={...m};delete copy.fitpEnvironment;return copy;}
  return m;
 });
 if(JSON.stringify(old)!==JSON.stringify(next)){data[id]=next;}
 const pending=rows.filter(m=>m.opponentPending).length;
 console.log(JSON.stringify({id,files:files.length,slots:slots.size,draws:links.length,games:games.length,observed:rows.length,pending,results:rows.filter(m=>m.score).length}));
 if(!incomplete)progress.successAt=Date.now();
 return !incomplete;
 }catch(e){console.error(id,String(e.message).slice(0,100));return false;}
}
const processed=new Set(),successful=new Set();
async function checked(t,i,second){
 const ok=await acquire(t,i,second);
 processed.add(t.competitionId);
 if(ok)successful.add(t.competitionId);
 if(!second&&processed.size%5===0&&processed.size<ids.length){
  const failed=[...processed].filter(id=>!successful.has(id));
  await save({done:successful.size,errors:failed.length,failed,deferred:ids.length-processed.size,retried:0,partial:true});
 }
 return ok;
}
async function save(stats){
const pick=obj=>Object.fromEntries(ids.filter(id=>obj[id]).map(id=>[id,obj[id]]));
const part={run,today,ids,state:pick(state),data:pick(data),schedule:mode==='oop'?pick(schedule):{},stats:{...stats,...metrics,blocked:Boolean(gate.reason()),stopReason:gate.reason()}};
await archive.put(root+'/'+stage(index)+'.json',part);
if(!stats.partial)console.log('FITP_SHARD',index,JSON.stringify(part.stats));
}
await save(await fullPass(queue,workers,checked,halt));
}
