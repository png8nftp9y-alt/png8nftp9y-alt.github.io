import {createHash} from 'node:crypto';
import {tennisEuropeOopDates} from './tennis-europe-source-discovery.mjs';
import {inventoryOopPage} from './tennis-europe-oop-completeness.mjs';
export const CUTOFF='2025-12-18';
export const VERSION=4;
export const SOURCE_POLICY='oop_only';
const BASE='https://te.tournamentsoftware.com';
const hash=value=>createHash('sha256').update(value).digest('hex');
const decode=value=>String(value||'').replace(/&amp;/gi,'&').replace(/&nbsp;|&#160;/gi,' ').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&#(x?[0-9a-f]+);/gi,(_,n)=>String.fromCodePoint(n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):parseInt(n,10)));
const text=value=>decode(String(value||'').replace(/<script\b[\s\S]*?<\/script>/gi,'').replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();
const attr=(source,name)=>decode(source.match(new RegExp('(?:^|\\s)'+name+'=["\\\']([^"\\\']*)','i'))?.[1]||'');
export function oopDrawId(url,id){
 try{const u=new URL(url,BASE);if(u.origin!==BASE)return'';const m=u.pathname.match(/^\/tournament\/([^/]+)\/draw\/(\d+)\/?$/i);if(m&&m[1].toUpperCase()===id.toUpperCase())return String(+m[2]);if(/^\/sport\/draw(?:\.aspx)?$/i.test(u.pathname)&&u.searchParams.get('id')?.toUpperCase()===id.toUpperCase()&&/^\d+$/.test(u.searchParams.get('draw')||''))return String(+u.searchParams.get('draw'));return'';}catch{return'';}
}

export function isExcludedTeam(tournament){
 return tournament.teamCompetition===true||String(tournament.eventType||'').toLowerCase()==='team'||/\b(?:winter|summer)\s+cups\b|\blampo\s+trophy\b|\bteam championships?\b|\bjunior davis cup\b|\bjunior billie jean king cup\b/i.test(tournament.tournamentName||'');
}
// OOP prints mixed blocks such as [4, QA] and [3, DA]. QA/DA are not Q.
export function oopMarkers(value){
 return [...text(value).matchAll(/[\[(]([^\[\]()]+)[\])]/g)].flatMap(match=>match[1].split(/[,;]/).map(v=>v.trim().toUpperCase())).filter(v=>/^(?:[1-9]\d?|Q|LL|WC)$/.test(v));
}
function stripOopCodes(value){
 return text(value).replace(/\s*[\[(]([^\[\]()]+)[\])]/g,(whole,body)=>{const tokens=body.split(/[,;]/).map(v=>v.trim().toUpperCase());return tokens.length&&tokens.every(v=>/^(?:[1-9]\d?|Q|LL|WC|DA|QA|SE|JE|SA|ALT)$/.test(v))?'':whole;}).trim();
}

export function parseDesignationLink(link) {
  const open = link.slice(0, link.indexOf('>') + 1);
  const nameHtml = link.match(/<span\b[^>]*class=["'][^"']*nav-link__value[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] || link;
  const visible = text(link), markers = oopMarkers(link);
  const seedAttr = attr(open, 'data-seed') || attr(open, 'data-seeding');
  const entryAttr = (attr(open, 'data-entry-type') || attr(open, 'data-entry')).toUpperCase();
  const seeds = [...new Set([...markers.filter(m => /^\d+$/.test(m)), ...(/^\d{1,2}$/.test(seedAttr) ? [seedAttr] : [])].map(Number))];
  const types = [...new Set([...markers.filter(m => /^(Q|LL|WC)$/.test(m)), ...(/^(Q|LL|WC)$/.test(entryAttr) ? [entryAttr] : [])])];
  const href = attr(open, 'href');
  let id = attr(open, 'data-player-id');
  if (!id && href) {try { id = new URL(href, BASE).searchParams.get('player') || ''; } catch {}}
  const name = stripOopCodes(nameHtml);
  return {id, name, nationality:attr(open, 'data-nationality-id'), seed:seeds[0] || null, entryType:types[0] || '', conflict:seeds.length > 1 || types.length > 1, sourceText:visible};
}


export function tournamentQueue(catalog,today,previous={}, {mode='continuous',shard=0,total=16}={}){
 return Object.values(catalog).filter(t=>!isExcludedTeam(t)&&/^\d{4}-\d{2}-\d{2}$/.test(t.endDate||'')&&t.endDate>=CUTOFF).sort((a,b)=>a.competitionId.localeCompare(b.competitionId)).filter(t=>parseInt(hash(t.competitionId.toUpperCase()).slice(0,8),16)%total===shard).filter(t=>{const old=previous[t.competitionId];return mode==='backfill'||t.endDate>=today||old?.version!==VERSION||!old?.throughDate||(old.throughDate<today&&t.endDate>old.throughDate)||old?.sourcePolicy!==SOURCE_POLICY||old?.status!=='captured'||old?.reconciliation?.status!=='verified';}).sort((a,b)=>Number([2,3].includes(previous[b.competitionId]?.version)&&previous[b.competitionId]?.status==='captured'&&b.endDate<today)-Number([2,3].includes(previous[a.competitionId]?.version)&&previous[a.competitionId]?.status==='captured'&&a.endDate<today)||String(previous[a.competitionId]?.checkedAt||'').localeCompare(String(previous[b.competitionId]?.checkedAt||''))||a.competitionId.localeCompare(b.competitionId));
}
// Draw URLs label the OOP card's scope. They are never downloaded.
export function parseOopDesignationCard(card){
 const issues=[],players=[],source=card.evidenceHtml;
 const rows=[...source.matchAll(/<div\b[^>]*class=["'](?:[^"']*\s)?match__row(?=\s|["'])[^"']*["'][^>]*>/gi)];
 const allLinks=[...source.matchAll(/<a\b[^>]*data-player-id=["'][^"']+["'][^>]*>[\s\S]*?<\/a>/gi)];
 if(rows.length<2)issues.push({reason:'oop_team_rows_unverified'});
 const seen=new Set();let scopedMarkers=0;
 for(let index=0;index<rows.length;index++){
  const row=source.slice(rows[index].index,rows[index+1]?.index||source.length).split(/<div\b[^>]*class=["'][^"']*match__(?:result|footer|btn)/i)[0];
  const links=[...row.matchAll(/<a\b[^>]*data-player-id=["'][^"']+["'][^>]*>[\s\S]*?<\/a>/gi)],members=links.map(link=>parseDesignationLink(link[0]));
  const markers=oopMarkers(row);scopedMarkers+=markers.length;
  const seedAttr=Number(attr(rows[index][0],'data-seed')||attr(rows[index][0],'data-seeding'));
  const entryAttr=(attr(rows[index][0],'data-entry-type')||attr(rows[index][0],'data-entry')).toUpperCase();
  const seeds=[...new Set([...markers.filter(v=>/^\d+$/.test(v)).map(Number),...members.map(p=>p.seed).filter(Boolean),...(seedAttr>0?[seedAttr]:[])])];
  const types=[...new Set([...markers.filter(v=>/^(Q|LL|WC)$/.test(v)),...members.map(p=>p.entryType).filter(Boolean),...(/^(Q|LL|WC)$/.test(entryAttr)?[entryAttr]:[])])];
  const shared=/^[BG]D\d{2}/i.test(card.event)||members.length===1;
  if(shared&&(seeds.length>1||types.length>1))issues.push({reason:'oop_team_designation_conflict',row:index});
  if(members.length>2)issues.push({reason:'oop_team_shape_unverified',row:index});
  for(const [i,p] of members.entries()){
   if(!p.id||!p.name||p.conflict||seen.has(p.id))issues.push({reason:'oop_participant_conflict',playerId:p.id});seen.add(p.id);
   players.push({...p,seed:p.seed||(shared?seeds[0]:null)||null,entryType:p.entryType||(shared?types[0]:'')||'',teamIndex:index,evidenceHtml:links[i][0],teamEvidenceHtml:row});
  }
 }
 const markerCount=oopMarkers(source).length;
 if(markerCount>scopedMarkers)issues.push({reason:'oop_marker_scope_unverified'});
 if(allLinks.length!==players.length)issues.push({reason:'oop_participant_rows_not_fully_parsed',links:allLinks.length,parsed:players.length});
 const drawId=oopDrawId(card.drawUrl,card.competitionId);if(!drawId||!card.event)issues.push({reason:'oop_draw_scope_missing'});
 return {competitionId:card.competitionId,date:card.date,drawId,event:card.event,round:card.round,sourceUrl:card.sourceUrl,sourceHash:card.sourceHash,sourceHtml:source,players,issues};
}
export function parseOopDesignations(html,competitionId,date,sourceUrl){
 const inventory=inventoryOopPage(html,competitionId,date),cards=inventory.cards.map(parseOopDesignationCard),issues=cards.flatMap(c=>c.issues.map(i=>({...i,cardHash:c.sourceHash})));
 if(!cards.length&&!inventory.explicitEmpty)issues.push({reason:'oop_page_layout_or_empty_state_unverified'});
 if(/Load more|<form\b[^>]*action=["'][^"']*(?:GetMatchesContent|pageNum=)/i.test(html))issues.push({reason:'oop_pagination_unverified'});
 return {date,sourceUrl,sourceHash:hash(html),sourceHtml:html,explicitEmpty:inventory.explicitEmpty,cards,issues};
}
export async function acquireTournamentDesignations(tournament,get,today,{throughDate=''}={}){
 const competitionId=tournament.competitionId,documents=[],pages=[],issues=[];
 const read=async url=>{
  const u=new URL(url),expected=`/tournament/${competitionId}/matches`;
  if(u.origin!==BASE||!(u.pathname.toLowerCase()===expected.toLowerCase()||new RegExp('^'+expected+'/20\\d{6}$','i').test(u.pathname))||u.search)throw Error('non_oop_source_forbidden');
  const html=await get(u.href);if(/name=["']CookiePurposes|Verify you are human|404\s*-\s*Page not found/i.test(html))throw Error('official_oop_unavailable');
  documents.push({url:u.href,sha256:hash(html),html});return html;
 };
 const listingUrl=`${BASE}/tournament/${competitionId}/matches`,listing=await read(listingUrl);
 const publishedDates=tennisEuropeOopDates(listing),expectedDates=publishedDates.filter(date=>date>=CUTOFF.replaceAll('-','')&&(!throughDate||date<=throughDate.replaceAll('-','')));
 const result={version:VERSION,sourcePolicy:SOURCE_POLICY,competitionId,tournamentName:tournament.tournamentName,startDate:tournament.startDate,endDate:tournament.endDate,checkedAt:new Date().toISOString(),throughDate:throughDate||null,publishedDates,expectedDates,pages,documents,issues};
 if(!expectedDates.length){if(throughDate&&publishedDates.length&&publishedDates.every(date=>date>throughDate.replaceAll('-','')))return {...result,status:'not_published_through_target'};if(/\bNo matches found\b/i.test(text(listing))&&tournament.startDate>today)return {...result,status:'awaiting_publication'};issues.push({reason:'oop_date_inventory_unverified',publishedDates});return {...result,status:'incomplete'};}
 for(const date of expectedDates){const url=`${listingUrl}/${date}`;try{const html=await read(url),page=parseOopDesignations(html,competitionId,date,url);pages.push(page);issues.push(...page.issues.map(i=>({...i,date})));}catch(error){issues.push({reason:'oop_day_acquisition_failed',date,error:String(error.message)});}}
 return {...result,status:issues.length||pages.length!==expectedDates.length?'incomplete':'captured'};
}
