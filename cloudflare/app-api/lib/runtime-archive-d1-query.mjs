import {assertReadOnlyQuery} from './read-only-d1-query.mjs';
const temporaryHttp=new Set([408,429,500,502,503,504]);
// Only SQL accepted by the existing read-only guard may be repeated.
// Activation and pruning mutations still execute at most once.
export function runtimeArchiveD1Query({account,token,id,metrics,fetcher=globalThis.fetch,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),log=message=>console.warn(message)}){
 return async(sql,params=[])=>{
  let readOnly=false;try{assertReadOnlyQuery(sql);readOnly=true;}catch{}
  const body=JSON.stringify({sql,params});
  for(let retry=0;;retry++){
   try{
    const response=await fetcher(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${id}/query`,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body,signal:AbortSignal.timeout(60000)});
    let value;try{value=await response.json();}catch(error){if(response.ok||!temporaryHttp.has(response.status))throw error;}
    const errors=[...(Array.isArray(value?.errors)?value.errors:[]),...(Array.isArray(value?.result)?value.result.flatMap(r=>Array.isArray(r.errors)?r.errors:[]):[])];
    if(!response.ok||value?.success!==true||!Array.isArray(value.result)||!value.result.every(r=>r.success===true)){
     const codes=errors.map(e=>Number(e.code)).filter(Number.isFinite);
     const error=Error('runtime_archive_d1_failed:http_'+response.status+':codes_'+(codes.join(',')||'none'));
     error.retryable=temporaryHttp.has(response.status)||errors.some(e=>Number(e.code)===7429||(Number(e.code)===7500&&/internal error|upstream service unavailable/i.test(String(e.message||''))));
     // Authentication and authorization failures always stop immediately.
     if([400,401,403,404].includes(response.status))error.retryable=false;
     throw error;
    }
    for(const x of value.result){metrics.rowsRead+=Number(x.meta?.rows_read||0);metrics.rowsWritten+=Number(x.meta?.rows_written||0);}
    return value.result.flatMap(x=>x.results||[]);
   }catch(error){
    const transient=error.retryable===true||['TimeoutError','AbortError'].includes(error.name)||(error instanceof TypeError&&error.message==='fetch failed');
    if(!readOnly||!transient||retry>=6)throw error;
    const delay=Math.min(30000,1000*2**retry);
    log('RUNTIME_D1_READ_RETRY attempt='+(retry+2)+'/7 delayMs='+delay);
    await sleep(delay);
   }
  }
 };
}
