import {resolveOopCard,oopUserResolution} from './tennis-europe-oop-user-resolutions.mjs';
import {officialRetirement} from './tennis-europe-retirement.mjs';
import {createHash} from 'node:crypto';
import {tennisEuropeParticipant} from './tennis-europe-metadata.mjs';
import {drawMatchKey} from './tennis-europe-draw-walkovers.mjs';
const clean=s=>String(s||'').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const ids=m=>(m.players||[]).map(p=>String(p.id)).sort().join('|');
const key=m=>drawMatchKey(m)+'~'+ids(m);
const score=s=>String(s||'').replace(/\s+/g,' ').trim();
const sameScore=(a,b)=>score(a)===score(b)||score(a).replace(/(\d+)-(\d+)/g,'$2-$1')===score(b);
// Independent card inventory: never uses parsePage's output to discover source cards.
export function inventoryOopPage(html,competitionId,date){
 const source=String(html||''),cards=[];
 const starts=[...source.matchAll(/<div\b[^>]*\sclass\s*=\s*(["'])([^"']*)\1[^>]*>/gi)]
  .filter(([, ,classes])=>classes.split(/\s+/).includes('match--list'))
  .map(tag=>tag.index);
 for(let i=0;i<starts.length;i++){
  const block=source.slice(starts[i],starts[i+1]||source.length),players=[...new Map([...block.matchAll(/<a\b[^>]*data-player-id=["'][^"']+["'][^>]*>[\s\S]*?<\/a>/gi)].map(x=>tennisEuropeParticipant(x[0])).filter(p=>p.id&&p.name).map(p=>[p.id,p])).values()];
  const event=clean(block.match(/<a\b[^>]*href=["'][^"']*draw[^"']*["'][^>]*>[\s\S]*?<span\b[^>]*class=["'][^"']*nav-link__value[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1]),round=clean(block.match(/<span\b[^>]*title=["']([^"']+)["'][^>]*class=["'][^"']*nav-link/i)?.[1]);
  const sets=[...block.matchAll(/<ul\b[^>]*class=["'][^"']*\bpoints\b[^"']*["'][^>]*>([\s\S]*?)<\/ul>/gi)].map(s=>[...s[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map(x=>clean(x[1])).filter(Boolean).join('-')).filter(Boolean),walkover=/\bWalkover\b|\bW\/O\b/i.test(clean(block));
  let drawUrl='';try{const href=block.match(/<a\b[^>]*href=["']([^"']*draw[^"']*)["']/i)?.[1]||'';const u=new URL(href.replace(/&amp;/g,'&'),'https://te.tournamentsoftware.com');if(href&&u.origin==='https://te.tournamentsoftware.com')drawUrl=u.href;}catch{}
  const rows=[...block.matchAll(/<div\b[^>]*class=["'](?:[^"']*\s)?match__row(?=\s|["'])[^"']*["'][^>]*>/gi)],winnerIds=[];
  for(let r=0;r<rows.length;r++)if(/\bhas-won\b/.test(rows[r][0]))for(const a of block.slice(rows[r].index,rows[r+1]?.index||block.length).matchAll(/<a\b[^>]*data-player-id=["']([^"']+)["']/gi))winnerIds.push(a[1]);
  const groupHeaders=[...source.slice(0,starts[i]).matchAll(/<h5\b[^>]*class=["'][^"']*\bmatch-group__header\b[^"']*["'][^>]*>([\s\S]*?)<\/h5>/gi)],groupLabel=clean(groupHeaders.at(-1)?.[1]||'');
  cards.push(resolveOopCard({scheduleStatus:/^Not\s+scheduled$/i.test(groupLabel)?'official_not_scheduled':'',...officialRetirement(block,`https://te.tournamentsoftware.com/tournament/${competitionId}/matches/${date}`),competitionId,date,event,round,players,drawUrl,score:walkover?'W/O':sets.join(' '),winnerIds:[...new Set(winnerIds)],bye:/\bBye\b/i.test(clean(block))&&players.length<=1,sourceUrl:`https://te.tournamentsoftware.com/tournament/${competitionId}/matches/${date}`,sourceHash:createHash('sha256').update(block).digest('hex'),evidenceHtml:block}));
 }
 return {competitionId,date,sourceHash:createHash('sha256').update(source).digest('hex'),explicitEmpty:/\bNo matches found\b/i.test(clean(source)),cards};
}
// An unassigned slot has two empty participant rows and no result.
function emptyParticipantRows(html){
 const body=String(html||'').match(/<div class="match__row-wrapper">([\s\S]*?)<div class="match__footer">/i)?.[1];
 const row='<div class="match__row\\s*">\\s*<div class="match__row-title">\\s*</div>\\s*</div>\\s*';
 return !!body&&new RegExp('^\\s*(?:'+row+'){2}</div>\\s*<div class="match__result">\\s*</div>\\s*</div>\\s*$','i').test(body);
}
// Native playoff rows can name a group placing instead of an identified player.
// Recognize only two explicit, distinct group references and an empty result.
function pendingGroupQualifiers(html){
 const source=String(html||''),body=source.match(/<div class="match__row-wrapper">([\s\S]*?)<div class="match__result">/i)?.[1];
 if(!body||/data-player-id|\bhas-won\b/i.test(body)||!/<div class="match__result">\s*<\/div>/i.test(source))return null;
 const starts=[...body.matchAll(/<div class="match__row\s*">/gi)];
 if(starts.length!==2)return null;
 const qualifiers=starts.map((row,i)=>{
  const fragment=body.slice(row.index,starts[i+1]?.index);
  if(!/<div class="match__row-title">/i.test(fragment)||/<a\b/i.test(fragment))return null;
  const label=clean(fragment),match=label.match(/^Group\s+([A-Z]|[1-9]\d?)\s*#\s*([1-9]\d?)$/i);
  return match?{group:match[1].toUpperCase(),position:Number(match[2]),label}:null;
 });
 return qualifiers.every(Boolean)&&qualifiers[0].group!==qualifiers[1].group?qualifiers:null;
}
// A published doubles slot can have one complete team and an explicitly empty opponent row.
function doublesAwaitingOpponent(html, players) {
 const body=String(html||'').match(/<div class="match__row-wrapper">([\s\S]*?)<div class="match__result">/i)?.[1]||'';
 const starts=[...body.matchAll(/<div class="match__row\s*">/gi)];
 if(starts.length!==2)return false;
 const rows=starts.map((row,i)=>body.slice(row.index,starts[i+1]?.index));
 const empty=rows.findIndex(row=>/^<div class="match__row\s*">\s*<div class="match__row-title">\s*<\/div>\s*<\/div>(?:\s*<\/div>)?\s*$/i.test(row));
 if(empty<0)return false;
 const native=[...rows[1-empty].matchAll(/<a\b[^>]*data-player-id=["']([^"']+)["']/gi)].map(row=>row[1]).sort();
 return new Set(native).size===2&&native.join('|')===ids({players});
}
// The catalogue can include qualifying days before the main-draw schedule.
// Accept only the unfiltered native matches page for this tournament and a
// strictly future selected day within its bounds. This never certifies an OOP.
function futureEmptySchedule(tournament,html,asOf){
 if(!iso(asOf)||!/\bNo matches found\b/i.test(clean(html))||inventoryOopPage(html,tournament.competitionId,'').cards.length)return null;
 const configs=[...String(html).matchAll(/visualreality\.app\.tournament\.matches\.init\((\{[^\r\n]*\})\);/g)];
 if(configs.length!==1)return null;
 let config;try{config=JSON.parse(configs[0][1]);}catch{return null;}
 const params=config.postParamObject||{},id=String(tournament.competitionId||''),day=iso(params.date),start=iso(tournament.startDate),end=iso(tournament.endDate);
 if(!id||String(params.code).toUpperCase()!==id.toUpperCase()||String(config.requestUrl).toUpperCase()!==`/tournament/${id}/Matches/DoSearch`.toUpperCase()||params.location!==''||!day||!start||!end||day<=asOf||day<start||day>end||matchesQuery(params))return null;
 return {date:day,sourceUrl:`https://te.tournamentsoftware.com/tournament/${id}/matches`,sourceHash:createHash('sha256').update(String(html)).digest('hex')};
}
function matchesQuery(params){return Object.entries(params).some(([name,value])=>/query|filter|search/i.test(name)&&String(value||'').trim());}
export function auditOopCompleteness({tournament,pages,matches,listingHtml='',asOf=''}){
 const index=new Map();for(const match of matches){const k=key(match),list=index.get(k)||[];list.push(match);index.set(k,list);}
 const issues=[],days=[],resolutions=[];
 if(!pages.length&&asOf&&String(tournament.startDate).slice(0,10)>asOf&&/\bNo matches found\b/i.test(clean(listingHtml)))return {version:1,status:'not_published',competitionId:tournament.competitionId,days:[],issues:[],reason:'future_tournament_official_empty_listing'};
 if(!pages.length&&!matches.length){const evidence=futureEmptySchedule(tournament,listingHtml,asOf);if(evidence)return {version:1,status:'not_published',competitionId:tournament.competitionId,days:[],issues:[],reason:'official_future_schedule_empty_listing',evidence};}
 if(!pages.length)issues.push({reason:'no_verified_oop_days',competitionId:tournament.competitionId});
 for(const page of pages){let byes=0,covered=0,pendingOpponents=0,pendingFinals=0;
  if(!page.cards.length&&!page.explicitEmpty)issues.push({reason:'unrecognized_or_unavailable_oop_page',date:page.date,sourceHash:page.sourceHash});
  for(const card of page.cards){if(card.bye){byes++;continue;}
   const resolution=oopUserResolution(card);if(resolution?.kind==='walkover'){resolutions.push({kind:'walkover_without_identified_opponent',date:card.date,event:card.event,round:card.round,player:card.players[0],score:'W/O',sourceUrl:card.sourceUrl,sourceHash:card.sourceHash,confirmedBy:resolution.confirmedBy,confirmedOn:resolution.confirmedOn});continue;}
   const size=/^[BG]D\d{2}\b/i.test(card.event)?4:/^[BG]S\d{2}\b/i.test(card.event)?2:0;
   // Native Not scheduled cards identify a pairing, not a dated OOP slot.
   // Preserve the evidence explicitly; never fabricate court, time or match order.
   if(card.scheduleStatus==='official_not_scheduled'&&size&&card.players.length===size&&new Set(card.players.map(p=>String(p.id))).size===size&&card.players.every(p=>p.id&&p.name)&&card.round&&card.drawUrl&&!card.score&&!card.winnerIds.length&&!card.retired&&iso(asOf)&&iso(card.date)>=iso(asOf)){
    resolutions.push({kind:'official_pairing_not_scheduled',schedulePending:true,date:card.date,dateSource:'official_listing_day_not_playing_date',event:card.event,round:card.round,players:card.players,drawUrl:card.drawUrl,sourceUrl:card.sourceUrl,sourceHash:card.sourceHash});continue;
   }
   // A future/current scheduled slot may legitimately await its opponent.
   // Require the exact acquired slot, not merely an empty side in the source.
   if(size===2&&card.players.length===1&&card.round&&!card.score&&!card.winnerIds.length&&!card.retired&&iso(asOf)&&iso(card.date)>=iso(asOf)){
    const acquired=(index.get(key(card))||[]).some(m=>m.opponentPending===true&&m.status==='scheduled'&&!m.score&&!m.winnerPlayerIds?.length&&iso(m.date)===iso(card.date)&&m.sourceUrl===card.sourceUrl&&m.court&&Number.isInteger(m.courtMatchNumber)&&m.courtMatchNumber>0&&m.courtMatchNumberSource==='official_schedule_subheader');
    if(acquired){covered++;pendingOpponents++;continue;}
   }

   // Preserve the official group references without inventing native players.
   if([2,4].includes(size)&&card.round&&card.drawUrl&&card.players.length===0&&!card.score&&!card.winnerIds.length&&!card.retired&&iso(asOf)&&iso(card.date)>=iso(asOf)){
    const qualifiers=pendingGroupQualifiers(card.evidenceHtml);
    if(qualifiers){resolutions.push({kind:'future_round_robin_qualifiers_pending',participantsPending:true,qualifiers,date:card.date,event:card.event,round:card.round,drawUrl:card.drawUrl,sourceUrl:card.sourceUrl,sourceHash:card.sourceHash});continue;}
   }
   // Current or future singles/doubles slots may await both players/teams.
   // Accept only two explicitly empty native rows, without result or winner.
   if([2,4].includes(size)&&card.round&&card.drawUrl&&card.players.length===0&&!card.score&&!card.winnerIds.length&&!card.retired&&iso(asOf)&&iso(card.date)>=iso(asOf)&&emptyParticipantRows(card.evidenceHtml)){
    resolutions.push({kind:size===4?'doubles_awaiting_both_teams':'future_singles_awaiting_both_players',date:card.date,event:card.event,round:card.round,sourceUrl:card.sourceUrl,sourceHash:card.sourceHash});continue;
   }

   if(size===4&&card.round&&card.drawUrl&&card.players.length===2&&!card.score&&!card.winnerIds.length&&!card.retired&&iso(asOf)&&iso(card.date)>=iso(asOf)&&doublesAwaitingOpponent(card.evidenceHtml,card.players)){
    pendingOpponents++;
    resolutions.push({kind:'doubles_awaiting_opponent_team',date:card.date,event:card.event,round:card.round,sourceUrl:card.sourceUrl,sourceHash:card.sourceHash});continue;
   }
   // Future doubles finals can be published as two explicitly empty teams.
   const emptyTeams=/<div class="match__row-wrapper">\s*(?:<div class="match__row\s*">\s*<div class="match__row-title">\s*<\/div>\s*<\/div>\s*){2}<\/div>/i;
   if(size===4&&card.round==='Final'&&card.drawUrl&&card.players.length===0&&!card.score&&!card.winnerIds.length&&!card.retired&&iso(asOf)&&iso(card.date)>iso(asOf)&&emptyTeams.test(card.evidenceHtml||'')){
    resolutions.push({kind:'future_final_awaiting_both_teams',date:card.date,event:card.event,round:card.round,sourceUrl:card.sourceUrl,sourceHash:card.sourceHash});continue;
   }
   let reason='';
   if(!size||!card.round)reason='unsupported_oop_card';
   else if(size===4&&/^final$/i.test(card.round)&&card.drawUrl&&card.players.length===0&&!card.score&&!card.winnerIds.length&&!card.retired&&emptyParticipantRows(card.evidenceHtml)){pendingFinals++;continue;}
   else if(card.players.length!==size)reason='incomplete_native_participants';
   else {
    const candidates=index.get(key(card))||[];
    if(!candidates.length)reason='official_card_not_acquired';
    else if(card.score&&!candidates.some(m=>sameScore(m.score,card.score)))reason='official_score_not_acquired';
    else if(card.winnerIds.length&&!candidates.some(m=>m.status==='completed'&&[...(m.winnerPlayerIds||[])].map(String).sort().join('|')===[...card.winnerIds].sort().join('|')))reason='official_winner_not_acquired';
    else covered++;
   }
   if(reason)issues.push({reason,...card});
  }
  days.push({date:page.date,sourceHash:page.sourceHash,cards:page.cards.length,byes,covered,pendingOpponents,pendingFinals,explicitEmpty:page.explicitEmpty});
 }
 return {version:1,status:issues.length?'incomplete':'complete',resolutions,scope:'Every discovered official OOP card, including Not scheduled; not a universal draw/catalogue certification',competitionId:tournament.competitionId,days,issues};
}
export function requireOopCompleteness(args){const report=auditOopCompleteness(args);if(!['complete','not_published'].includes(report.status)){const error=new Error(`OOP completeness unresolved: ${report.competitionId}: ${report.issues.length} issue(s)`);error.oopCompleteness=report;throw error;}return report;}
const iso=value=>{const v=String(value||'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');return /^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v?v:'';};
export function isVerifiedOopResult(m){
 if(m?.sourceKind!=='official_oop_result'||m.dateSource!=='official_oop_unique_day_listing'||m.status!=='completed'||!iso(m.date)||!m.score||![2,4].includes(m.players?.length)||m.teams?.length!==2||![0,1].includes(m.winnerTeamIndex)||!Array.isArray(m.sourceDays)||m.sourceDays.length!==1||iso(m.sourceDays[0])!==iso(m.date)||!/^[a-f0-9]{64}$/.test(m.sourceHash||''))return false;
 const all=m.teams.flat().map(String),native=m.players.map(p=>String(p.id)),winning=m.teams[m.winnerTeamIndex].map(String).sort().join('|');
 try{const u=new URL(m.sourceUrl);if(u.origin!=='https://te.tournamentsoftware.com'||u.pathname.toUpperCase()!==`/tournament/${m.competitionId}/matches/${m.sourceDays[0]}`.toUpperCase())return false;}catch{return false;}
 return new Set(native).size===native.length&&all.length===native.length&&all.every(x=>native.includes(x))&&winning===(m.winnerPlayerIds||[]).map(String).sort().join('|')&&(!iso(m.tournamentStartDate)||iso(m.date)>=iso(m.tournamentStartDate))&&(!iso(m.tournamentEndDate)||iso(m.date)<=iso(m.tournamentEndDate));
}
// The day listing is date evidence only when unique across ALL fetched days.
// Existing scheduled records always take precedence (e.g. Team Montage duplicates).
// Ambiguous dates/identity/results remain in audit issues; no schedule is invented.
export function recoverOopResults({tournament,pages,matches}){
 const existing=new Set(matches.map(key)),groups=new Map(),added=[];
 for(const page of pages)for(const card of page.cards){if(card.bye)continue;const k=key(card),list=groups.get(k)||[];list.push(card);groups.set(k,list);}
 for(const [k,cards] of groups){
  if(existing.has(k))continue;
  const first=cards[0],size=/^[BG]D\d{2}\b/i.test(first.event)?4:/^[BG]S\d{2}\b/i.test(first.event)?2:0,days=[...new Set(cards.map(c=>c.date))];
  if(!size||first.players.length!==size||!first.round||!first.score||days.length!==1||!first.winnerIds.length||cards.some(c=>!sameScore(first.score,c.score)||c.winnerIds.slice().sort().join('|')!==first.winnerIds.slice().sort().join('|')))continue;
  const teams=[first.players.slice(0,size/2).map(p=>String(p.id)),first.players.slice(size/2).map(p=>String(p.id))],winner=teams.findIndex(team=>team.slice().sort().join('|')===first.winnerIds.slice().sort().join('|'));
  const m={...(first.userResolution?{userResolution:first.userResolution}:{}),...Object.fromEntries(Object.entries(first).filter(([k])=>/^retir/i.test(k))),id:['te-result',tournament.competitionId,first.event,first.round,ids(first)].join('|'),competitionId:tournament.competitionId,date:iso(first.date),drawUrl:first.drawUrl,event:first.event,round:first.round,players:first.players,teams,winnerTeamIndex:winner,winnerPlayerIds:first.winnerIds,winnerPlayerId:size===2?first.winnerIds[0]:'',score:first.score,status:'completed',sourceKind:'official_oop_result',dateSource:'official_oop_unique_day_listing',sourceUrl:first.sourceUrl,sourceHash:first.sourceHash,sourceDays:days,tournamentStartDate:tournament.startDate,tournamentEndDate:tournament.endDate,time:'',court:'',courtMatchNumber:null,courtMatchNumberSource:'',notBefore:false,afterRest:false,followedBy:false,scheduleQualifier:''};
  if(isVerifiedOopResult(m)){matches.push(m);added.push(m);existing.add(k);}
 }
 return added;
}
export {unexplainedOopRemovals} from './tennis-europe-oop-removals.mjs';
