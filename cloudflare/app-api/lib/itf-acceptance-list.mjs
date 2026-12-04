const valid=id=>/^J-[A-Z0-9]+-[A-Z]{3}-\d{4}-\d{3}$/.test(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
const page=(body,status=200)=>new Response(`<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Acceptance List · Court Watch</title><style>body{font:15px/1.5 system-ui;background:#f7f8f6;color:#27332d;margin:0}main{max-width:1050px;margin:auto;padding:24px}h1{margin:0}h2{margin-top:28px}h3{margin:0;padding:10px;background:#e8edf2}.card{background:white;border-radius:12px;overflow:auto;margin:12px 0 22px;border:1px solid #dce2e0}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:9px 12px;border-bottom:1px solid #e8e8e5}th{font-size:13px;color:#56635c}.muted{color:#627169}nav{display:flex;gap:10px;margin:20px 0}nav a{padding:9px 24px;border:1px solid #a9b8b0;border-radius:8px;color:inherit;text-decoration:none}nav a[aria-current="page"]{background:#27332d;color:white}header p{margin:6px 0}@media(max-width:600px){main{padding:14px}th,td{padding:8px;font-size:13px}}</style></head><body><main>${body}</main></body></html>`,{status,headers});
const positive=v=>Number.isInteger(v)&&v>0?v:'—';
export function acceptanceListHtml(doc,selectedGender){
 const sections={MD:'Main Draw',Q:'Qualificazioni',A:'Alternates',W:'Ritirati',WC:'Wild Card',LL:'Lucky Loser',OTHER:'Altri'};
 const grouped=new Map();
 for(const row of doc.entries){const gender=String(row.gender||'').trim(),name=/^(B|M|BOYS|MEN|MALE)$/i.test(gender)?'Boys':/^(G|F|W|GIRLS|WOMEN|FEMALE)$/i.test(gender)?'Girls':gender||'Categoria non indicata';const bySection=grouped.get(name)||new Map(),key=sections[row.section]?row.section:'OTHER',rows=bySection.get(key)||[];rows.push(row);bySection.set(key,rows);grouped.set(name,bySection);}
 const categories=[...grouped.keys()].sort((a,b)=>a.localeCompare(b));
 const selected=categories.find(name=>name.toLowerCase()===String(selectedGender||'').toLowerCase())||categories[0];
 let html=`<header><h1>${esc(doc.name||doc.competitionId)}</h1><h2>Acceptance List</h2></header><nav aria-label="Categoria">`+categories.map(name=>`<a href="?competitionId=${encodeURIComponent(doc.competitionId)}&amp;gender=${encodeURIComponent(name.toLowerCase())}"${name===selected?' aria-current="page"':''}>${esc(name)}</a>`).join('')+'</nav>';
 for(const [gender,groups] of [...grouped].sort(([a],[b])=>a.localeCompare(b))){if(gender!==selected)continue;html+=`<h2>${esc(gender)}</h2>`;for(const [section,label] of Object.entries(sections)){const rows=groups.get(section);if(!rows?.length)continue;rows.sort((a,b)=>(a.position??Infinity)-(b.position??Infinity)||String(a.name).localeCompare(String(b.name)));html+=`<section class="card"><h3>${label} · ${rows.length}</h3><table><thead><tr><th>Pos.</th><th>Giocatore</th><th>Nazione</th><th>Ranking</th></tr></thead><tbody>`+rows.map(r=>`<tr><td>${positive(r.position)}</td><td>${esc(r.name)}</td><td>${esc(r.nationality||'—')}</td><td>${Number.isInteger(r.ranking)&&r.ranking>0?r.ranking:r.rankingStatus==='unranked'?'-':r.rankingStatus==='error'?'N/A':''}</td></tr>`).join('')+'</tbody></table></section>';}}
 return html;
}
export async function itfAcceptanceListResponse(archive,competition,gender){
 const id=String(competition||'').trim().toUpperCase();if(!valid(id))return page('<h1>Torneo non valido</h1>',400);
 if(!archive)return page('<h1>Acceptance List temporaneamente non disponibile</h1>',503);
 try{
  const object=await archive.get(`itf/acceptance-lists/current/${id}.json`);
  if(!object)return page('<h1>Acceptance List non disponibile</h1><p>Non è disponibile una copia archiviata per questo torneo.</p>',404);
  if(object.size>4*1024*1024)throw Error('acceptance_archive_too_large');
  const doc=await object.json();
  if(doc.version!==1||doc.circuit!=='itf'||doc.competitionId!==id||doc.kind!=='last_nonempty_acquired_acceptance'||!Array.isArray(doc.entries)||!doc.entries.length||doc.entries.length>20000)throw Error('invalid_acceptance_archive_document');
  return page(acceptanceListHtml(doc,gender));
 }catch{return page('<h1>Acceptance List temporaneamente non disponibile</h1><p>Riprova più tardi.</p>',503);}
}

// Availability is attached before returning a snapshot/search response: no client probes.
const availabilityCache=new WeakMap();
export async function loadItfAcceptanceAvailability(archive){
 if(!archive||typeof archive.get!=='function')return new Set();
 const now=Date.now(),cached=availabilityCache.get(archive);
 if(cached?.pending)return cached.pending;
 if(cached&&cached.expires>now)return cached.ids;
 const state={ids:cached?.ids||new Set(),expires:0,pending:null};
 state.pending=(async()=>{try{
  const object=await archive.get('itf/acceptance-lists/index.json');
  if(object?.size>4*1024*1024)throw Error('acceptance_index_too_large');
  const index=object?await object.json():null;
  if(index&&(index.version!==1||!index.tournaments||Array.isArray(index.tournaments)||typeof index.tournaments!=='object'))throw Error('invalid_acceptance_index');
  state.ids=new Set(Object.entries(index?.tournaments||{}).filter(([id,row])=>valid(id)&&Number.isInteger(row?.entries)&&row.entries>0&&/^[a-f0-9]{64}$/.test(row.hash||'')).map(([id])=>id));
  state.expires=Date.now()+60000;
 }catch{state.expires=Date.now()+10000;}finally{state.pending=null;}return state.ids;})();
 availabilityCache.set(archive,state);return state.pending;
}
export function decorateItfAcceptanceAvailability(rows,ids){
 return rows.map(t=>t.circuit==='itf'||t.sourceId==='itf'?{...t,itfAcceptanceAvailable:ids.has(String(t.competitionId||'').trim().toUpperCase())}:t);
}
export async function withItfAcceptanceAvailability(archive,result){
 const rows=[...(result.results||[]),...(result.tournament?[result.tournament]:[])];
 if(!rows.some(t=>t.circuit==='itf'||t.sourceId==='itf'))return result;
 const ids=await loadItfAcceptanceAvailability(archive);
 return {...result,...(result.results?{results:decorateItfAcceptanceAvailability(result.results,ids)}:{}),...(result.tournament?{tournament:decorateItfAcceptanceAvailability([result.tournament],ids)[0]}:{})};
}
