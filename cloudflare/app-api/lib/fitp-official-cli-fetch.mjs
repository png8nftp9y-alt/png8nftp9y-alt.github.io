// CLI-only transport fallback. Never imported by the Worker or used for Cloudflare requests.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execute=promisify(execFile),origin='https://dp-myfit-test-function-v2.azurewebsites.net';
function allowed(url,init){
 const u=new URL(url),method=init.method||'GET';
 return u.origin===origin&&((u.pathname==='/api/v3/puc/competizione/dettaglio'&&method==='POST')||(u.pathname==='/api/v3/puc/competizione/tabellone'&&method==='GET'));
}
function validJson(body){try{JSON.parse(body);return true;}catch{return false;}}
export function fitpOfficialCliFetch({fetcher=globalThis.fetch,exec=execute,metrics={},wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),fallbackPauseMs=0}={}){
 return async(url,init={})=>{
  const response=await fetcher(url,init);
  if(!allowed(url,init)||!response.ok)return response;
  const body=await response.clone().text();
  if(validJson(body))return response;
  metrics.fallbackAttempts=(metrics.fallbackAttempts||0)+1;
  if(fallbackPauseMs>0)await wait(fallbackPauseMs);
  if(init.signal?.aborted)throw init.signal.reason;
  const args=['--silent','--show-error','--proto','=https','--connect-timeout','5','--max-time','15','--request',init.method||'GET'];
  // Allow only public FITP request headers. No credentials or arbitrary headers cross transports.
  for(const [name,value] of new Headers(init.headers))if(['accept','content-type','origin','referer','user-agent'].includes(name))args.push('--header',name+': '+value);
  if(init.body!==undefined)args.push('--data-binary',String(init.body));
  args.push('--write-out','\n%{http_code}',String(url));
  let output;
  try{output=(await exec('curl',args,{encoding:'utf8',timeout:17000,maxBuffer:4*1024*1024})).stdout;}
  catch{metrics.fallbackFailures=(metrics.fallbackFailures||0)+1;return response;}
  const last=output.lastIndexOf('\n'),status=Number(output.slice(last+1)),text=output.slice(0,last);
  if(last<0||!Number.isInteger(status)||status<200||status>599){metrics.fallbackFailures=(metrics.fallbackFailures||0)+1;return response;}
  if(status>=200&&status<300&&validJson(text))metrics.fallbackJsonResponses=(metrics.fallbackJsonResponses||0)+1;
  return new Response([204,205,304].includes(status)?null:text,{status,headers:{'content-type':'application/json'}});
 };
}
