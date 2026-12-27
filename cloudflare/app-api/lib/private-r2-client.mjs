// S3 SigV4 with existing private bucket credentials and bounded transient retries.
import {createHash,createHmac} from 'node:crypto';
const sha=x=>createHash('sha256').update(x).digest('hex');
const hmac=(key,x)=>createHmac('sha256',key).update(x).digest();
const escape=x=>encodeURIComponent(x).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
const totals={classA:0,classB:0,total:0,retries:0};
export const privateR2OperationTotals=()=>({...totals});
export function privateR2Client({env=process.env,fetcher=globalThis.fetch,now=()=>new Date(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const counts={classA:0,classB:0,total:0,retries:0};
 const account=env.R2_ACCOUNT_ID||env.CLOUDFLARE_ACCOUNT_ID,bucket=env.R2_BUCKET,access=env.R2_ACCESS_KEY_ID||env.AWS_ACCESS_KEY_ID,secret=env.R2_SECRET_ACCESS_KEY||env.AWS_SECRET_ACCESS_KEY;
 const host=account+'.r2.cloudflarestorage.com';
 async function attempt(method,key,body){
  if(!/^[a-f0-9]{32}$/i.test(account||'')||! /^[a-z0-9][a-z0-9.-]+$/.test(bucket||'')||!access||!secret)throw Error('runtime_private_r2_credentials_missing');
  const uri='/'+[bucket,...key.split('/')].map(escape).join('/'),date=now().toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8),scope=day+'/auto/s3/aws4_request',payload=sha(body||'');
  const headers={host,'x-amz-content-sha256':payload,'x-amz-date':date};
  const names=Object.keys(headers).sort(),signed=names.join(';'),canonical=method+'\n'+uri+'\n\n'+names.map(k=>k+':'+headers[k]+'\n').join('')+'\n'+signed+'\n'+payload;
  const keySigning=hmac(hmac(hmac(hmac('AWS4'+secret,day),'auto'),'s3'),'aws4_request');
  headers.Authorization='AWS4-HMAC-SHA256 Credential='+access+'/'+scope+', SignedHeaders='+signed+', Signature='+createHmac('sha256',keySigning).update('AWS4-HMAC-SHA256\n'+date+'\n'+scope+'\n'+sha(canonical)).digest('hex');
  counts.total++;totals.total++;if(method==='PUT'){counts.classA++;totals.classA++;}else if(method==='GET'){counts.classB++;totals.classB++;}
  const response=await fetcher('https://'+host+uri,{method,headers,...(body?{body}:{}),redirect:'error',signal:AbortSignal.timeout(60000)});
  if(method==='GET'&&response.status===404)return null;
  if(!response.ok){await response.body?.cancel();const error=Error('runtime_private_r2_failed:'+method+':http_'+response.status);error.retryable=[408,429,500,502,503,504].includes(response.status);throw error;}
  return response;
 }
 async function request(method,key,body){
  for(let retry=0;;retry++){
   try{return await attempt(method,key,body);}
   catch(error){
    const transient=error.retryable===true||['TimeoutError','AbortError'].includes(error.name)||(error instanceof TypeError&&error.message==='fetch failed');
    if(!transient||retry>=6)throw error;
    counts.retries++;totals.retries++;
    const delay=Math.min(30000,1000*2**retry);
    console.warn('RUNTIME_R2_RETRY '+method+' attempt='+(retry+2)+'/7 delayMs='+delay);
    await sleep(delay);
   }
  }
 }
 return{metrics:()=>({...counts}),async get(key){const r=await request('GET',key);return r?{json:()=>r.json(),stream:()=>r.body}:null;},async put(key,value){await request('PUT',key,typeof value==='string'?value:JSON.stringify(value));}};
}
