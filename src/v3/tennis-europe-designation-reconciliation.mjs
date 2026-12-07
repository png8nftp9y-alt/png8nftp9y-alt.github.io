import {createHash} from 'node:crypto';
import {inventoryOopPage} from './tennis-europe-oop-completeness.mjs';
import {tennisEuropeOopDates} from './tennis-europe-source-discovery.mjs';
import {CUTOFF,VERSION,SOURCE_POLICY,oopDrawId,isExcludedTeam} from './tennis-europe-designation-archive.mjs';
const BASE='https://te.tournamentsoftware.com',hash=s=>createHash('sha256').update(s).digest('hex');
const clean=s=>String(s||'').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const attribute=(s,k)=>s.match(new RegExp('(?:^|\\s)'+k+'=["\\\']([^"\\\']*)','i'))?.[1]||'';
// Reconstruct expected fields from original OOP rows, never from saved annotations.
function sourcePlayers(html,event,issues){
 const result=[],rows=[...html.matchAll(/<div\b[^>]*class=["'](?:[^"']*\s)?match__row(?=\s|["'])[^"']*["'][^>]*>/gi)];
 const markers=s=>{const values=[];for(const group of clean(s).matchAll(/\[([^\]]+)\]|\(([^)]+)\)/g))for(const token of (group[1]||group[2]).split(/\s*[,;]\s*/)){const value=token.trim().toUpperCase();if(/^[1-9]\d?$/.test(value)||['Q','LL','WC'].includes(value))values.push(value);}return values;};
 for(let team=0;team<rows.length;team++){
  const row=html.slice(rows[team].index,rows[team+1]?.index||html.length).split(/<div\b[^>]*class=["'][^"']*match__(?:result|footer|btn)/i)[0];
  const links=[...row.matchAll(/<a\b[^>]*data-player-id=["'][^"']+["'][^>]*>[\s\S]*?<\/a>/gi)];
  const parsed=links.map(link=>{const tag=link[0].slice(0,link[0].indexOf('>')+1),values=markers(link[0]),seed=Number(attribute(tag,'data-seed')||attribute(tag,'data-seeding')),type=(attribute(tag,'data-entry-type')||attribute(tag,'data-entry')).toUpperCase();const seeds=new Set([...values.filter(v=>/^\d+$/.test(v)).map(Number),...(seed>0?[seed]:[])]),types=new Set([...values.filter(v=>/^(Q|LL|WC)$/.test(v)),...(/^(Q|LL|WC)$/.test(type)?[type]:[])]);if(seeds.size>1||types.size>1)issues.push({reason:'oop_source_player_markers_conflict'});return {id:attribute(tag,'data-player-id'),seed:[...seeds][0]||null,entryType:[...types][0]||''};});
  const seed=Number(attribute(rows[team][0],'data-seed')||attribute(rows[team][0],'data-seeding')),type=(attribute(rows[team][0],'data-entry-type')||attribute(rows[team][0],'data-entry')).toUpperCase();
  const seedSet=new Set([...markers(row).filter(v=>/^\d+$/.test(v)).map(Number),...parsed.map(p=>p.seed).filter(Boolean),...(seed>0?[seed]:[])]),typeSet=new Set([...markers(row).filter(v=>/^(Q|LL|WC)$/.test(v)),...parsed.map(p=>p.entryType).filter(Boolean),...(/^(Q|LL|WC)$/.test(type)?[type]:[])]);
  const shared=/^[BG]D\d{2}/i.test(event)||parsed.length===1;
  if(shared&&(seedSet.size>1||typeSet.size>1))issues.push({reason:'oop_source_team_markers_conflict',team});
  for(const p of parsed)result.push({...p,teamIndex:team,seed:p.seed||(shared?[...seedSet][0]:null)||null,entryType:p.entryType||(shared?[...typeSet][0]:'')||''});
 }
 return result;
}
export function reconcileDesignations(snapshot){
 const issues=[],counts={oopDaysExpected:0,oopDaysStored:snapshot.pages?.length||0,oopCardsExpected:0,oopCardsStored:0,participantsExpected:0,participantsStored:0,source:{Q:0,LL:0,WC:0,seed:0},stored:{Q:0,LL:0,WC:0,seed:0}};
 const result=status=>({version:VERSION,sourcePolicy:SOURCE_POLICY,throughDate:snapshot.throughDate||null,status,counts,issues});
 if(snapshot.sourcePolicy!==SOURCE_POLICY)issues.push({reason:'non_oop_source_policy'});
 const docs=snapshot.documents||[],listingUrl=`${BASE}/tournament/${snapshot.competitionId}/matches`;
 for(const doc of docs){if(doc.sha256!==hash(doc.html||''))issues.push({reason:'oop_document_hash_mismatch',url:doc.url});if(doc.url!==listingUrl&&!new RegExp('^'+listingUrl+'/20\\d{6}$','i').test(doc.url))issues.push({reason:'non_oop_document',url:doc.url});}
 const listing=docs.find(d=>d.url===listingUrl);if(!listing)issues.push({reason:'oop_listing_missing'});
 const expectedDates=listing?tennisEuropeOopDates(listing.html).filter(d=>d>=CUTOFF.replaceAll('-','')&&(!snapshot.throughDate||d<=snapshot.throughDate.replaceAll('-',''))):[];counts.oopDaysExpected=expectedDates.length;
 if(snapshot.status==='not_published_through_target'){const dates=listing?tennisEuropeOopDates(listing.html):[];if(!snapshot.throughDate||!dates.length||dates.some(d=>d<=snapshot.throughDate.replaceAll('-','')))issues.push({reason:'oop_target_publication_state_unverified'});return result(issues.length?'incomplete':'not_published_through_target');}
 if(snapshot.status==='awaiting_publication'){if(!listing||!/\bNo matches found\b/i.test(clean(listing.html))||expectedDates.length)issues.push({reason:'oop_unpublished_state_unverified'});return result(issues.length?'incomplete':'awaiting_publication');}
 if(!expectedDates.length)issues.push({reason:'oop_date_inventory_unverified'});
 const actualDates=(snapshot.pages||[]).map(p=>p.date);if(new Set(actualDates).size!==actualDates.length)issues.push({reason:'duplicate_oop_day'});
 for(const date of actualDates)if(!expectedDates.includes(date))issues.push({reason:'oop_day_not_in_source_inventory',date});
 for(const date of expectedDates){
  const page=(snapshot.pages||[]).find(p=>p.date===date),doc=docs.find(d=>d.url===listingUrl+'/'+date);
  if(!doc){issues.push({reason:'oop_day_source_missing',date});continue;}
  const inventory=inventoryOopPage(doc.html,snapshot.competitionId,date);counts.oopCardsExpected+=inventory.cards.length;
  if(!inventory.cards.length&&!inventory.explicitEmpty)issues.push({reason:'oop_empty_source_unverified',date});
  if(!page)issues.push({reason:'oop_day_missing',date});
  else if(page.sourceHash!==doc.sha256||page.sourceHtml!==doc.html)issues.push({reason:'oop_page_source_mismatch',date});
  const cards=page?.cards||[];counts.oopCardsStored+=cards.length;const byHash=new Map(cards.map(c=>[c.sourceHash,c]));if(byHash.size!==cards.length)issues.push({reason:'duplicate_stored_oop_card',date});
  for(const card of inventory.cards){
   const stored=byHash.get(card.sourceHash),expected=sourcePlayers(card.evidenceHtml,card.event,issues);counts.participantsExpected+=expected.length;
   for(const p of expected){if(p.seed)counts.source.seed++;if(p.entryType)counts.source[p.entryType]++;}
   if(!stored){issues.push({reason:'oop_card_missing',date,cardHash:card.sourceHash});continue;}
   if(stored.sourceHtml!==card.evidenceHtml||stored.event!==card.event||stored.drawId!==oopDrawId(card.drawUrl,snapshot.competitionId)||stored.date!==date)issues.push({reason:'oop_card_scope_or_source_mismatch',date,cardHash:card.sourceHash});
   const actual=new Map(stored.players.map(p=>[p.id+'|'+p.teamIndex,p]));counts.participantsStored+=stored.players.length;
   if(actual.size!==stored.players.length)issues.push({reason:'duplicate_oop_participant',date,cardHash:card.sourceHash});
   for(const p of expected){const found=actual.get(p.id+'|'+p.teamIndex);if(!found)issues.push({reason:'oop_participant_missing',date,playerId:p.id});else if(found.seed!==p.seed||found.entryType!==p.entryType)issues.push({reason:'oop_designation_mismatch',date,playerId:p.id,expected:p,stored:{seed:found.seed,entryType:found.entryType}});}
   for(const p of stored.players){if(p.seed)counts.stored.seed++;if(p.entryType)counts.stored[p.entryType]++;if(!expected.some(e=>e.id===p.id&&e.teamIndex===p.teamIndex))issues.push({reason:'oop_participant_without_source',date,playerId:p.id});}
  }
  for(const c of cards)if(!inventory.cards.some(e=>e.sourceHash===c.sourceHash))issues.push({reason:'oop_card_without_source',date});
 }
 if(snapshot.status!=='captured'||snapshot.issues?.length)issues.push({reason:'oop_acquisition_not_complete',details:snapshot.issues||[]});
 return result(issues.length?'incomplete':'verified');
}
export function summarizeDesignations({catalog,map,reports,today,now=new Date().toISOString()}){
 const issues=[],records=new Map(),present=new Set(),pending=[],missing=[],failed=[],stale=[];
 for(const report of reports){
  if(report.version!==VERSION||report.sourcePolicy!==SOURCE_POLICY||!Number.isInteger(report.shard)||report.shard<0||report.shard>15||present.has(report.shard)){issues.push({reason:'invalid_or_duplicate_shard',shard:report.shard});continue;}
  present.add(report.shard);
  for(const [id,t] of Object.entries(report.tournaments||{})){if(records.has(id))issues.push({reason:'duplicate_tournament',competitionId:id});records.set(id,t);}
 }
 for(let shard=0;shard<16;shard++)if(!present.has(shard))issues.push({reason:'shard_report_missing',shard});
 if(map.designationInventory!==true||map.status!=='tennis_europe_sharded_tournament_map_complete'||map.coverageFrom>CUTOFF||map.coverageUntil<'2099-12-31'||map.errors?.length)issues.push({reason:'full_range_official_inventory_not_verified',coverageFrom:map.coverageFrom});
 if(!map.generatedAt||Date.parse(now)-Date.parse(map.generatedAt)>24*3600000||!Number.isFinite(Date.parse(map.generatedAt)))issues.push({reason:'official_inventory_stale_or_undated'});
 const discovered=new Map(Object.values(catalog).map(t=>[t.competitionId,t]));for(const t of map.tournaments||[])discovered.set(t.competitionId,t);
 const excludedTeams=[...discovered.values()].filter(t=>t.endDate>=CUTOFF&&isExcludedTeam(t)).map(t=>({competitionId:t.competitionId,tournamentName:t.tournamentName}));
 const expected=new Map([...discovered.values()].filter(t=>t.endDate>=CUTOFF&&!isExcludedTeam(t)).map(t=>[t.competitionId,t]));
 if(!expected.size)issues.push({reason:'empty_expected_inventory'});
 const counts={excludedTeamTournaments:excludedTeams.length,tournamentsExpected:expected.size,tournamentsVerified:0,awaitingPublication:0,notYetRead:0,incomplete:0,stale:0,source:{Q:0,LL:0,WC:0,seed:0},stored:{Q:0,LL:0,WC:0,seed:0},oopDaysExpected:0,oopDaysStored:0,oopCardsExpected:0,oopCardsStored:0,participantsExpected:0,participantsStored:0};
 for(const [id,t] of expected){
  const record=records.get(id),audit=record?.reconciliation;
  if(!record){missing.push(id);continue;}
  if(t.endDate>=today&&(!Number.isFinite(Date.parse(record.checkedAt))||Date.parse(now)-Date.parse(record.checkedAt)>24*3600000)){stale.push(id);continue;}
  if(record.sourcePolicy===SOURCE_POLICY&&record.throughDate===today&&['awaiting_publication','not_published_through_target'].includes(record.status)&&audit?.status===record.status&&audit.version===VERSION&&!audit.issues?.length&&(record.status==='not_published_through_target'||t.startDate>today)){pending.push(id);continue;}
  if(!record.throughDate||(record.throughDate<today&&t.endDate>record.throughDate)||record.sourcePolicy!==SOURCE_POLICY||audit?.sourcePolicy!==SOURCE_POLICY||audit?.status!=='verified'||audit.version!==VERSION||record.status!=='captured'||audit.issues?.length){failed.push({competitionId:id,issues:audit?.issues||record.issues||[{reason:'reconciliation_missing'}]});continue;}
  counts.tournamentsVerified++;
  for(const kind of ['source','stored'])for(const label of ['Q','LL','WC','seed'])counts[kind][label]+=audit.counts[kind][label];
  for(const key of ['oopDaysExpected','oopDaysStored','oopCardsExpected','oopCardsStored','participantsExpected','participantsStored'])counts[key]+=audit.counts[key];
 }
 counts.awaitingPublication=pending.length;counts.notYetRead=missing.length;counts.incomplete=failed.length;counts.stale=stale.length;
 const complete=issues.length===0&&!missing.length&&!failed.length&&!stale.length&&counts.tournamentsVerified+pending.length===expected.size;
 return {version:VERSION,sourcePolicy:SOURCE_POLICY,cutoff:CUTOFF,generatedAt:now,status:complete?'verified_published_sources':'incomplete',counts,issues,missing,failed,stale,awaitingPublication:pending,excludedTeams,limitation:'Verifies only labels published in discovered OOP dates/cards against the independently discovered tournament inventory. Draws and seed/acceptance lists never supply labels; future unpublished OOP remain pending.'};
}
