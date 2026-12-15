import {fetchOopJson,oopSourceContext} from './itf-oop-http.mjs';
import {OOP_ORIGIN as origin,canonicalOopUrl} from './itf-oop-site.mjs';

const endpoints=new Set(['GetOrderOfPlayDays','GetOrderOfPlay','GetCalendar']);
const protection=/Incapsula|Additional security check|hCaptcha|captcha challenge|Access Denied|Request unsuccessful/i;
function error(code,details,retryable=false){const e=Error(code);e.retryable=retryable;e.diagnostic={transport:'browser_session',...details};return e;}
export function oopBrowserLocation(raw,source){
 const api=new URL(canonicalOopUrl(raw)),page=new URL(canonicalOopUrl(source));
 if(api.origin!==origin||api.username||api.password||api.hash||!endpoints.has(api.pathname.split('/').at(-1))||!/^\/tennis\/api\/TournamentApi\/[^/]+$/.test(api.pathname))throw error('itf_oop_browser_endpoint_not_allowed',{});
 if(page.origin!==origin||page.username||page.password||page.search||page.hash)throw error('itf_oop_browser_source_not_allowed',{});
 const tournament=/^\/en\/tournament\/[^/]+\/[a-z]{3}\/\d{4}\/(j-[a-z0-9-]+)\/$/i.exec(page.pathname),calendar=page.pathname==='/en/tournament-calendar/world-tennis-tour-juniors-calendar/';
 if(api.pathname.endsWith('/GetCalendar')?!calendar:!tournament)throw error('itf_oop_browser_source_not_allowed',{});
 if(api.pathname.endsWith('/GetOrderOfPlayDays')&&api.searchParams.get('tournamentKey')?.toUpperCase()!==tournament[1].toUpperCase())throw error('itf_oop_browser_tournament_mismatch',{});
 if(api.pathname.endsWith('/GetOrderOfPlay')&&!/^\d+$/.test(api.searchParams.get('orderOfPlayDayId')||''))throw error('itf_oop_browser_day_not_allowed',{});
 return {api:api.href,page:page.href};
}

// Same normal Chrome session approach as the existing ITF draw reader. No proxy,
// fingerprint overrides, challenge solver, or automatic alternate transport.
export async function createOopBrowserSource({launch,timeout=30000,settle=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 if(!launch){const {chromium}=await import('playwright');launch=()=>chromium.launch({channel:'chrome',headless:true});}
 const browser=await launch();let context,page,current='';const stats={pages:0,requests:0};
 try{context=await browser.newContext({locale:'en-GB',timezoneId:'Europe/Rome'});page=await context.newPage();}
 catch(e){await browser.close();throw e;}
 const read=async(raw,source)=>{
  const location=oopBrowserLocation(raw,source),details=oopSourceContext(location.api);
  if(current!==location.page){
   let landing;try{landing=await page.goto(location.page,{waitUntil:'domcontentloaded',timeout});stats.pages++;}
   catch(e){throw error('itf_oop_browser_navigation_failed',{...details,errorType:e.name,navigationError:String(e.message||'').split('\n')[0].slice(0,400)},true);}
   const state=async()=>({title:await page.title(),body:await page.locator('body').innerText({timeout:Math.min(timeout,5000)})});
   let visible=await state();
   if(protection.test(visible.title+'\n'+visible.body))throw error('itf_oop_access_protected',{...details,stage:'landing_page',status:landing?.status()||0,responseKind:'security_challenge'});
   if(landing&&landing.status()>=400)throw error('itf_oop_browser_landing_http_'+landing.status(),{...details,status:landing.status(),stage:'landing_page'},landing.status()===429||landing.status()>=500);
   if(new URL(page.url()).origin!==origin)throw error('itf_oop_browser_unexpected_redirect',{...details,redirectOrigin:new URL(page.url()).origin});
   try{await page.locator('#site-header').waitFor({state:'attached',timeout:Math.min(timeout,10000)});}
   catch{
    visible=await state();
    const blocked=protection.test(visible.title+'\n'+visible.body)||/_Incapsula_Resource/i.test(await page.content());
    throw error(blocked?'itf_oop_access_protected':'itf_oop_browser_public_page_unavailable',{...details,stage:'landing_page',responseKind:blocked?'security_challenge':'html'});
   }
   // Allow the ordinary ITF frontend to initialize, as the draw reader does.
   await settle(3000);visible=await state();
   if(protection.test(visible.title+'\n'+visible.body))throw error('itf_oop_access_protected',{...details,stage:'landing_page',responseKind:'security_challenge'});
   if(new URL(page.url()).origin!==origin)throw error('itf_oop_browser_unexpected_redirect',{...details,redirectOrigin:new URL(page.url()).origin});
   current=location.page;
  }
  let response;try{
   stats.requests++;
   response=await page.evaluate(async({url,timeout})=>{
    const r=await fetch(url,{credentials:'include',signal:AbortSignal.timeout(timeout),headers:{accept:'application/json','content-type':'application/json'}});
    return {ok:r.ok,status:r.status,contentType:r.headers.get('content-type')||'',text:await r.text()};
   },{url:location.api,timeout});
  }catch(e){throw error('itf_oop_browser_request_failed',{...details,errorType:e.name,requestError:String(e.message||'').split('\n')[0].slice(0,400)},true);}
  return fetchOopJson(location.api,location.page,{env:{},transport:'browser_session',directRequest:async()=>response});
 };
 return {read,stats,close:()=>browser.close()};
}
