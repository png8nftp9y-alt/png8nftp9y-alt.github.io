import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

import {execFileSync} from 'node:child_process';
import {openReadOnlyD1} from '../lib/read-only-d1-client.mjs';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {selectedFitpLinksPlayers} from '../lib/fitp-draw-links-lite-producer.mjs';
import {fitpDrawLinks} from '../lib/fitp-draw-links.mjs';
import {pacedFitpFetch} from '../lib/fitp-paced-fetch.mjs';
import {liveCatalog,mergeSlot,day,parse,drawRows,project,bindProfiles} from '../../../src/v3/fitp-oop.mjs';
const mode='live',deadline=Date.now()+215000;
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
const archive=privateR2Client(),db=await openReadOnlyD1({archive,hydrateProfiles:false,hydrateMatches:false});
const players=await selectedFitpLinksPlayers(db);
const entries=JSON.parse(readFileSync('dist/v3/source_fitp_tournaments.json')).tournaments;
if(!Array.isArray(entries)||!entries.length)throw Error('catalogo CourtWatch vuoto');
const targets=liveCatalog(entries,today);
console.log('FITP_LIVE_TARGETS',targets.map(t=>t.competitionId).join(','));
const root='fitp/oop-v1/'+mode,read=async k=>await (await archive.get(k))?.json()||{};
const state=await read(root+'/progress.json'),data=await read(root+'/matches.json');
const request=pacedFitpFetch(fetch,{pauseMs:2000,cooldownMs:60000});
const base='https://dp-myfit-test-function-v2.azurewebsites.net/api/';
async function load(path,body,pdf=false){
 if(Date.now()>deadline)throw Error('budget');
 const r=await request(base+path,()=>({method:body?'POST':'GET',headers:{Origin:'https://www.fitp.it',Referer:'https://www.fitp.it/Tornei/','Content-Type':'application/json'},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(12000)}));
 if(!r.ok)throw Error('HTTP '+r.status);
 if(pdf){
 const bytes=Buffer.from(await r.arrayBuffer());
 if(bytes.length>15000000||bytes.subarray(0,5).toString()!=='%PDF-')throw Error('formato documento');
 const xml=execFileSync('pdftotext',['-bbox','-','-'],{input:bytes,encoding:'utf8',timeout:8000,maxBuffer:15000000});
 return JSON.parse(execFileSync('python3',['src/v3/fitp-pdf.py'],{input:xml,timeout:8000,encoding:'utf8'}));
 }
 let v=await r.json();return typeof v==='string'?JSON.parse(v):v;
}
let errors=0,done=0,dirty=false;
const queue=targets.sort((a,b)=>(state[a.competitionId]?.at||0)-(state[b.competitionId]?.at||0));
for(const t of queue){
 if(Date.now()>deadline)break;
 const id=t.competitionId,owners=players;
 state[id]={...state[id],at:Date.now()};
 try{
 const detail=await load('v3/puc/competizione/dettaglio',{competitionUid:id});
 if(!Array.isArray(detail?.Tournaments))throw Error('dettaglio');
 const links=fitpDrawLinks(detail,id),games=[],slots=new Map(),conflicts=new Set();
 let incomplete=false,stop=false,files=[],slotIssues=false;
 function failed(source,e){
  if(source.startsWith('OOP'))slotIssues=true;
  incomplete=true;console.warn(id,source,String(e.message).slice(0,90));
  if(/HTTP (403|429)|budget/.test(e.message))stop=true;
 }
 for(const link of links){
  try{
   const body=await load('v3/puc/competizione/tabellone?'+new URLSearchParams({tournamentId:link.tournamentId,phaseId:link.phaseId}));
   games.push(...drawRows(link,body));
  }catch(e){failed('DRAW',e);if(stop)break;}
 }
 const drawsComplete=!incomplete;
 if(!stop)try{
  const list=await load('v3/puc/competizione/ordine-di-gioco/list',{competitionId:id});
  if(!Array.isArray(list)||list.some(f=>typeof f!=='string'))throw Error('elenco orari');
  files=list;
 }catch(e){failed('OOP_LIST',e);}
 for(const file of new Set(files)){
 const d=day(file);
 const path='v2/puc/competizione/ordine-di-gioco/download?'+new URLSearchParams({competitionId:id,fileName:file});
 let parsed;
 try{
  const pages=await load(path,null,true);
  for(const page of pages)if(page.missed){slotIssues=incomplete=true;console.warn(id,'PDF_COVERAGE',d,page.missed,page.total,page.issue||'cells');}
  parsed=parse(pages,file,(court,n)=>{slotIssues=incomplete=true;console.warn(id,'OOP_CELL',d,court,n);});
  if(!parsed.length)throw Error('PDF senza incontri riconosciuti');
 }catch(e){failed('OOP '+d,e);if(stop)break;continue;}
 for(const s of parsed){
  if(s.clockMissing)slotIssues=incomplete=true;
  if(!mergeSlot(slots,conflicts,{...s,orderOfPlayUrl:base+path}))slotIssues=incomplete=true;
 }
 }
 if(conflicts.size)console.warn(id,'OOP_CONFLICTS',conflicts.size);
 for(const [kind,items] of [['draws',games],['slots',[...slots.values()]]]){
  if(!items.length||(kind==='draws'&&!drawsComplete)||(kind==='slots'&&slotIssues&&state[id].slots))continue;
  const snapshot=JSON.stringify(items),hash=createHash('sha256').update(snapshot).digest('hex');
  if(state[id][kind]===hash)continue;
  try{await archive.put(root+'/catalog/'+id+'/'+kind+'.json',snapshot);state[id][kind]=hash;}
  catch(e){failed('ARCHIVE',e);}
 }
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
 const next=[...merged.values()];
 if(JSON.stringify(old)!==JSON.stringify(next)){data[id]=next;dirty=true;}
 const pending=rows.filter(m=>m.opponentPending).length;
 console.log(JSON.stringify({id,files:files.length,slots:slots.size,draws:links.length,games:games.length,observed:rows.length,pending,results:rows.filter(m=>m.score).length}));
 if(incomplete){errors++;if(stop)break;continue;}
 done++;
 }catch(e){errors++;console.error(id,String(e.message).slice(0,100));if(/HTTP (403|429)|budget/.test(e.message))break;}
}
if(dirty){
 const key=root+'/matches.json',body=JSON.stringify(data);
 if(Buffer.byteLength(body)>16000000)throw Error('FITP snapshot capacity');
 await archive.put(key,body);if(JSON.stringify(await read(key))!==body)throw Error('readback');
}
if(done||errors)await archive.put(root+'/progress.json',state);
console.log({mode,today,targets:targets.length,queued:queue.length,done,errors,remaining:queue.length-done,r2:archive.metrics()});
if(queue.length>done+errors)console.warn('FITP_DEFERRED',queue.length-done-errors);
if(errors||queue.length!==done)process.exitCode=1;
