import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

import {execFileSync} from 'node:child_process';
import {openReadOnlyD1} from '../lib/read-only-d1-client.mjs';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {selectedFitpLinksPlayers} from '../lib/fitp-draw-links-lite-producer.mjs';
import {fitpDrawLinks} from '../lib/fitp-draw-links.mjs';
import {pacedFitpFetch} from '../lib/fitp-paced-fetch.mjs';
import {activeFiles,reuseClosed,fullPass,liveCatalog,mergeSlot,day,parse,drawRows,project,bindProfiles} from '../../../src/v3/fitp-oop.mjs';
const mode='live',deadline=Date.now()+960000;
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
const archive=privateR2Client(),db=await openReadOnlyD1({archive,hydrateProfiles:false,hydrateMatches:false});
const players=await selectedFitpLinksPlayers(db);
const entries=JSON.parse(readFileSync('dist/v3/source_fitp_tournaments.json')).tournaments;
if(!Array.isArray(entries)||!entries.length)throw Error('catalogo CourtWatch vuoto');
const targets=liveCatalog(entries,today);
console.log('FITP_LIVE_TARGETS',targets.map(t=>t.competitionId).join(','));
const root='fitp/oop-v1/'+mode,read=async k=>await (await archive.get(k))?.json()||{};
const state=await read(root+'/progress.json'),data=await read(root+'/matches.json');
const workers=8,metrics={pdfRead:0,pdfReused:0,pdfSkipped:0,drawReused:0};
let blocked=false,cooldown=0;
const halt=()=>blocked||Date.now()>deadline;
const starts=Date.now();
const lanes=Array.from({length:workers},(_,i)=>pacedFitpFetch(async(url,init)=>{
 const delay=Math.max(starts+i*250,cooldown)-Date.now();
 if(delay>0)await new Promise(r=>setTimeout(r,delay));
 if(halt())throw Error(blocked?'FITP paused':'budget');
 init.signal=AbortSignal.timeout(12000);
 const r=await fetch(url,init);
 if([403,429].includes(r.status))blocked=true;
 return r;
},{pauseMs:2000,onResponse:({bytes})=>{if(!bytes)cooldown=Date.now()+60000;}}));
const base='https://dp-myfit-test-function-v2.azurewebsites.net/api/';
async function load(request,path,body,pdf=false){
 if(halt())throw Error(blocked?'FITP paused':'budget');

 const r=await request(base+path,()=>({method:body?'POST':'GET',headers:{Origin:'https://www.fitp.it',Referer:'https://www.fitp.it/Tornei/','Content-Type':'application/json'},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(12000)}));
 if(!r.ok)throw Error('HTTP '+r.status);
 if(pdf){
 const bytes=Buffer.from(await r.arrayBuffer());
 if(bytes.length>15000000||bytes.subarray(0,5).toString()!=='%PDF-')throw Error('formato documento');
 return bytes;
 }
 let v=await r.json();return typeof v==='string'?JSON.parse(v):v;
}
function decode(bytes){
 const xml=execFileSync('pdftotext',['-bbox','-','-'],{input:bytes,encoding:'utf8',timeout:8000,maxBuffer:15000000});
 return JSON.parse(execFileSync('python3',['src/v3/fitp-pdf.py'],{input:xml,timeout:8000,encoding:'utf8'}));
}
let dirty=false;
const hashOf=value=>createHash('sha256').update(value).digest('hex');
const queue=targets.sort((a,b)=>(state[a.competitionId]?.at||0)-(state[b.competitionId]?.at||0));
async function acquire(t,i,second){
 const loadPath=(...args)=>load(lanes[i],...args);
 if(second)console.log('FITP_RETRY',t.competitionId);
 const id=t.competitionId,owners=players;
 state[id]={...state[id],at:Date.now()};
 try{
 const detail=await loadPath('v3/puc/competizione/dettaglio',{competitionUid:id});
 if(!Array.isArray(detail?.Tournaments))throw Error('dettaglio');
 const prefix=root+'/catalog/'+id+'/',progress=state[id];
 const sections=new Map(detail.Tournaments.flatMap(t=>(t.Sections||[]).map(x=>[x.SectionCode,x])));
 const closed=progress.closed||{},nextClosed={};
 let filesCache={};const nextFiles={};
 let savedDraws;
 const links=fitpDrawLinks(detail,id),games=[],slots=new Map(),conflicts=new Set();
 let incomplete=false,stop=false,files=[],slotIssues=false;
 function failed(source,e){
  if(source.startsWith('OOP'))slotIssues=true;
  incomplete=true;console.warn(id,source,String(e.message).slice(0,90));
  if(/HTTP (403|429)|budget|FITP paused/.test(e.message))stop=true;
 }
 for(const link of links){
  try{
   const section=sections.get(link.phaseId);
   if(reuseClosed(section,closed[link.phaseId],Date.now())){
    savedDraws??=await read(prefix+'draws.json');
    const prior=Array.isArray(savedDraws)?savedDraws.filter(g=>g.phaseId===link.phaseId&&g.tournamentId===link.tournamentId):[];
    if(prior.length){games.push(...prior);nextClosed[link.phaseId]=closed[link.phaseId];metrics.drawReused++;continue;}
   }
   const body=await loadPath('v3/puc/competizione/tabellone?'+new URLSearchParams({tournamentId:link.tournamentId,phaseId:link.phaseId}));
   const phase=drawRows(link,body);games.push(...phase);
   if(section?.HasWinner===true&&phase.some(g=>g.score&&g.win>=0))nextClosed[link.phaseId]=Date.now();
  }catch(e){failed('DRAW',e);if(stop)break;}
 }
 const drawsComplete=!incomplete;
 if(!stop)try{
  const list=await loadPath('v3/puc/competizione/ordine-di-gioco/list',{competitionId:id});
  if(!Array.isArray(list)||list.some(f=>typeof f!=='string'))throw Error('elenco orari');
  files=activeFiles(list,today);metrics.pdfSkipped+=list.length-files.length;
 }catch(e){failed('OOP_LIST',e);}
 if(files.length&&progress.pdfV2)try{filesCache=await read(prefix+'pdf-v2.json');}catch{console.warn(id,'PDF cache unavailable');}
 for(const file of files){
 const d=day(file);
 const path='v2/puc/competizione/ordine-di-gioco/download?'+new URLSearchParams({competitionId:id,fileName:file});
 let parsed;
 try{
  const bytes=await loadPath(path,null,true),hash=hashOf(bytes);
  metrics.pdfRead++;
  if(filesCache[path]?.hash===hash&&Array.isArray(filesCache[path].parsed)){
   parsed=filesCache[path].parsed;metrics.pdfReused++;nextFiles[path]=filesCache[path];
  }else{
   const pages=decode(bytes);
   let invalid=false;
   for(const page of pages)if(page.missed){invalid=true;console.warn(id,'PDF_COVERAGE',d,page.missed,page.total,page.issue||'cells');}
   parsed=parse(pages,file,(court,n)=>{invalid=true;console.warn(id,'OOP_CELL',d,court,n);});
   if(!parsed.length)throw Error('PDF senza incontri riconosciuti');
   if(invalid||parsed.some(m=>m.clockMissing))slotIssues=incomplete=true;
   else nextFiles[path]={hash,parsed};
  }
 }catch(e){failed('OOP '+d,e);if(stop)break;continue;}
 for(const s of parsed){
  if(s.clockMissing)slotIssues=incomplete=true;
  if(!mergeSlot(slots,conflicts,{...s,orderOfPlayUrl:base+path}))slotIssues=incomplete=true;
 }
 }
 if(!slotIssues&&!stop){
  const payload=JSON.stringify(nextFiles),digest=hashOf(payload);
  if(progress.pdfV2!==digest&&files.length)try{await archive.put(prefix+'pdf-v2.json',payload);progress.pdfV2=digest;}catch(e){failed('ARCHIVE',e);}
  if(!files.length)delete progress.pdfV2;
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
 bindProfiles(detail,games,owners);
 const rows=project({...t,name:detail.CompetitionDescription||detail.Name||''},owners,[...slots.values()],games);
 console.log('FITP_EVIDENCE',id,{missingDate:rows.filter(m=>!m.date).length,missingRound:rows.filter(m=>!m.round).length,confirmed:rows.filter(m=>m.outcomeConfirmed).length,unlinked:rows.filter(m=>m.opponentSourceIds?.includes('')).length});
 const old=data[id]||[],merged=new Map(old.map(x=>[x.playerId+'|'+x.id,x]));
 for(const row of rows){
 const k=row.playerId+'|'+row.id,prev=merged.get(k);
 if(prev?.score&&!row.score)continue;
 merged.set(k,{...prev,...row,date:row.date||prev?.date||''});
 }
 for(const [k,m] of merged)if(m.opponentPending&&rows.some(r=>!r.opponentPending&&r.date===m.date&&r.court===m.court&&r.courtMatchNumber===m.courtMatchNumber&&r.playerId===m.playerId))merged.delete(k);
 if(!slotIssues&&!stop&&drawsComplete&&slots.size){
  const fresh=new Set(rows.map(r=>r.playerId+'|'+r.id));
  for(const [k,m] of merged)if(!m.score&&m.date>=today&&[...slots.values()].some(slot=>slot.date===m.date)&&!fresh.has(k))merged.delete(k);
 }
 const next=[...merged.values()];
 if(JSON.stringify(old)!==JSON.stringify(next)){data[id]=next;dirty=true;}
 const pending=rows.filter(m=>m.opponentPending).length;
 console.log(JSON.stringify({id,files:files.length,slots:slots.size,draws:links.length,games:games.length,observed:rows.length,pending,results:rows.filter(m=>m.score).length}));
 if(!incomplete)progress.successAt=Date.now();
 return !incomplete;
 }catch(e){console.error(id,String(e.message).slice(0,100));return false;}
}
const stats=await fullPass(queue,workers,acquire,halt);
if(dirty){
 const key=root+'/matches.json',body=JSON.stringify(data);
 if(Buffer.byteLength(body)>16000000)throw Error('FITP snapshot capacity');
 await archive.put(key,body);if(JSON.stringify(await read(key))!==body)throw Error('readback');
}
if(stats.attempted)await archive.put(root+'/progress.json',state);
const summary={...stats,workers,initial:targets.filter(t=>!state[t.competitionId]?.successAt).length,...metrics,blocked,at:new Date().toISOString()};
await archive.put(root+'/coverage.json',summary);
console.log('FITP_COVERAGE',JSON.stringify({...summary,r2:archive.metrics()}));
if(stats.remaining)process.exitCode=1;
