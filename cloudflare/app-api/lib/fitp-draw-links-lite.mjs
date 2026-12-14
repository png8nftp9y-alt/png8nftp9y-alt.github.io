// Persist only official links and selected-player associations, never participant lists.
const GUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i,card=v=>/^\d{6,12}$/.test(String(v||''));
export const FITP_LINKS_LITE_STATE='fitp/draw-links-lite/v1/state.json';
export function fitpLinksLiteKey(value){const id=String(value||'').trim().toUpperCase();if(!GUID.test(id))throw Object.assign(Error('invalid_fitp_competition_id'),{status:400});return 'fitp/draw-links-lite/v1/'+id+'.json';}
export function validateFitpLinksLite(doc,id){
 fitpLinksLiteKey(id);
 if(doc?.version!==1||doc.competitionId!==id.toUpperCase()||!Number.isFinite(Date.parse(doc.checkedAt))||typeof doc.complete!=='boolean'||!Array.isArray(doc.draws)||doc.draws.length>256)throw Error('fitp_links_lite_invalid');
 const seen=new Set();
 for(const row of doc.draws){let u;try{u=new URL(row.url)}catch{throw Error('fitp_links_lite_invalid_url')}
  if(u.origin!=='https://www.fitp.it'||u.pathname!=='/Tornei/Areas/Federtennis/Scripts/Puc/Tabellone_v3'||!/^\d+$/.test(u.searchParams.get('tournamentId'))||!GUID.test(u.searchParams.get('phaseId')||'')||u.searchParams.size!==2||u.hash||u.username||u.password||seen.has(row.url)||!Array.isArray(row.playerCards)||!row.playerCards.length||row.playerCards.some(c=>!card(c))||['label','category','categoryCode','phase'].some(k=>typeof row[k]!=='string'||row[k].length>500))throw Error('fitp_links_lite_invalid_row');
  if(Object.keys(row).some(k=>!['url','label','category','categoryCode','phase','playerCards'].includes(k)))throw Error('fitp_links_lite_extra_fields');seen.add(row.url);
 }
 if(Object.keys(doc).some(k=>!['version','competitionId','checkedAt','complete','draws'].includes(k)))throw Error('fitp_links_lite_extra_fields');
 return doc;
}
export async function readFitpLinksLite(archive,id,{withParticipants=false}={}){
 const key=fitpLinksLiteKey(id);id=String(id).trim().toUpperCase();if(!archive?.get)throw Error('fitp_links_lite_unavailable');
 const object=await archive.get(key);if(!object)throw Error('fitp_links_lite_missing');if(object.size>1024*1024)throw Error('fitp_links_lite_too_large');
 const doc=validateFitpLinksLite(await object.json(),id);
 return{competitionId:id,checkedAt:doc.checkedAt,participantsComplete:withParticipants&&doc.complete,draws:doc.draws};
}
const nameKey=v=>String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim().split(/\s+/).sort().join(' ');
export function compactFitpLinks(result,players,previous,ambiguityPlayers=players){
 const old=new Map((previous?.draws||[]).map(r=>[r.url,r])),byCard=new Map();
 for(const p of players){if(!card(p.membershipCard)||!p.name)continue;const c=String(p.membershipCard),names=byCard.get(c)||new Set();for(const n of [p.name,...(p.aliases||[])])if(nameKey(n))names.add(nameKey(n));byCard.set(c,names);}
 const retainedCards=new Set(ambiguityPlayers.map(p=>String(p.membershipCard)));
 const ambiguousNames=new Map();for(const p of ambiguityPlayers)for(const n of [p.name,...(p.aliases||[])]){const k=nameKey(n),set=ambiguousNames.get(k)||new Set();set.add(String(p.membershipCard));ambiguousNames.set(k,set);}
 const draws=[];
 for(const row of result.draws){
  let cards=[...(old.get(row.url)?.playerCards||[]),...(row.evidenceVerified?row.playerCards||[]:[])].filter(c=>retainedCards.has(c));
  if(row.participantsLoaded===true)for(const [c,names] of byCard){if((row.participants||[]).some(p=>{
   if(p.membershipCard&&p.membershipCardComparable!==false)return String(p.membershipCard)===c;
   const n=nameKey(p.name);return !p.nameAmbiguous&&n.split(' ').length>=2&&names.has(n)&&ambiguousNames.get(n)?.size===1;
  }))cards.push(c);}
  if(cards.length)draws.push({url:row.url,label:row.label,category:row.category,categoryCode:row.categoryCode,phase:row.phase,playerCards:[...new Set(cards)].sort()});
 }
 // Previously verified links remain reusable even if the latest catalogue omits a phase.
 for(const row of previous?.draws||[])if(!draws.some(current=>current.url===row.url)){
  const playerCards=row.playerCards.filter(c=>retainedCards.has(c));if(playerCards.length)draws.push({...row,playerCards});
 }
 return validateFitpLinksLite({version:1,competitionId:result.competitionId,checkedAt:result.checkedAt,complete:result.participantsComplete===true,draws},result.competitionId);
}
