// CLI-only pacing; serialize requests including transport fallback and participant reads.
export function pacedFitpFetch(fetcher,{pauseMs=2000,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 let queue=Promise.resolve(),first=true;
 return (url,init={})=>{
  const task=queue.then(async()=>{
   if(!first)await wait(pauseMs);
   first=false;
   if(init.signal?.aborted)throw init.signal.reason;
   const response=await fetcher(url,init);
   // Consume the body before releasing the queue so transfers cannot overlap.
   const body=await response.arrayBuffer();
   return new Response([204,205,304].includes(response.status)?null:body,{status:response.status,statusText:response.statusText,headers:response.headers});
  });
  queue=task.catch(()=>{});
  return task;
 };
}
