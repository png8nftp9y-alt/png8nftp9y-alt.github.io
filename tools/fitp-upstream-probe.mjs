// Isolated diagnostics only: two public tournament IDs, no bindings or app changes.
export const cases={agrate:'D8AC8D21-3421-4734-B4B4-AD2BA381A773',brescia:'6844878B-20BB-4033-8511-0C27C81BFBFE'};
const endpoint='https://dp-myfit-test-function-v2.azurewebsites.net/api/v3/puc/competizione/dettaglio';
async function boundedText(response,limit=65536){
 if(!response.body)return '';const reader=response.body.getReader(),chunks=[];let total=0;
 try{while(total<limit){const {done,value}=await reader.read();if(done)break;const part=value.slice(0,limit-total);chunks.push(part);total+=part.byteLength;}}finally{await reader.cancel().catch(()=>{});}
 const bytes=new Uint8Array(total);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}return new TextDecoder().decode(bytes);
}
export async function inspectFitp(id,fetcher=fetch){
 if(!Object.values(cases).includes(id))throw Error('probe_id_not_allowed');
 const response=await fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({competitionUid:id}),signal:AbortSignal.timeout(15000)});
 const body=await boundedText(response),safe=value=>String(value||'').replace(/[^a-zA-Z0-9._:/ -]/g,'').slice(0,120),headers={};
 for(const name of ['server','content-type','cf-ray','x-ms-error-code']){const value=response.headers.get(name);if(value)headers[name]=safe(value);}
 let data;try{data=JSON.parse(body);}catch{}
 const excerpt=response.status===403&&/text\/(?:html|plain)/i.test(response.headers.get('content-type')||'')?body.replace(/<script[\s\S]*?<\/script>/gi,'').replace(/<style[\s\S]*?<\/style>/gi,'').replace(/<[^>]*>/g,' ').replace(/https?:\/\/[^\s<>]+/g,'[url]').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[email]').replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[ip]').replace(/\b[A-Za-z0-9+/_=-]{32,}\b/g,'[token]').replace(/\s+/g,' ').trim().slice(0,400):null;
 return{status:response.status,headers,errorExcerpt:excerpt,bodyCode:body.match(/\berror(?:\s+code)?\s*[:=]?\s*(\d{3,5})\b/i)?.[1]||null,markers:{ipForbidden:/\bIP Forbidden\b/i.test(body),ipRestricted:/\bIP (?:address )?(?:restriction|restricted|blocked)\b/i.test(body),accessDenied:/\bAccess (?:is )?denied\b/i.test(body),cloudflare:/cloudflare/i.test(body),azure:/azure/i.test(body)},validDetail:Array.isArray(data?.Tournaments),idMatches:typeof data?.CompetitionUid==='string'&&data.CompetitionUid.toUpperCase()===id,tournaments:Array.isArray(data?.Tournaments)?data.Tournaments.length:null};
}
export default{async fetch(request){
 const url=new URL(request.url);if(url.pathname==='/health')return Response.json({probe:'fitp-upstream-v1',colo:request.cf?.colo||null});
 const name=url.searchParams.get('case'),id=cases[name];if(!id)return Response.json({error:'probe_case_not_allowed'},{status:400});
 try{return Response.json({case:name,colo:request.cf?.colo||null,...await inspectFitp(id)});}catch(error){return Response.json({case:name,error:['TimeoutError','AbortError'].includes(error.name)?error.name:'probe_fetch_failed'},{status:502});}
}};
