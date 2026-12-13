// CLI-only pacing. Request factories create deadlines after queue/cooldown waits.
export function pacedFitpFetch(fetcher,{pauseMs=2000,cooldownMs=0,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),onResponse=()=>{},metrics={}}={}){
 let queue=Promise.resolve(),first=true,nextPause=0;
 return (url,init={})=>{
  const task=queue.then(async()=>{
   if(!first){const delay=Math.max(pauseMs,nextPause);if(nextPause>pauseMs)metrics.cooldowns=(metrics.cooldowns||0)+1;await wait(delay);}
   first=false;nextPause=0;
   const options=typeof init==='function'?init():init;
   if(options.signal?.aborted)throw options.signal.reason;
   const response=await fetcher(url,options),body=await response.arrayBuffer();
   metrics.responses=(metrics.responses||0)+1;
   if(response.ok&&body.byteLength===0){metrics.emptyResponses=(metrics.emptyResponses||0)+1;nextPause=cooldownMs;}
   onResponse({kind:String(url).includes('/dettaglio')?'detail':'phase',status:response.status,bytes:body.byteLength,nextPauseMs:nextPause});
   return new Response([204,205,304].includes(response.status)?null:body,{status:response.status,statusText:response.statusText,headers:response.headers});
  });
  queue=task.catch(()=>{});
  return task;
 };
}
