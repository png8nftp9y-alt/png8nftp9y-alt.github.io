import {readFileSync,appendFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {parseRules,conditionsKey} from '../lib/fitp-conditions.mjs';
import {pacedFitpFetch} from '../lib/fitp-paced-fetch.mjs';
const store=privateR2Client(),now=Date.now(),day=86400000;
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
const index=await (await store.get(conditionsKey))?.json()||{};
const rows=JSON.parse(readFileSync('dist/v3/source_fitp_tournaments.json')).tournaments;
const ids=new Map();
for(const t of rows){
 const id=String(t.sourceCompetitionId||t.competitionId||t.guid||'').toUpperCase();
 if(/^[0-9A-F]{8}-(?:[0-9A-F]{4}-){3}[0-9A-F]{12}$/.test(id))ids.set(id,t);
}
if(!ids.size)throw Error('Catalogo FITP vuoto');
const rank=t=>t.endDate<today?2:t.startDate>today?1:0;
const due=[...ids].filter(([id,t])=>{
 const old=index[id];
 if(!old)return true;
 if(old.retry&&old.unread&&!old.rulesRevision)return true;
 if(old.retry)return now>=old.retry;
 if(t.endDate<today)return false;
 return now-old.at>day*(rank(t)===0?2:7);
}).sort(([a,x],[b,y])=>rank(x)-rank(y)||(index[a]?.at||0)-(index[b]?.at||0)||(rank(x)===2?y.endDate.localeCompare(x.endDate):String(x.startDate).localeCompare(String(y.startDate))));
const request=pacedFitpFetch(fetch,{pauseMs:2000});
let done=0,partial=0,failed=0,blocked=false;
for(const [id,t] of due){
 if(Date.now()-now>195000)break;
 const url='https://dp-myfit-test-function-v2.azurewebsites.net/api/v2/puc/competizione/regole/download?competitionId='+id;
 const previous=index[id]||{};
 try{
  const r=await request(url,()=>({headers:{Origin:'https://www.fitp.it',Referer:'https://www.fitp.it/Tornei/'},signal:AbortSignal.timeout(12000)}));
  if([403,429].includes(r.status))blocked=true;
  if(!r.ok)throw Error('HTTP '+r.status);
  const bytes=Buffer.from(await r.arrayBuffer());
  if(bytes.length>15000000||bytes.subarray(0,5).toString()!=='%PDF-')throw Error('PDF assente');
  const text=execFileSync('pdftotext',['-layout','-','-'],{input:bytes,encoding:'utf8',timeout:7000,maxBuffer:3000000});
  const data=parseRules(text);data.rulesRevision=2;
  if(!data.surface||data.unread){
   partial++;
   console.warn('FITP regolamento incompleto',id,data.seen,data.unread);
   index[id]={...(previous.surface&&!previous.unread?previous:data),environment:data.environment||previous.environment||'',rulesRevision:2,at:now,retry:now+day*(rank(t)===2?30:1)};
  }else{index[id]={...data,at:now};done++;}
 }catch(e){
  failed++;index[id]={...previous,rulesRevision:2,at:now,retry:now+(rank(t)===2?7*day:6*3600000)};
  console.warn('FITP regolamento',id,e.message.slice(0,95));
  if(blocked||failed>=5)break;
 }
}
if(done+failed+partial)await store.put(conditionsKey,index);
const covered=[...ids.keys()].filter(k=>index[k]?.surface&&!index[k].unread).length;
const note='FITP superfici '+covered+'/'+ids.size+' | aggiornati '+done+' | parziali '+partial+' | errori '+failed+' | in coda '+(due.length-done-failed-partial);
console.log(note);
if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,note+'\n');
if(partial||failed)console.log('::warning::'+note);
if(blocked||failed>=5)process.exitCode=1;
