// A single calendar source; consume successful pages once and retry failed pages at the tail.
export async function collectCalendarAtTail({requestPage,take=100,deadline=Infinity,retryDelays=Array(18).fill(60000),sleep=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now,onProgress=()=>{}}){
 const pages=new Map(),pending=new Map(),tasks=[0],attempts=new Map(),ids=new Set();let totalItems=null;
 const fail=(skip,reason,diagnostic={},retryable=true)=>{pending.set(skip,{skip,reason,diagnostic,attempts:attempts.get(skip),retryable});onProgress({event:'pending',skip,reason,attempts:attempts.get(skip)});};
 async function attempt(skip){
  if(pages.has(skip))return;
  if(now()>=deadline){fail(skip,'calendar_time_budget_exceeded',{},true);return;}
  attempts.set(skip,(attempts.get(skip)||0)+1);
  let response;
  try{response=await requestPage(skip);}catch(error){fail(skip,error.message,error.calendarDiagnostic||{},true);return;}
  const data=response?.json;
  if(!response?.ok||!Array.isArray(data?.items)){fail(skip,'invalid_calendar_api_response',{},true);return;}
  const n=Number(data.totalItems);
  if(data.totalItems==null||!Number.isSafeInteger(n)||n<0||n>10000||totalItems!==null&&n!==totalItems){fail(skip,'global_calendar_total_missing_or_changed',{},false);return;}
  if(data.items.length!==Math.min(take,Math.max(0,n-skip))){fail(skip,'global_calendar_pagination_incomplete',{},false);return;}
  const local=new Set();for(const row of data.items){const id=String(row?.tournamentKey||'').toUpperCase();if(!id||ids.has(id)||local.has(id)){fail(skip,'global_calendar_invalid_or_duplicate_record',{},false);return;}local.add(id);}
  if(totalItems===null){totalItems=n;for(let offset=take;offset<n;offset+=take)tasks.push(offset);}
  for(const id of local)ids.add(id);pages.set(skip,data.items);pending.delete(skip);onProgress({event:'acquired',skip,items:data.items.length,attempts:attempts.get(skip)});
 }
 async function drain(){while(tasks.length&&now()<deadline)await attempt(tasks.shift());}
 await drain();
 for(const delay of retryDelays){
  const retry=[...pending.values()].filter(p=>p.retryable);if(!retry.length||now()+delay>=deadline)break;
  await sleep(delay);
  for(const p of retry){if(now()>=deadline)break;await attempt(p.skip);await drain();}
 }
 for(const skip of tasks)if(!pages.has(skip)&&!pending.has(skip))fail(skip,'calendar_time_budget_exceeded');
 const ordered=[...pages].sort((a,b)=>a[0]-b[0]),receivedItems=ordered.reduce((n,[,rows])=>n+rows.length,0);
 const complete=totalItems!==null&&receivedItems===totalItems&&ids.size===totalItems&&!pending.size&&!tasks.length;
 return {complete,totalItems,receivedItems,pages:ordered.map(([skip,items])=>({skip,items})),pending:[...pending.values()].sort((a,b)=>a.skip-b.skip),attempts:Object.fromEntries(attempts),queries:ordered.map(([skip,items])=>({nationCodes:'GLOBAL',skip,take,items:items.length,totalItems})),retryRounds:Math.max(0,Math.max(0,...attempts.values())-1)};
}
