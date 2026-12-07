import {loadFitpDrawLinks} from './fitp-draw-links.mjs';
import {fitpDrawArchiveKey,validateFitpDrawArchive,mergeFitpDrawArchive} from './fitp-draw-archive.mjs';
export const FITP_DRAW_ARCHIVE_INDEX='fitp/draw-links/v1/index.json';
export function planFitpDrawArchive(tournaments,state={},now=new Date(),limit=120){
 const today=now.toISOString().slice(0,10),near=new Date(+now+45*864e5).toISOString().slice(0,10),recent=new Date(+now-7*864e5).toISOString().slice(0,10),byId=new Map();
 for(const t of tournaments){
  if(t.circuit!=='fitp'||t.sourceCode!=null&&String(t.sourceCode)!=='1')continue;
  const id=String(t.sourceCompetitionId||t.competitionId||'').toUpperCase();try{fitpDrawArchiveKey(id);}catch{continue;}
  byId.set(id,{...t,competitionId:id});
 }
 const replacements=new Map();
 for(const t of tournaments){const old=String(t.competitionId||'').toUpperCase(),native=String(t.sourceCompetitionId||'').toUpperCase();if(old&&native&&old!==native){fitpDrawArchiveKey(old);fitpDrawArchiveKey(native);replacements.set(old,native);}}
 for(const [old,native] of replacements){
  if(replacements.has(native))throw Error('fitp_draw_archive_alias_chain');
  byId.delete(old);const target=byId.get(native);if(target)target.archiveAliases=[...(target.archiveAliases||[]),old];
 }
 const candidates=[...byId.values()].filter(t=>{
  const s=state[t.competitionId];if(!s?.checkedAt||s.complete!==true||(t.archiveAliases||[]).some(alias=>!s.aliases?.includes(alias)))return true;
  const active=!t.endDate||t.endDate>=recent,delay=active?30*60000:Infinity;
  return +now-Date.parse(s.checkedAt)>=delay;
 });
 const active=t=>(!t.endDate||t.endDate>=recent)&&(!t.startDate||t.startDate<=near);
 const age=t=>Date.parse(state[t.competitionId]?.attemptedAt||'')||0;
 const distance=t=>t.startDate>today?Date.parse(t.startDate)-+now:t.endDate<today?+now-Date.parse(t.endDate):0;
 const order=(a,b)=>age(a)-age(b)||distance(a)-distance(b)||a.competitionId.localeCompare(b.competitionId);
 const live=candidates.filter(active).sort(order),other=candidates.filter(t=>!active(t)).sort(order),liveQuota=Math.ceil(limit*2/3);
 const selected=live.slice(0,liveQuota).concat(other.slice(0,limit-Math.min(live.length,liveQuota)));
 if(selected.length<limit)selected.push(...live.slice(liveQuota,liveQuota+limit-selected.length));
 return{selected,pending:Math.max(0,candidates.length-selected.length),known:byId.size};
}
export async function publishFitpDrawArchive(id,archive,{load=loadFitpDrawLinks,fetcher=fetch,aliases=[]}={}){
 const key=fitpDrawArchiveKey(id);id=id.toUpperCase();
 const aliasIds=[...new Set(aliases.map(value=>String(value).toUpperCase()))].filter(value=>value!==id);for(const alias of aliasIds)fitpDrawArchiveKey(alias);
 const object=await archive.get(key);
 const previous=object?validateFitpDrawArchive(await object.json(),id):null;
 const current=await load(id,fetcher,{withParticipants:true,reuseParticipants:previous?.participantsComplete===false?previous.draws:[]});
 const doc=validateFitpDrawArchive(mergeFitpDrawArchive(current,previous),id);
 if(Buffer.byteLength(JSON.stringify(doc))>4*1024*1024)throw Error('fitp_draw_archive_too_large');
 await archive.put(key,doc);
 const saved=await archive.get(key);
 if(!saved||JSON.stringify(validateFitpDrawArchive(await saved.json(),id))!==JSON.stringify(doc))throw Error('fitp_draw_archive_readback_failed');
 for(const alias of aliasIds){const aliasDoc={...doc,competitionId:alias},aliasKey=fitpDrawArchiveKey(alias);validateFitpDrawArchive(aliasDoc,alias);await archive.put(aliasKey,aliasDoc);const copy=await archive.get(aliasKey);if(!copy||JSON.stringify(validateFitpDrawArchive(await copy.json(),alias))!==JSON.stringify(aliasDoc))throw Error('fitp_draw_archive_alias_readback_failed');}
 return{complete:current.participantsComplete,draws:doc.draws.length,checkedAt:doc.checkedAt};
}
export async function runFitpDrawArchive({tournaments,archive,now=new Date(),limit=120,concurrency=4,deadlineMs=240000,publish=publishFitpDrawArchive}){
 const started=Date.now(),object=await archive.get(FITP_DRAW_ARCHIVE_INDEX),index=object?await object.json():{version:1,tournaments:{}};
 if(index?.version!==1||!index.tournaments||typeof index.tournaments!=='object'||Array.isArray(index.tournaments))throw Error('fitp_draw_archive_index_invalid');
 const plan=planFitpDrawArchive(tournaments,index.tournaments,now,limit),report={known:plan.known,selected:plan.selected.length,pending:plan.pending,processed:0,complete:0,failed:0,incomplete:0,errors:[]};let cursor=0;
 async function worker(){while(cursor<plan.selected.length&&Date.now()-started<deadlineMs){const t=plan.selected[cursor++],id=t.competitionId,previous=index.tournaments[id]||{};
  try{const result=await publish(id,archive,{aliases:t.archiveAliases||[]});index.tournaments[id]={attemptedAt:now.toISOString(),checkedAt:result.checkedAt,complete:result.complete,aliases:t.archiveAliases||[]};if(result.complete)report.complete++;else report.incomplete++;}
  catch(error){report.errors.push({competitionId:id,reason:/^(fitp_[a-z_]+(?:http_\d{3})?|runtime_private_r2_[a-z_:]+(?:http_\d{3})?)$/.test(error.message||'')?error.message:'fitp_archive_acquisition_failed'});index.tournaments[id]={...previous,attemptedAt:now.toISOString(),complete:false};report.failed++;}
  report.processed++;
 }}
 await Promise.all(Array.from({length:Math.max(1,Math.min(4,concurrency))},worker));
 report.deferred=plan.selected.length-report.processed;
 await archive.put(FITP_DRAW_ARCHIVE_INDEX,index);
 const saved=await archive.get(FITP_DRAW_ARCHIVE_INDEX);
 if(!saved||JSON.stringify(await saved.json())!==JSON.stringify(index))throw Error('fitp_draw_archive_index_readback_failed');
 return report;
}
