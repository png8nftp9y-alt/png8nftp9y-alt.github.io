const protectedPage=text=>/Incapsula|_Incapsula_Resource|Additional security check is required|hCaptcha|captcha challenge/i.test(text);
function failure(code,diagnostic,retryable=false){const error=new Error(code);error.diagnostic=diagnostic;error.retryable=retryable;return error;}
const transient=status=>status===429||status>=500;
export function oopSourceContext(url){const u=new URL(url);return {endpoint:u.pathname.split('/').at(-1),...(u.searchParams.has('tournamentKey')?{tournamentKey:u.searchParams.get('tournamentKey')}:{}),...(u.searchParams.has('orderOfPlayDayId')?{orderOfPlayDayId:u.searchParams.get('orderOfPlayDayId')}:{})};}

export async function fetchOopJson(url,sourceUrl,{fetcher,env=process.env,directRequest=u=>request(u,3),transport='direct'}={}){
 const configured=String(env.ITF_ACQUISITION_URL||'').trim(),token=String(env.ITF_ACQUIRER_TOKEN||'').trim();
 const diagnostic={...oopSourceContext(url),acquirerConfigured:Boolean(configured&&token)};
 if(Boolean(configured)!==Boolean(token))throw failure('itf_oop_acquirer_configuration_incomplete',{...diagnostic,responseKind:'configuration_error'});
 let endpoint='';if(configured){
  const u=new URL(configured);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw failure('itf_oop_acquirer_invalid_url',diagnostic);
  endpoint=configured.replace(/\/v1\/factsheet\/?$/,'/v1/fetch');
 }
 diagnostic.transport=endpoint?'authorized_acquirer':transport;
 let response;
 try{
  if(!endpoint&&!fetcher){
   // Preserve the established direct transport. Its internal retries are disabled:
   // createOopReader alone owns the bounded per-request retry policy.
   const raw=await directRequest(url);response={ok:raw.ok,status:raw.status,headers:new Headers({'content-type':raw.contentType||''}),text:async()=>raw.text};
  }else response=await (fetcher||fetch)(endpoint||url,{signal:AbortSignal.timeout(60000),...(endpoint?{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({url,referer:sourceUrl,responseType:'json'})}:{headers:{accept:'application/json','content-type':'application/json'}})});
 }catch(error){throw failure('itf_oop_source_network_error',{...diagnostic,responseKind:'network_error',errorType:String(error?.name||'Error')},true);}
 const status=response.status,contentType=response.headers.get('content-type')||'';let text;
 try{text=await response.text();}catch{throw failure('itf_oop_source_body_read_failed',{...diagnostic,status,contentType,responseKind:'network_error'},true);}
 Object.assign(diagnostic,{status,contentType,bytes:new TextEncoder().encode(text).length});
 // A challenge is a terminal access error. Never retry it with altered identity,
 // another origin, proxy or browser fingerprint, and never call it an empty OOP.
 if(protectedPage(text)&&(!endpoint||/^\s*</.test(text)))throw failure('itf_oop_access_protected',{...diagnostic,responseKind:'security_challenge'});
 if(!response.ok)throw failure(`itf_oop_${endpoint?'acquirer':'source'}_http_${status}`,{...diagnostic,responseKind:'http_error'},transient(status));
 let json;try{json=JSON.parse(text);}catch{
  const kind=!text.trim()?'empty_body':/^\s*</.test(text)?'html':'invalid_json';
  throw failure('itf_oop_source_'+kind,{...diagnostic,responseKind:kind},kind!=='html');
 }
 if(endpoint){
  if(!json?.ok||json.responseKind!=='json'||json.json==null){
   const kind=String(json?.responseKind||'invalid_acquirer_response'),sourceStatus=Number(json?.status)||null;
   throw failure(/challenge/i.test(kind)?'itf_oop_access_protected':'itf_oop_acquirer_source_unavailable',{...diagnostic,responseKind:kind,sourceStatus},!/challenge/i.test(kind)&&transient(sourceStatus));
  }
  return json.json;
 }
 return json;
}

export function createOopReader({read=fetchOopJson,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),delays=[1500,5000],deadline=Infinity,onFailure=()=>{}}={}){
 const cache=new Map(),stats={requests:0,retries:0,cacheHits:0};
 const get=async(url,sourceUrl)=>{
  if(cache.has(url)){stats.cacheHits++;return cache.get(url);}
  for(let attempt=0;;attempt++){
   if(Date.now()>deadline)throw failure('batch_time_budget_exceeded',oopSourceContext(url));
   stats.requests++;
   try{const value=await read(url,sourceUrl);cache.set(url,value);return value;}
   catch(error){
    error.diagnostic={...oopSourceContext(url),...error.diagnostic,attempts:attempt+1};
    const retry=error.retryable===true&&attempt<delays.length&&Date.now()+delays[attempt]<deadline;
    onFailure({reason:error.message,...error.diagnostic,retry});if(!retry)throw error;
    stats.retries++;await sleep(delays[attempt]);
   }
  }
 };
 get.stats=stats;return get;
}
import {request} from './itf-common.mjs';
