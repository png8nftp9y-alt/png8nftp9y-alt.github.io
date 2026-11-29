import {officialItfDrawUrl} from './itf-official-draw-url.mjs';
import {acquiredItfDraws} from './acquired-tournament-draws.mjs';
import {officialItfDrawLinks} from './official-itf-draw-links.mjs';
// Public draw metadata only. Never cache user membership or player filtering here.
const guid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const decode=value=>String(value||'').replace(/&amp;/gi,'&').replace(/&#39;|&apos;/gi,"'").replace(/&quot;/gi,'"').replace(/&nbsp;/gi,' ');
export function europeCatalogueDraws(html,id,pageUrl=`https://te.tournamentsoftware.com/sport/draws.aspx?id=${id}`){
 const found=new Map();
 for(const match of String(html).matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
  let url;try{url=new URL(decode(match[1]),pageUrl);}catch{continue;}
  if(url.protocol!=='https:'||url.hostname!=='te.tournamentsoftware.com')continue;
  const modern=url.pathname.match(/^\/tournament\/([^/]+)\/draw\/(\d+)\/?$/i),legacy=/^\/sport\/draw\.aspx$/i.test(url.pathname);
  const tournament=modern?.[1]||(legacy?url.searchParams.get('id'):''),number=modern?.[2]||(legacy?url.searchParams.get('draw'):'');
  if(String(tournament).toUpperCase()!==id.toUpperCase()||!/^\d+$/.test(number||''))continue;
  const event=decode(match[2].replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').trim();
  if(!/\b(?:[BGX][SD]\d{2}|boys?|girls?|singles?|doubles?)\b/i.test(event))continue;
  if(found.has(number)&&found.get(number).event.length>=event.length)continue;
  found.set(number,{event,group:(event.match(/\b(?:group|gruppo|pool|girone)\s+([A-Z0-9]+)\b/i)||[])[1]||'',drawId:number,drawUrl:`https://te.tournamentsoftware.com/tournament/${id}/draw/${number}`});
 }
 return [...found.values()].sort((a,b)=>Number(a.drawId)-Number(b.drawId));
}
// The native empty draw table is a valid zero publication, not an outage.
export function europeEmptyDrawListing(html,id,pageUrl){
 const body=String(html||'');
 if(!/<h[1-6]\b[^>]*>\s*Draws\s*<\/h[1-6]>/i.test(body))return false;
 const form=(body.match(/<form\b[^>]*action=["']([^"']*)["']/i)||[])[1];
 try{
  const u=new URL(decode(form),pageUrl||`https://te.tournamentsoftware.com/sport/draws.aspx?id=${id}`),native=u.pathname.match(/^\/tournament\/([^/]+)\/draws\/?$/i),legacy=/^\/sport\/draws\.aspx$/i.test(u.pathname);
  if(form===undefined||u.origin!=='https://te.tournamentsoftware.com'||String(native?.[1]||(legacy?u.searchParams.get('id'):'' )).toUpperCase()!==id.toUpperCase())return false;
 }catch{return false;}
 return [...body.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].some(m=>{
  const table=m[1],headings=[...table.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map(h=>decode(h[1].replace(/<[^>]+>/g,' ')).trim());
  return headings.includes('Draw')&&headings.includes('Size')&&headings.includes('Type')&&!/<td\b|(?:href=["'][^"']*(?:draw\.aspx|\/draw\/))/i.test(table);
 });
}
export function itfCatalogueDraws(audit,tournament){
 const id=tournament.competitionId.toUpperCase(),row=audit?.tournaments?.find(t=>String(t.competitionId||'').toUpperCase()===id);
 if(!row)return {draws:[],complete:false};
 if(row.classification==='cancelled_no_draws')return {draws:[],complete:true};
 const official=String(tournament.drawsResultsUrl||tournament.sourceUrl||'').replace(/\/(?:draws-and-results|acceptance-list)\/?$/,'/').replace(/\/?$/,'/draws-and-results/');
 let parsed;try{parsed=new URL(official);}catch{return {draws:[],complete:false};}
 if(parsed.protocol!=='https:'||!['www.itftennis.com','itftennis.com'].includes(parsed.hostname)||!parsed.pathname.toUpperCase().split('/').includes(id))throw Error('invalid_itf_draw_source');
 const events=[...new Set((row.checks||[]).filter(c=>c.acquired===true&&/^[BG]-[SD]-[MQ]-(?:KO|RR)$/.test(c.event)).map(c=>c.event))];
 return {draws:events.map(event=>({event,drawUrl:officialItfDrawUrl(tournament,event)})),complete:row.classification==='complete'};
}
export function createTournamentDrawCatalogue(){
 const cache=new Map(),pending=new Map();
 let itfSnapshot=null,itfLoadedAt=0,itfPending=null,itfArchive=null;
 async function itfAudit(archive){
  if(itfSnapshot&&itfArchive===archive&&Date.now()-itfLoadedAt<300000)return itfSnapshot;
  if(itfPending&&itfArchive===archive)return itfPending;
  itfArchive=archive;
  const request=(async()=>{
   if(!archive)throw Error('itf_draw_archive_unavailable');
   const object=await archive.get('itf/audits/official-draw-parity/coverage-v3-current.json');
   if(!object)throw Error('itf_draw_inventory_unavailable');
   const audit=await object.json();if(!Array.isArray(audit.tournaments))throw Error('itf_draw_inventory_invalid');
   itfSnapshot=audit;itfLoadedAt=Date.now();return audit;
  })();itfPending=request;try{return await request;}finally{if(itfPending===request)itfPending=null;}
 }
 return async function load(tournament,{archive,db,withParticipants=false,fetcher=fetch}={}){
  const circuit=tournament.circuit,id=String(tournament.competitionId||''),key=circuit+'|'+id.toUpperCase()+'|'+(withParticipants?'participants':'links');
  if(circuit==='itf'){
   if(!/^J-[A-Z0-9]+-[A-Z]{3}-\d{4}-\d{3}$/i.test(id))throw Error('invalid_draw_tournament');
   const saved=cache.get(key);if(saved&&Date.now()-saved.at<300000)return saved.value;
   if(pending.has(key))return pending.get(key);
   const request=(async()=>{
    let stored={draws:[],complete:false};
    try{stored=itfCatalogueDraws(await itfAudit(archive),tournament);}catch{}
    const acquired=await acquiredItfDraws(db,tournament);
    if(acquired.length){const events=new Set(acquired.map(d=>d.event));stored={...stored,draws:[...stored.draws.filter(d=>!events.has(d.event)),...acquired]};}
    let result=stored;
    if(!stored.complete||stored.draws.some(d=>d.event?.endsWith('-RR')&&!d.group)||withParticipants&&stored.draws.some(d=>!d.participants?.length))try{result=await officialItfDrawLinks(tournament,{fetcher,known:stored.draws,withParticipants});}catch{}
    const grouped=new Set(result.draws.filter(d=>d.group).map(d=>d.event));result={...result,draws:result.draws.filter(d=>!d.event?.endsWith('-RR')||d.group||!grouped.has(d.event))};
    const value={circuit,competitionId:id,...result};
    if(result.complete){cache.set(key,{at:Date.now(),value});if(cache.size>40)cache.delete(cache.keys().next().value);}
    return value;
   })();pending.set(key,request);try{return await request;}finally{if(pending.get(key)===request)pending.delete(key);}
  }
  if(circuit!=='tennis-europe'||!guid.test(id))throw Error('invalid_draw_tournament');
  const saved=cache.get(key);if(saved&&Date.now()-saved.at<300000)return saved.value;
  if(pending.has(key))return pending.get(key);
  const request=(async()=>{
   const origin='https://te.tournamentsoftware.com',deadline=AbortSignal.timeout(16000);
   const cookies=new Map();let consented=false;
   async function request(url,init={}){
    const response=await fetcher(url,{...init,headers:{Accept:'text/html','User-Agent':'Mozilla/5.0 CourtWatch-v3-draw-links/1.0','Accept-Language':'en-GB,en;q=0.9',...(cookies.size?{Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; ')}:{}),...init.headers},signal:AbortSignal.any([deadline,AbortSignal.timeout(6000)]),redirect:'manual'});
    const values=response.headers.getSetCookie?.()||[response.headers.get('set-cookie')||''];
    for(const value of values)for(const part of value.split(/,(?=\s*[^;,=]+=[^;,]*)/)){const pair=part.split(';')[0],i=pair.indexOf('=');if(i>0)cookies.set(pair.slice(0,i).trim(),pair.slice(i+1));}
    return response;
   }
   function sameTournament(url){const target=url.pathname.match(/^\/tournament\/([^/]+)(?:\/|$)/i)?.[1]||url.searchParams.get('id');return url.origin===origin&&String(target||'').toUpperCase()===id.toUpperCase();}
   async function consent(wallUrl,returnUrl){
    if(consented||wallUrl.origin!==origin||!/^\/cookiewall\/?$/i.test(wallUrl.pathname))throw Error('europe_cookie_consent_unavailable');
    const wall=await request(wallUrl.href);if(!wall.ok)throw Error('europe_cookie_consent_unavailable');const body=await wall.text();
    if(!/<form\b[^>]*action=["']\/cookiewall\/Save["']/i.test(body))throw Error('europe_cookie_form_unverified');
    const form=new URLSearchParams({ReturnUrl:returnUrl.pathname+returnUrl.search,SettingsOpen:'false',CookiePurposes:'1'});
    const result=await request(origin+'/cookiewall/Save',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form.toString()});
    if(!result.ok&&![302,303].includes(result.status))throw Error('europe_cookie_consent_failed');
    const target=result.headers.get('location');if(target&&!sameTournament(new URL(target,origin)))throw Error('europe_cookie_return_unverified');consented=true;
   }
   async function page(url){
    const requested=new URL(url);
    for(let redirects=0;redirects<6;redirects++){
     const response=await request(url);
     if([301,302,303,307,308].includes(response.status)){
      const next=new URL(response.headers.get('location')||'',url);
      if(next.origin===origin&&/^\/cookiewall\/?$/i.test(next.pathname)){await consent(next,requested);url=requested.href;continue;}
      if(!sameTournament(next))throw Error('europe_draw_redirect');url=next.href;continue;
     }
     if(!response.ok)throw Error('europe_draw_catalogue_unavailable');const html=await response.text();
     if(/name=["']CookiePurposes/i.test(html)){await consent(new URL('/cookiewall/?returnurl='+encodeURIComponent(requested.pathname+requested.search),origin),requested);url=requested.href;continue;}
     if(/_Incapsula_Resource|captcha|access denied|verify you are human/i.test(html))throw Error('europe_draw_catalogue_blocked');return html;
    }throw Error('europe_draw_redirect_limit');
   }
   let html='',draws=[],verifiedEmpty=false,inventoryComplete=false;
   for(const path of [`/sport/draws.aspx?id=${id}`,`/tournament/${id}/draws`]){
    try{html=await page(origin+path);draws=europeCatalogueDraws(html,id,origin+path);verifiedEmpty=/no draws(?: available)?|draws have not|geen schema/i.test(html)||europeEmptyDrawListing(html,id,origin+path);inventoryComplete=draws.length>0&&/class=["'][^"']*\bdrawname\b|<th\b[^>]*>\s*Draw(?:\s|<)|<h[1-6]\b[^>]*>\s*Draws\s*<\/h[1-6]>/i.test(html);if(inventoryComplete||verifiedEmpty)break;}catch{}
   }
   if(!inventoryComplete&&!verifiedEmpty)throw Error('europe_draw_catalogue_unverified');
   if(withParticipants){
    if(draws.length>64)throw Error('europe_draw_catalogue_too_large');
    for(let i=0;i<draws.length;i+=4)await Promise.all(draws.slice(i,i+4).map(async draw=>{try{
     let body=await page(draw.drawUrl);
     const action=(body.match(/<form\b[^>]*action=["']([^"']*\/Get(?:Draw|Matches)Content[^"']*)/i)||[])[1];
     if(action){const url=new URL(decode(action),origin),expected=`/tournament/${id}/draw/${draw.drawId}/get`;if(url.origin!==origin||!url.pathname.toLowerCase().startsWith(expected.toLowerCase()))throw Error('europe_draw_endpoint');body=await page(url.href);}
     draw.participants=europeDrawParticipants(body);draw.participantsVerified=draw.participants.length>0;
    }catch{draw.participants=[];draw.participantsVerified=false;}}));
   }
   const value={circuit,competitionId:id,draws,complete:true};cache.set(key,{at:Date.now(),value});if(cache.size>40)cache.delete(cache.keys().next().value);return value;
  })();pending.set(key,request);try{return await request;}finally{if(pending.get(key)===request)pending.delete(key);}
 };
}
export const loadTournamentDrawCatalogue=createTournamentDrawCatalogue();

export function europeDrawParticipants(html){
 const rows=new Map();
 for(const m of String(html).matchAll(/<a\b[^>]*(?:href\s*=\s*["'][^"']*(?:player\.aspx|player-profile\/)[^"']*["']|data-player-id=["'][^"']+["'])[^>]*>[\s\S]*?<\/a>/gi)){
  const tag=m[0],href=decode((tag.match(/href=["']([^"']*)/i)||[])[1]),native=(href.match(/player-profile\/([a-f0-9-]{36})/i)||[])[1]||(tag.match(/data-player-id=["']([^"']+)/i)||[])[1]||(href.match(/[?&]player=(\d+)/i)?.[1]?'entry:'+href.match(/[?&]player=(\d+)/i)[1]:''),name=decode(tag.replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').replace(/\s*\[(?:\d+|Q|WC|LL)\]\s*$/i,'').trim();
  if(name&&!/^bye$/i.test(name))rows.set(native+'|'+name,{id:native,name});
 }return [...rows.values()];
}
