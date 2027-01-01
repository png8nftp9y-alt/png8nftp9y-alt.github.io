import {attachFitpConditions} from '../lib/fitp-conditions.mjs';
import {snapshotFitpEntryPlayers} from '../lib/snapshot-fitp-entry-players.mjs';
import {annotateAgendaTimeZones} from '../lib/agenda-time-zones.mjs';
import {enrichItfOopDrawLabels} from '../lib/itf-oop-draw-labels.mjs';
import {opponentItfOopHistory} from '../lib/opponent-itf-oop.mjs';
import {renderOopAdmin} from '../lib/admin-itf-oop.mjs';
import {fitpOopRows,fitpOpponent,fitpSinglesCategories} from '../lib/fitp-oop-reader.mjs';
import {readItfOop,mergeItfOopMatches} from '../lib/itf-oop.mjs';
import {playerCircuitIdentities as oopPlayerIdentities} from '../lib/player-circuit-profiles.mjs';
import {loadObservedCoverage,renderObservedCoverage} from '../lib/admin-observed-coverage.mjs';
import {mergeTennisEuropeProjection} from '../lib/tennis-europe-participant-labels.mjs';
import {readOpponentProfilePayload} from '../lib/opponent-profile-r2-reader.mjs';
import {matchR2ReadResponse} from '../lib/match-data-r2-reader.mjs';
import {createMatchPayloadHydrator,matchPayloadReadDb} from '../lib/match-data-r2-hydration.mjs';
import {itfAcceptanceListResponse,loadItfAcceptanceAvailability,decorateItfAcceptanceAvailability,withItfAcceptanceAvailability} from '../lib/itf-acceptance-list.mjs';
import {officialItfDrawUrl} from '../lib/itf-official-draw-url.mjs';
import {loadTournamentDrawCatalogue} from '../lib/tournament-draw-catalogue.mjs';
import {searchTournaments,storedTournamentByNativeId} from '../lib/tournament-search.mjs';
import {automationControlPage,changeAutomation} from '../lib/admin-automation-control.mjs';
import {calendarEvents,calendarEventTournaments,writeCalendarEvent} from '../lib/manual-calendar-events.mjs';
import {itfDrawParticipationTournaments} from '../lib/itf-draw-participations.mjs';
import {progressiveOpponentProfile} from '../lib/progressive-opponent-profile.mjs';
import {renderItfRankingDiagnostics,renderItfRankingCoverage} from '../lib/admin-itf-junior-rankings.mjs';
import {enrichItfJuniorRankings} from '../lib/itf-junior-ranking-enrichment.mjs';
import {refreshIdentitySection,renderIdentitySections} from '../lib/admin-identity-sections.mjs';
import {progressiveSnapshot} from '../lib/progressive-snapshot.mjs';
import {historyReadProfile} from '../lib/history-read-profile.mjs';
import {historyReadDb} from '../lib/history-read-batch.mjs';
import {sharedPlayerHistories} from '../lib/shared-player-history.mjs';
import {boundedPlayerMap} from '../lib/bounded-player-map.mjs';
import {snapshotHistoryPlayers,snapshotEntryPlayer} from '../lib/snapshot-history-players.mjs';
import {agendaAdvancementRows} from '../lib/tennis-europe-agenda-advances.mjs';
import {enrichIdentityNationalities} from '../lib/identity-nationality.mjs';
import {opponentEuropeProfile} from '../lib/opponent-europe-profile.mjs';
import {unifiedIdentityReport} from '../lib/admin-identity-unified.mjs';
import {attachAdminPanels,adminPanelResponse,ADMIN_PANEL_SCRIPT,renderCurrentWorkflows,renderCoverageCauses} from '../lib/admin-current-panels.mjs';
import {appendIdentityReviewCases,loadIdentityReviewCases} from '../lib/admin-identity-review.mjs';
import {readFitpLinksLite} from '../lib/fitp-draw-links-lite.mjs';
import {personalPlayerList} from '../lib/personal-player-list.mjs';
import {loadObservedBirthAdmin} from '../lib/admin-observed-birth.mjs';
import {enrichPlayerBirthMetadata,playerBirthMetadataRows} from '../lib/player-birth-metadata.mjs';
import {clubProvince} from '../lib/club-provinces.mjs';
import {enrichFitpMetadata,fitpMetadataRows} from '../lib/fitp-player-metadata.mjs';
import {runtimeDocumentReader,FRONTEND_DOCUMENTS} from '../lib/runtime-document-reader.mjs';
import {adminRuntimeDocuments} from '../lib/admin-runtime-documents.mjs';
import {playerLoadTiming} from '../lib/player-load-timing.mjs';
import {observabilityUsageRows} from '../lib/cloudflare-observability-usage.mjs';
import {storageUsageMetric,r2UsageRows} from '../lib/cloudflare-storage-usage.mjs';
import {localEuropeOpponentIdentity} from '../lib/opponent-local-identity.mjs';
import {linkedOpponentIdentity,tennisEuropeNativeId} from '../lib/opponent-linked-identity.mjs';
import {opponentEuropeSources,opponentSelfParticipant} from '../lib/opponent-europe-sources.mjs';
import {exactCurrentRankingRows} from '../lib/exact-current-ranking.mjs';
import {knownMatchResults} from '../lib/known-match-results.mjs';
import {completeAppRankings} from '../lib/missing-match-rankings.mjs';
import {renderMetadataQueue} from '../lib/admin-itf-metadata.mjs';
import {appSnapshotMembership} from '../lib/app-snapshot-membership.mjs';
import {enrichPersonalTournamentPresentation,tournamentPresentationContext} from '../lib/personal-tournament-presentation.mjs';
// D1_WRITE_POLICY: incremental
import {buildIncrementalSyncPlan} from '../lib/d1-incremental-sync.mjs';
import {playerListGroup,playerMembershipTable,playerMembershipGuard} from '../lib/player-list-group.mjs';
import {storedIdentity} from '../lib/player-identity-lookup.mjs';
import {currentRankingCategoryAllowed,latestRankingPublicationsSql,latestPreparedPlayerRanking} from '../lib/current-ranking-category.mjs';
import {loadPlayerIdDiagnostics,renderPlayerIdDiagnostics} from '../lib/admin-player-id-diagnostics.mjs';
import {savedAdminPage} from '../lib/admin-saved-page.mjs';
import {selectOpponentEntryProfiles} from '../lib/opponent-entry-native-aliases.mjs';
import {sharedTournamentMetadata} from '../lib/tournament-metadata-cache.mjs';
import {paginatedPlayerSearch,searchIdentityProfile} from '../lib/paginated-player-search.mjs';
import {circuitProfileRows,resolveCircuitProfiles,circuitProfiles,playerCircuitIdentities} from '../lib/player-circuit-profiles.mjs';
import {opponentTournamentWindow} from '../lib/opponent-tournament-window.mjs';
import {opponentItfDocumentHistory} from '../lib/opponent-itf-document-history.mjs';
import {otherCircuitOpponentHistory,boundedRows} from '../lib/opponent-canonical-history.mjs';
import {personalTournamentWithdrawn,mergePersonalLiveTournaments,mergePersonalHistoryTournament,personalProfileTournaments,personalLiveEntry} from '../lib/personal-live-entry.mjs';
import {exactPersonalEntryProfiles} from '../lib/personal-entry-profiles.mjs';
import {personalUnreleasedTournamentHistory} from '../lib/personal-unreleased-tournaments.mjs';
import {personalCircuitHistory,personalItfHistory,canonicalEuropeDoublesSources} from '../lib/personal-tennis-europe-history.mjs';
import {personalPlayerMetadata} from '../lib/personal-player-metadata.mjs';
import {addCourtWatchPlayer,personalPlayerAdditions} from '../lib/courtwatch-player-additions.mjs';
import { loadAdminRemote, ADMIN_REMOTE_FILES_BY_VIEW } from '../lib/admin-remote.mjs';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,PUT,DELETE,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization'};
const json=(value,status=200)=>Response.json(value,{status,headers:{...cors,'Cache-Control':'public, max-age=30'}});
// Protected account/session payloads must never enter shared caches.
const privateJson=(value,status=200)=>Response.json(value,{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'}});
const parseRows=result=>(result?.results||[]).map(row=>JSON.parse(row.payload));
async function all(env,table,where='',binds=[]){return parseRows(await env.DB.prepare(`SELECT payload FROM ${table} ${where}`).bind(...binds).all())}
function missingOptionalTable(error){return/no such table/i.test(String(error?.message||error))}
async function optionalRows(statement,fallback=[]){try{return(await statement.all()).results||fallback}catch(error){if(missingOptionalTable(error))return fallback;throw error}}
async function optionalCount(env,table){try{return Number((await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first())?.n||0)}catch(error){if(missingOptionalTable(error))return 0;throw error}}

async function optionalCounts(env,tables){
 if(!tables.length)return [];
 const sql='SELECT '+tables.map(table=>`(SELECT COUNT(*) FROM ${table}) AS ${table}`).join(',');
 try{const row=await env.DB.prepare(sql).first();return tables.map(table=>[table,Number(row?.[table]||0)]);}
 catch(error){if(!missingOptionalTable(error))throw error;return Promise.all(tables.map(async table=>[table,await optionalCount(env,table)]));}
}
const normalizeTennisEuropeName=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]+/g,' ').trim().toLowerCase();
const tennisEuropeNameKey=value=>normalizeTennisEuropeName(value).split(' ').filter(Boolean).sort().join(' ');
const tennisEuropeNameVariants=value=>{const normalized=normalizeTennisEuropeName(value),parts=normalized.split(' ').filter(Boolean),reversed=parts.length>1?[...parts].reverse().join(' '):normalized;return[...new Set([normalized,reversed].filter(Boolean))]};
async function enrichTennisEuropeRankings(env,players,matches,courtwatchIds){
  if(!courtwatchIds.length)return;
  const marks=courtwatchIds.map(()=>'?').join(','),normalizedNames=[...new Set(players.map(player=>normalizeTennisEuropeName(player.name)).filter(Boolean))],nameTokens=[...new Set(normalizedNames.map(name=>name.split(' ').filter(token=>token.length>=4).sort((a,b)=>b.length-a.length)[0]).filter(Boolean))],nameMarks=nameTokens.map(()=>'h.normalized_name LIKE ?').join(' OR '),[latest,latestByName,snapshots]=await Promise.all([
    optionalRows(env.DB.prepare(`SELECT a.courtwatch_id,h.category,h.ranking,h.ranking_date FROM tennis_europe_player_aliases a JOIN tennis_europe_ranking_history h ON h.profile_id=a.profile_id WHERE a.courtwatch_id IN (${marks}) AND h.ranking_date=(SELECT MAX(h2.ranking_date) FROM tennis_europe_ranking_history h2 WHERE h2.profile_id=h.profile_id AND h2.category=h.category)`).bind(...courtwatchIds)),
    nameTokens.length?optionalRows(env.DB.prepare(`SELECT h.normalized_name,h.category,h.ranking,h.ranking_date FROM tennis_europe_ranking_history h WHERE (${nameMarks}) AND h.ranking_date=(SELECT MAX(h2.ranking_date) FROM tennis_europe_ranking_history h2 WHERE h2.normalized_name=h.normalized_name AND h2.category=h.category)`).bind(...nameTokens.map(token=>`%${token}%`))):[],
    optionalRows(env.DB.prepare(`SELECT courtwatch_id,match_id,participant_role,participant_index,profile_id,category,ranking,ranking_date FROM tennis_europe_match_ranking_snapshots WHERE courtwatch_id IN (${marks})`).bind(...courtwatchIds))
  ]);
  const playerMap=new Map(players.map(p=>[p.id,p])),playersByName=new Map();for(const player of players){const name=tennisEuropeNameKey(player.name);if(!name)continue;const matches=playersByName.get(name)||[];matches.push(player);playersByName.set(name,matches)}const applyRank=(player,row)=>{if(!player||!row.ranking)return;const key=row.category.endsWith('14')?'u14':'u16',date=String(row.ranking_date||'');player.tennisEuropeRankings??={};player.tennisEuropeRankingDates??={};if(player.tennisEuropeRankingDates[key]&&player.tennisEuropeRankingDates[key]>date)return;player.tennisEuropeRankings[key]=row.ranking;player.tennisEuropeRankingDates[key]=date};for(const row of latest)applyRank(playerMap.get(row.courtwatch_id),row);for(const row of latestByName){const candidates=playersByName.get(tennisEuropeNameKey(row.normalized_name))||[];if(candidates.length===1)applyRank(candidates[0],row)}for(const player of players){const ranks=player.tennisEuropeRankings||{},labels=[ranks.u14?`n°${ranks.u14} TE U14`:'',ranks.u16?`n°${ranks.u16} TE U16`:''].filter(Boolean);if(labels.length)player.tennisEuropeRanking=labels.join(' · ')}
  const matchMap=new Map(matches.map(m=>[`${m.playerId}|${m.matchId||m.id}`,m]));for(const row of snapshots){const match=matchMap.get(`${row.courtwatch_id}|${row.match_id}`);if(!match||!row.ranking)continue;if(row.participant_role==='player'){match.playerTeRanking=row.ranking;match.playerTeRankingDate=row.ranking_date;match.playerTeProfileId=row.profile_id}else{const prefix=row.participant_role==='partner'?'partnerTe':'opponentTe',rankKey=prefix+'Rankings',dateKey=prefix+'RankingDates',profileKey=prefix+'ProfileIds',categoryKey=prefix+'RankingCategories';match[rankKey]??=[];match[dateKey]??=[];match[profileKey]??=[];match[categoryKey]??=[];match[rankKey][row.participant_index]=row.ranking;match[dateKey][row.participant_index]=row.ranking_date;match[profileKey][row.participant_index]=row.profile_id;match[categoryKey][row.participant_index]=row.category}}
  const targets=[...new Set(matches.flatMap(match=>[match.partner,...(match.opponentOptions||String(match.opponent||'').split(/\s*\/\s*/))]).map(normalizeTennisEuropeName).filter(Boolean))];
  if(targets.length){const rows=await optionalRows(env.DB.prepare(`SELECT profile_id,normalized_name,nationality,category,ranking,ranking_date FROM tennis_europe_ranking_history WHERE normalized_name IN (${targets.map(()=>'?').join(',')}) ORDER BY normalized_name,ranking_date DESC`).bind(...targets));for(const match of matches){const event=String(match.event||match.draw||''),age=event.match(/(?:^|[^0-9])(14|16)(?:[^0-9]|$)/)?.[1]||'',gender=/^(?:B|BOY)/i.test(event)?'B':/^(?:G|GIRL)/i.test(event)?'G':'',category=gender&&age?gender+age:'',date=String(match.date||'9999-12-31').slice(0,10);for(const [role,names] of [['partner',String(match.partner||'').split(/\s*\/\s*/)],['opponent',match.opponentOptions||String(match.opponent||'').split(/\s*\/\s*/)]])names.filter(Boolean).forEach((name,index)=>{const normalized=normalizeTennisEuropeName(name),row=rows.find(item=>item.normalized_name===normalized&&item.ranking_date<=date&&(!category||item.category===category))||rows.find(item=>item.normalized_name===normalized&&item.ranking_date<=date);if(!row)return;const prefix=role==='partner'?'partnerTe':'opponentTe',rankKey=prefix+'Rankings',dateKey=prefix+'RankingDates',profileKey=prefix+'ProfileIds',categoryKey=prefix+'RankingCategories';match[rankKey]??=[];match[dateKey]??=[];match[profileKey]??=[];match[categoryKey]??=[];if(!match[rankKey][index]){match[rankKey][index]=row.ranking;match[dateKey][index]=row.ranking_date;match[profileKey][index]=row.profile_id;match[categoryKey][index]=row.category}})}}
}
async function latestRankingPublications(env){return Object.fromEntries((await optionalRows(env.DB.prepare(latestRankingPublicationsSql))).filter(r=>r.ranking_date).map(r=>[r.category,r.ranking_date]));}
async function preparedTennisEuropeRankingData(env,courtwatchIds){
  if(!courtwatchIds.length)return [[],[],{}];
  const marks=courtwatchIds.map(()=>'?').join(',');return Promise.all([
    optionalRows(env.DB.prepare(`SELECT courtwatch_id,payload FROM tennis_europe_current_player_rankings WHERE courtwatch_id IN (${marks})`).bind(...courtwatchIds)),
    optionalRows(env.DB.prepare(`SELECT courtwatch_id,match_id,participant_role,participant_index,profile_id,category,ranking,ranking_date FROM tennis_europe_match_ranking_snapshots WHERE courtwatch_id IN (${marks})`).bind(...courtwatchIds)),
    latestRankingPublications(env)
  ]);
}
async function applyPreparedTennisEuropeRankings(env,players,matches,courtwatchIds,prepared=null){
  if(!courtwatchIds.length)return;
  if(prepared?.error)throw prepared.error;
  const [current,snapshots,publicationDates]=prepared?.data||await preparedTennisEuropeRankingData(env,courtwatchIds),playerMap=new Map(players.map(player=>[player.id,player]));
  for(const row of current){const player=playerMap.get(row.courtwatch_id);if(!player)continue;let prepared={};try{prepared=JSON.parse(row.payload||'{}')}catch{}if(prepared.tennisEuropeRankings)player.tennisEuropeRankings=prepared.tennisEuropeRankings;if(prepared.tennisEuropeRankingDates)player.tennisEuropeRankingDates=prepared.tennisEuropeRankingDates;if(prepared.tennisEuropeRanking)player.tennisEuropeRanking=prepared.tennisEuropeRanking}
  for(const player of players)Object.assign(player,latestPreparedPlayerRanking(player,publicationDates));
  const matchMap=new Map(matches.map(match=>[`${match.playerId}|${match.matchId||match.id}`,match]));
  for(const row of snapshots){const match=matchMap.get(`${row.courtwatch_id}|${row.match_id}`);if(!match||!row.ranking)continue;if(row.participant_role==='player'){match.playerTeRanking=row.ranking;match.playerTeRankingDate=row.ranking_date;match.playerTeProfileId=row.profile_id;continue}const prefix=row.participant_role==='partner'?'partnerTe':'opponentTe',rankKey=prefix+'Rankings',dateKey=prefix+'RankingDates',profileKey=prefix+'ProfileIds',categoryKey=prefix+'RankingCategories';match[rankKey]??=[];match[dateKey]??=[];match[profileKey]??=[];match[categoryKey]??=[];match[rankKey][row.participant_index]=row.ranking;match[dateKey][row.participant_index]=row.ranking_date;match[profileKey][row.participant_index]=row.profile_id;match[categoryKey][row.participant_index]=row.category}
  await completeAppRankings(env.DB,players,matches,publicationDates);
  for(const player of players)Object.assign(player,latestPreparedPlayerRanking(player,publicationDates));
}
async function currentTennisEuropePlayerRanking(env,{playerId,name,identity=null,includeItf=true}){
  const canonical=identity||await linkedOpponentIdentity(env.DB,playerId),configured=!canonical&&playerId?await env.DB.prepare('SELECT payload FROM app_players WHERE id=?').bind(playerId).first():null;
  let person=canonical||{};if(configured)try{person=JSON.parse(configured.payload)}catch{}
  const profileId=playerCircuitIdentities(person).find(p=>p.circuit==='tennis-europe')?.profileId;
  const rows=await exactCurrentRankingRows(env.DB,{playerId,name,profileId}),latest=new Map();
  for(const row of rows){const current=latest.get(row.category);if(!current||String(row.ranking_date||'')>String(current.ranking_date||''))latest.set(row.category,row)}
  const latestRankingDates=await latestRankingPublications(env);
  if(includeItf)await enrichItfJuniorRankings(env.DB,[person]);
  return{playerId,itfJuniorRanking:person.itfJuniorRanking||null,latestRankingDates,rankings:[...latest.values()].filter(row=>row.ranking_date===latestRankingDates[row.category]&&currentRankingCategoryAllowed(row.category,person)).sort((a,b)=>String(a.category).localeCompare(String(b.category)))};
}
async function searchPlayers(env,query,userId,cursor=''){const result=await paginatedPlayerSearch(env.DB,query,userId,cursor);await enrichFitpMetadata(env.DB,result.results);await enrichIdentityNationalities(env.DB,result.results);return result}
const incompleteCompletedScore=(value,status,decided=false)=>{const sets=String(value||'').match(/\d+(?:\(\d+\))?-\d+(?:\(\d+\))?/g)||[];if(!sets.length)return false;if(sets.every(set=>Math.max(...set.replace(/\(\d+\)/g,'').split('-').map(Number))<=5))return false;let left=0,right=0;for(const set of sets){const points=set.match(/^(\d+)(?:\(\d+\))?-(\d+)/);if(!points)continue;const a=Number(points[1]),b=Number(points[2]),high=Math.max(a,b),low=Math.min(a,b),completeSet=high>=6&&(high-low>=2||(high===7&&low===6));if(!completeSet)continue;a>b?left++:right++}return Math.max(left,right)<2};
const tennisEuropePerspectiveScore=(value,teamIndex)=>{const score=String(value||'').trim();if(teamIndex!==1||!score||/^(?:W\/O|WO)$/i.test(score))return score;return score.split(/\s+/).map(set=>{const match=set.match(/^(\d+)(?:\((\d+)\))?-(\d+)(?:\((\d+)\))?$/);return match?`${match[3]}${match[4]?`(${match[4]})`:''}-${match[1]}${match[2]?`(${match[2]})`:''}`:set}).join(' ')};
async function itfTournamentMetadata(env){
 const rows=(await Promise.all(['source_itf_history_tournaments.json','source_itf_tournaments.json'].map(file=>env.RUNTIME_DOCUMENTS.get('dist/v3/'+file)))).flatMap(doc=>doc.tournaments||[]);
 const metadata=new Map();for(const t of rows){const id=String(t.competitionId||'').toUpperCase();if(id)metadata.set(id,{...metadata.get(id),...t});}return metadata;
}
async function tennisEuropeTournamentMetadata(env){const data=await env.RUNTIME_DOCUMENTS.get('dist/v3/source_tennis_europe_tournaments_sharded.json');return new Map([...Object.entries(data.metadataByCompetitionId||{}).map(([competitionId,t])=>({...t,competitionId})),...(data.tournaments||[])].map(row=>[String(row.competitionId||row.sourceTournamentId||'').toLowerCase(),row]));}
async function opponentEntryTournaments(env,{profileId,name,asOf,includePast=false,sourceCircuit='',exactIdentity=false,exactRows=null}){const normalized=normalizeTennisEuropeName(name),variants=tennisEuropeNameVariants(normalized),targetKey=tennisEuropeNameKey(normalized),cutoff=includePast?'0000-01-01':/^\d{4}-\d{2}-\d{2}$/.test(asOf)?asOf:new Date().toISOString().slice(0,10);if(!variants.length)return[];const rows=exactRows||await optionalRows(env.DB.prepare(`SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE normalized_name IN (${variants.map(()=>'?').join(',')})`).bind(...variants)),safe=rows.filter(row=>(!sourceCircuit||row.circuit===sourceCircuit)&&(exactRows!==null||tennisEuropeNameKey(row.normalized_name)===targetKey)),byCircuit=new Map();for(const row of safe){const list=byCircuit.get(row.circuit)||[];list.push(row);byCircuit.set(row.circuit,list)}const selected=selectOpponentEntryProfiles(safe,profileId).filter(row=>!exactIdentity||String(row.source_player_id).toLowerCase()===String(profileId).toLowerCase());const officialItf=selected.some(row=>row.circuit==='itf')?await itfTournamentMetadata(env):new Map();const tournaments=[];for(const row of selected){const payload=env.ARCHIVE||String(row.payload||'').includes('\"$courtwatchProfileR2\"')?await readOpponentProfilePayload(row,{archive:env.ARCHIVE,warmMetrics:env.PROFILE_R2_READ_METRICS}):row.payload;let profile={};try{profile=JSON.parse(payload||'{}')}catch{}for(const observedTournament of personalProfileTournaments(profile,row.circuit)){const official=row.circuit==='itf'?officialItf.get(String(observedTournament.competitionId||'').toUpperCase())||{}:{};const tournament={...official,...observedTournament,startDate:observedTournament.startDate||official.startDate||'',endDate:observedTournament.endDate||official.endDate||'',location:observedTournament.location||official.location||'',surface:observedTournament.surface||official.surface||'',environment:observedTournament.environment||official.indoorOutdoor||''};const startDate=String(tournament.startDate||''),endDate=String(tournament.endDate||startDate);if(endDate&&endDate<cutoff)continue;tournaments.push({...tournament,id:`entry:${row.circuit}:${tournament.competitionId}`,circuit:row.circuit,competitionId:tournament.competitionId||'',name:tournament.name||tournament.tournamentName||`Torneo ${String(row.circuit).toUpperCase()}`,location:tournament.location||'',venueName:tournament.venueName||'',address:tournament.address||'',startDate,endDate,sourceUrl:tournament.sourceUrl||'',status:tournament.status,drawConfirmed:tournament.drawConfirmed===true,calendarState:tournament.calendarState||'',entryStatus:tournament.entryStatus||'iscritto',acceptanceCode:tournament.acceptanceCode||'',acceptancePosition:tournament.acceptancePosition??null,event:tournament.event||tournament.draw||'',matches:[]})}}return tournaments}
async function playerEntryTournaments(env,player,options={}){
 const linked=playerCircuitIdentities(player),requests=linked.length?linked:[{circuit:player.sourceCircuit||'',profileId:player.sourcePlayerId||options.profileId}];
 const ownKey=player.id||player.canonicalId||player.sourceKey||'opponent',entryRows=options.entryRows??(linked.length?(await exactPersonalEntryProfiles(env.DB,[{...player,id:ownKey}])).get(ownKey)||[]:null);
 return (await Promise.all(requests.map(link=>opponentEntryTournaments(env,{...options,name:player.name||options.name,profileId:link.profileId,sourceCircuit:link.circuit,exactIdentity:linked.length>0,includePast:true,exactRows:entryRows})))).flat();
}
async function tennisEuropeOpponentHistory(env,{profileId,name,asOf,excludeMatchId,event,identity}){
  const officialId=tennisEuropeNativeId(profileId)||String(profileId||'').trim(),stableProfileId=Boolean(tennisEuropeNativeId(officialId)),normalized=normalizeTennisEuropeName(name),nameVariants=tennisEuropeNameVariants(normalized),nameMarks=nameVariants.map(()=>'?').join(','),targetNameKey=tennisEuropeNameKey(normalized),cutoff=/^\d{4}-\d{2}-\d{2}$/.test(asOf)?asOf:'9999-12-31',eventText=String(event||''),age=eventText.match(/(?:^|[^0-9])(14|16)(?:[^0-9]|$)/)?.[1]||'',gender=/^(?:B|BOY)/i.test(eventText)?'B':/^(?:G|GIRL)/i.test(eventText)?'G':'',category=gender&&age?gender+age:'';
  if(!normalized)return{asOf:cutoff,profile:null,tournaments:[],form:{wins:0,losses:0,matches:0}};
  const profileById=stableProfileId?await optionalRows(env.DB.prepare(`SELECT profile_id,normalized_name,nationality,category,ranking,ranking_date FROM tennis_europe_ranking_history WHERE profile_id IN (?,?) AND ranking_date<=? ORDER BY ranking_date DESC`).bind(officialId,officialId.toUpperCase(),cutoff)):[],profileRows=stableProfileId?profileById:await optionalRows(env.DB.prepare(`SELECT profile_id,normalized_name,nationality,category,ranking,ranking_date FROM tennis_europe_ranking_history WHERE normalized_name IN (${nameMarks}) AND ranking_date<=? ORDER BY ranking_date DESC`).bind(...nameVariants,cutoff)),profile=profileRows.find(row=>!category||row.category===category)||profileRows[0]||null;
  const selection=await opponentEuropeSources(env.DB,{profileId:officialId,name,identity,asOf:cutoff,excludeMatchId}),source=selection.rows,selected=[],tournamentIds=new Set();
  for(const row of source){if(!tournamentIds.has(row.tournament_id)){if(tournamentIds.size>=5)continue;tournamentIds.add(row.tournament_id)}selected.push(row)}
  if(!selected.length)return{asOf:cutoff,profile,tournaments:[],form:{wins:0,losses:0,matches:0}};
  const ids=[...new Set(selected.map(row=>row.match_id))],marks=ids.map(()=>'?').join(','),[participants,rankingSnapshots,officialTournamentMetadata]=await Promise.all([boundedRows(env.DB,'SELECT match_id,participant_key,source_player_id,display_name,normalized_name,nationality,team_index,is_winner,payload FROM match_participants WHERE match_id IN ($MARKS) ORDER BY match_id,team_index,participant_key',ids),boundedRows(env.DB,'SELECT match_id,profile_id,category,ranking,ranking_date FROM tennis_europe_match_ranking_snapshots WHERE match_id IN ($MARKS) AND ranking IS NOT NULL',ids),tennisEuropeTournamentMetadata(env)]),profileKey=value=>String(value||'').toLowerCase().replace(/^.*\//,'').replace(/[^a-z0-9]/g,''),snapshotFor=(player,matchId)=>{const raw=String(player.source_player_id||''),id=profileKey(raw);if(!(/[a-z]/i.test(raw)||raw.length>10))return null;return rankingSnapshots.find(row=>row.match_id===matchId&&id&&profileKey(row.profile_id)===id)||null},byMatch=new Map();
  for(const player of participants){const list=byMatch.get(player.match_id)||[];list.push(player);byMatch.set(player.match_id,list)}
  const rankingPeople=participants.filter(player=>!opponentSelfParticipant(player,selection,name)),participantIds=[...new Set(rankingPeople.flatMap(player=>{const id=tennisEuropeNativeId(player.source_player_id);return id?[id,id.toUpperCase()]:[]}))],participantNames=[...new Set(rankingPeople.filter(player=>!tennisEuropeNativeId(player.source_player_id)).flatMap(player=>tennisEuropeNameVariants(player.normalized_name)).filter(Boolean))],nameKey=value=>tennisEuropeNameKey(value);
  const [idHistory,nameHistory]=await Promise.all([participantIds.length?boundedRows(env.DB,'SELECT profile_id,normalized_name,nationality,category,ranking,ranking_date FROM tennis_europe_ranking_history WHERE profile_id IN ($MARKS) AND ranking_date<=? ORDER BY ranking_date DESC',participantIds,[cutoff]):[],participantNames.length?boundedRows(env.DB,'SELECT profile_id,normalized_name,nationality,category,ranking,ranking_date FROM tennis_europe_ranking_history WHERE normalized_name IN ($MARKS) AND ranking_date<=? ORDER BY ranking_date DESC',participantNames,[cutoff]):[]]);
  const history=[...idHistory,...nameHistory].sort((a,b)=>String(b.ranking_date).localeCompare(String(a.ranking_date))),rankingFor=(player,date,event)=>{const age=String(event||'').match(/(?:^|[^0-9])(14|16)(?:[^0-9]|$)/)?.[1]||'',gender=/^(?:B|BOY)/i.test(String(event||''))?'B':/^(?:G|GIRL)/i.test(String(event||''))?'G':'',category=gender&&age?gender+age:'',native=tennisEuropeNativeId(player.source_player_id),playerNameKey=nameKey(player.normalized_name||player.display_name),candidates=history.filter(row=>native?String(row.profile_id).toLowerCase()===native:nameKey(row.normalized_name)===playerNameKey);if(!native&&new Set(candidates.map(row=>row.profile_id)).size>1)return null;return candidates.find(row=>row.ranking_date<=date&&(!category||row.category===category))||candidates.find(row=>row.ranking_date<=date)||null};
  const groups=new Map();let wins=0,losses=0;
  for(const row of canonicalEuropeDoublesSources(selected,participants)){let match={},tournament={};try{match=JSON.parse(row.match_payload||'{}')}catch{}try{tournament=JSON.parse(row.tournament_payload||'{}')}catch{}const officialTournament=officialTournamentMetadata.get(String(row.source_tournament_id||match.competitionId||tournament.competitionId||'').toLowerCase())||{},people=byMatch.get(row.match_id)||[],self=people.find(player=>opponentSelfParticipant(player,selection,name)),decorate=player=>{const snapshot=rankingFor(player,row.played_date,match.event||match.draw)||snapshotFor(player,row.match_id);let participant={};try{participant=JSON.parse(player.payload||'{}')}catch{}return{name:player.display_name,designation:participant.designation||participant.entryType||participant.seed||'',nationality:player.nationality||snapshot?.nationality||'',profileId:snapshot?.profile_id||player.source_player_id||'',ranking:snapshot?.ranking||null,rankingDate:snapshot?.ranking_date||'',rankingCategory:snapshot?.category||''}},partners=people.filter(player=>self&&player.team_index===self.team_index&&!opponentSelfParticipant(player,selection,name)).map(decorate),opponents=people.filter(player=>!self||player.team_index!==self.team_index).map(decorate),winningTeams=new Set(people.filter(player=>Number(player.is_winner)===1).map(player=>player.team_index)),won=self&&winningTeams.size===1?winningTeams.has(self.team_index):undefined,retired=Boolean(match.retired||match.retirement||match.retirementReason||/retir|withdraw|abandon|ritir|\bret\.?\b/i.test([match.status,match.reason,match.resultStatus,match.scoreStatus,match.retirementStatus,match.resultDetail,match.resultType,match.completedBy,match.notes,match.score].filter(Boolean).join(' '))||(match.retirementChecked!==true&&incompleteCompletedScore(match.score||match.result,match.status,self?.is_winner!=null))),rawScore=match.score||match.result||'',orientedScore=tennisEuropePerspectiveScore(rawScore,self?.team_index)+(retired&&!/\brit\.?\b/i.test(String(rawScore))?' Rit.':'');if(match.status==='completed'&&typeof won==='boolean'){won?wins++:losses++}const item={circuit:'tennis-europe',scorePerspective:'player',outcomeConfirmed:typeof won==='boolean',matchId:row.match_id,date:row.played_date,round:match.round||match.roundName||match.stage||match.phase||match.group||'',retirementChecked:match.retirementChecked===true,retirementSource:match.retirementSource||'',roundRobin:Boolean(match.roundRobin||match.isRoundRobin||/round\s*robin|robin|group|girone|pool|(?:^|\b)rr(?:\b|$)/i.test([match.round,match.roundName,match.stage,match.phase,match.group,match.format,match.drawFormat,tournament.format,tournament.drawFormat,tournament.stage].filter(Boolean).join(' '))),retired,event:match.event||match.draw||'',drawUrl:match.drawUrl||'',score:orientedScore,status:match.status||'',won,partners,opponents};const group=groups.get(row.tournament_id)||{id:row.tournament_id,circuit:'tennis-europe',competitionId:match.competitionId||tournament.competitionId||row.source_tournament_id||'',name:tournament.tournamentName||tournament.name||match.tournamentName||officialTournament.tournamentName||officialTournament.name||'Torneo',location:tournament.location||match.location||officialTournament.location||'',startDate:tournament.startDate||tournament.officialStartDate||row.tournament_start_date||officialTournament.startDate||row.played_date,endDate:tournament.endDate||row.tournament_end_date||officialTournament.endDate||row.played_date,surface:tournament.surface||tournament.courtSurface||tournament.playingSurface||match.surface||match.courtSurface||match.playingSurface||officialTournament.surface||officialTournament.courtSurface||officialTournament.playingSurface||'',environment:tournament.environment||tournament.courtEnvironment||tournament.indoorOutdoor||match.environment||match.courtEnvironment||match.indoorOutdoor||officialTournament.environment||officialTournament.indoorOutdoor||officialTournament.courtEnvironment||'',indoor:tournament.indoor===true||match.indoor===true||officialTournament.indoor===true,outdoor:tournament.outdoor===true||match.outdoor===true||officialTournament.outdoor===true,matches:[]};group.matches.push(item);groups.set(row.tournament_id,group)}
  return{asOf:cutoff,profile,tournaments:[...groups.values()],form:{wins,losses,matches:wins+losses}};
}
async function universalOpponentHistory(env,options){
 const measure=options.measure||((stage,operation)=>operation());
 const requestedFitpCard=options.sourceCircuit==='fitp'?options.profileId:'';
 const identity=await measure('opponent_identity',async()=>await linkedOpponentIdentity(env.DB,options.profileId||'')||await localEuropeOpponentIdentity(env.DB,options)||await searchIdentityProfile(env.DB,options.name,options.profileId||''));
 if(identity?.sourcePlayerId)options={...options,profileId:identity.sourcePlayerId,sourceCircuit:identity.sourceCircuit};
 const asOf=/^\d{4}-\d{2}-\d{2}$/.test(options.asOf)?options.asOf:new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),request={...options,asOf};
 const te=playerCircuitIdentities(identity||{}).find(p=>p.circuit==='tennis-europe');
 // Resolve current metadata while the independent historical readers are running.
 const metadata=measure('opponent_metadata',async()=>{
  const configured=await env.DB.prepare('SELECT payload FROM app_players WHERE id=?').bind(options.profileId||'').first();
  const person={name:options.name,circuits:[],nationality:''};
  if(configured){let p={};try{p=JSON.parse(configured.payload)}catch{}if(tennisEuropeNameKey(p.name)===tennisEuropeNameKey(options.name))Object.assign(person,p,{name:options.name});}
  const identityRows=[];if(!identity)for(const table of ['observed_players','search_acquired_players'])identityRows.push(...await optionalRows(env.DB.prepare(`SELECT circuit,official_id,display_name,payload FROM ${table} WHERE official_id=? OR source_key=?`).bind(options.profileId||'',options.profileId||'')));
  const exact=[...new Map(identityRows.filter(row=>tennisEuropeNameKey(row.display_name)===tennisEuropeNameKey(options.name)).map(row=>[row.circuit+'|'+row.official_id,row])).values()];
  if(exact.length===1){let payload={};try{payload=JSON.parse(exact[0].payload)}catch{}Object.assign(person,payload,{name:options.name,sourceCircuit:exact[0].circuit,officialId:exact[0].official_id,circuits:[exact[0].circuit]});}
  if(identity)Object.assign(person,identity,{name:options.name});
  if(/^\d{6,12}$/.test(requestedFitpCard)){
   person.requestedFitpCard=String(requestedFitpCard);
   if(!person.membershipCard&&!playerCircuitIdentities(person).some(x=>x.circuit==='fitp'))person.membershipCard=person.requestedFitpCard;
  }
  await enrichIdentityNationalities(env.DB,[person]);
  const [profiles,current]=await Promise.all([
   resolveCircuitProfiles(env.DB,[person]),
   currentTennisEuropePlayerRanking(env,{playerId:person.canonicalId||person.id||options.profileId,name:person.name,identity:person,includeItf:false}),
   ...(!person.birthYear&&!person.birthDate&&!person.dateOfBirth&&(person.canonicalId||person.id)?[enrichPlayerBirthMetadata(env.DB,[person])]:[])
  ]);
  const previous=person.circuitProfiles||[];
  const resolved=profiles.get(person)||person.circuitProfiles||circuitProfiles(person);
  const cards=new Set();
  const addCard=id=>{if(/^\d{6,12}$/.test(String(id||'')))cards.add(String(id));};
  addCard(person.requestedFitpCard);
  addCard(person.membershipCard);
  if((person.sourceCircuit||person.circuit)==='fitp')addCard(person.sourcePlayerId||person.officialId);
  for(const link of [...previous,...resolved]){
   for(const id of playerCircuitIdentities({circuitProfiles:[link]}))if(id.circuit==='fitp')addCard(id.profileId);
  }
  person.circuitProfiles=resolved;
  if(cards.size===1)person.membershipCard=[...cards][0];
  if(cards.size>1){
   person.fitpCardConflict=true;
   person.circuitProfiles=resolved.filter(p=>p.circuit!=='fitp');
  }else await enrichFitpMetadata(env.DB,[person]);
  return {person,profiles,current};
 });
 // Attach the error handler now, even if a historical read fails first.
 const summary=metadata.then(async info=>{
  if(options.onProfile){
   await measure('opponent_current_itf',()=>enrichItfJuniorRankings(env.DB,[info.person]));
   options.onProfile({...pack(info,null),asOf,historyPending:true,tournaments:[]});
  }
  return info;
 });
 summary.catch(()=>{});
 function pack({person,profiles,current},historyProfile){
  const profile=opponentEuropeProfile({person,historyProfile,rankings:current.rankings,latestRankingDates:current.latestRankingDates,event:options.event});
  return {fitpMetadata:!person.fitpCardConflict&&(person.fitpAgeCategory||person.fitpRanking||person.fitpMetadataUpdatedAt||(person.club&&playerCircuitIdentities(person).some(p=>p.circuit==='fitp')))?{club:person.club||'',...(person.fitpAgeCategory?{ageCategory:person.fitpAgeCategory,ageCategoryYear:person.fitpAgeCategoryYear||null}:{}),...(person.fitpClubCity&&person.fitpClubRegion?{clubCity:person.fitpClubCity,clubRegion:person.fitpClubRegion,clubProvince:clubProvince(person.fitpClubCity,person.fitpClubRegion)}:{}),ranking:person.fitpRanking||'',updatedAt:person.fitpMetadataUpdatedAt||null,source:person.fitpRankingSource||'',observedAt:person.fitpRankingObservedAt||null}:null,
   profile:{...profile,...(person.sex||person.gender?{sex:person.sex||person.gender}:{}),...(person.birthYearStatus==='conflict'?{birthYear:null,birthYearStatus:'conflict'}:{}),itfJuniorRanking:person.itfJuniorRanking||null},
   circuitProfiles:[...new Map([...(profiles.get(person)||circuitProfiles(person)),...(identity?.circuitProfiles||[])].filter(p=>!person.fitpCardConflict||p.circuit!=='fitp').map(p=>[p.circuit,p])).values()]};
 }
 // Share the resolved FITP card across profile, entries, results and OOP.
 const linkedHistory=metadata.then(async({person})=>{
  const conflict=person.fitpCardConflict;
  const fitpCard=conflict?'':playerCircuitIdentities(person).find(p=>p.circuit==='fitp')?.profileId||'';
  const base=identity||{name:request.name,sourceCircuit:request.sourceCircuit||(tennisEuropeNativeId(request.profileId)?'tennis-europe':''),sourcePlayerId:request.profileId};
  const linked=fitpCard?{...base,membershipCard:fitpCard}:base;
  if(conflict&&!playerCircuitIdentities(base).some(p=>p.circuit!=='fitp'))return {entries:[],other:[],fitpCard:''};
  const otherIdentity=fitpCard?linked:identity||(tennisEuropeNativeId(request.profileId)?base:null);
  const [entries,other]=await Promise.all([
   playerEntryTournaments(env,linked,request),
   otherCircuitOpponentHistory(env.DB,{...request,identity:otherIdentity})
  ]);
  const safe=rows=>conflict?rows.filter(t=>t.circuit!=='fitp'):rows;
  return {entries:safe(entries),other:safe(other),fitpCard};
 });
 const [history,{entries,other,fitpCard}]=await measure('opponent_history',()=>Promise.all([
  tennisEuropeOpponentHistory(env,{...request,profileId:te?.profileId||request.profileId,identity}),
  linkedHistory
 ]));
 const ageEntries=entries.filter(t=>!personalTournamentWithdrawn({...t,acceptanceCode:String(t.acceptanceCode||'').trim()})).map(t=>({
   startDate:t.startDate,event:t.event,draw:t.draw,categoryCode:t.categoryCode,category:t.category,ageCategory:t.ageCategory,
   subscriptionRegistrations:(Array.isArray(t.subscriptionRegistrations)?t.subscriptionRegistrations:[]).filter(r=>r&&!r.withdrawn&&!/withdraw|ritirat|removed|excluded/i.test([r.status,r.entryStatus].join(' '))).map(r=>({category:r.category,event:r.event,categoryCode:r.categoryCode,draw:r.draw}))
 }));
 const confirmedPresence=await itfDrawParticipationTournaments(env.DB,[identity||{name:request.name,sourceCircuit:request.sourceCircuit,sourcePlayerId:request.profileId}]);
 entries.push(...confirmedPresence);
 const itfHistoryIssues=[];
 const acquiredItf=await measure('opponent_itf_history',()=>opponentItfDocumentHistory(env.DB,{identity:identity||{sourceCircuit:request.sourceCircuit,sourcePlayerId:request.profileId},entries,existing:[...history.tournaments,...other],asOf,excludeMatchId:request.excludeMatchId,onIncomplete:issue=>itfHistoryIssues.push(issue),archive:env.ARCHIVE}));
 let oopHistory=await measure('opponent_itf_oop',()=>opponentItfOopHistory(env.ARCHIVE,identity||{sourceCircuit:request.sourceCircuit,sourcePlayerId:request.profileId,name:request.name},[...entries,...history.tournaments,...other,...acquiredItf],request.excludeMatchId));
 if(fitpCard)try{oopHistory=await measure('opponent_fitp_oop',()=>fitpOpponent(env.ARCHIVE,fitpCard,oopHistory,request.excludeMatchId,ageEntries));}catch{console.error('fitp_opponent_oop_unavailable');}
 const [info,presented]=await Promise.all([summary,measure('opponent_presentation',()=>enrichPersonalTournamentPresentation(oopHistory,env.RUNTIME_DOCUMENTS))]);
 const {person}=info;
 if(!person.nationality&&history.profile?.nationality)person.nationality=history.profile.nationality;
 if(!identity&&!person.sourceCircuit&&history.profile?.profile_id){person.circuits=['tennis-europe'];person.profileSync={tennisEurope:{profileId:history.profile.profile_id}};}
 const ageMatches=person.birthYear&&person.birthYearStatus!=='conflict'?[]:presented.flatMap(t=>(t.matches||[]).filter(m=>!m.walkover&&!m.bye&&!m.cancelled&&!m.opponentPending).map(m=>({
   date:m.date||m.matchDate||t.startDate,event:m.event,categoryCode:m.categoryCode,draw:m.draw,category:m.category,
   score:m.score,result:m.result,status:m.status,won:m.won,outcomeConfirmed:m.outcomeConfirmed
 })));
 const tournaments=opponentTournamentWindow(presented,asOf);
 if(env.ARCHIVE?.get&&tournaments.some(t=>t.circuit==='fitp'))await attachFitpConditions(env.ARCHIVE,tournaments,...tournaments.map(t=>t.matches||[]));
 await enrichItfOopDrawLabels(env.DB,env.ARCHIVE,tournaments.flatMap(t=>t.matches||[]));
 annotateAgendaTimeZones(tournaments,tournaments.flatMap(t=>t.matches||[]));
 await measure('opponent_match_rankings',()=>enrichItfJuniorRankings(env.DB,[person],[],tournaments,{skipPlayers:Boolean(options.onProfile)}));
 return{...history,...pack(info,history.profile),ageEntries,ageMatches,historyPending:false,itfDocumentHistoryComplete:itfHistoryIssues.length===0,itfHistoryIssues,asOf,tournaments,sources:[...new Set(tournaments.map(t=>t.circuit||'tennis-europe'))]};
}
function adminAuthorized(request,env){if(!env.ADMIN_TOKEN)return false;const value=request.headers.get('authorization')||'';if(!value.startsWith('Basic '))return false;try{const decoded=atob(value.slice(6)),i=decoded.indexOf(':');return i>=0&&decoded.slice(i+1)===env.ADMIN_TOKEN}catch{return false}}
const adminHeaders={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"};
const PUBLIC_DATA='https://stored-documents.invalid/dist/v3';

// UI revision 215 is documented in the canonical handoff report.
// Observed and opponent headers share FITP club formatting. FITP competition conditions use official regulations. Europe badges follow the U16 season limit. The agenda serves v3.js?v=1798501000000000033b-agenda through the app shell.

const WORKFLOWS=[
  ['FITP risultati live','courtwatch-fitp-results-live.yml'],
  ['FITP OOP live','courtwatch-fitp-oop-live.yml'],
  ['FITP','courtwatch-v3-fitp-entries.yml'],
  ['Tennis Europe','courtwatch-v3-tennis-europe-live.yml'],
  ['ITF acceptance','courtwatch-v3-itf-live.yml'],
  ['ITF T−1','courtwatch-v3-itf-t-minus-one.yml'],
  ['ITF sicurezza 120 giorni','courtwatch-v3-itf-safety-120d.yml'],
  ['Deploy watchdog Cloudflare','courtwatch-cloudflare-watchdog-deploy.yml'],
];
function esc(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function accessClaims(request){try{const token=String(request.headers.get('Cf-Access-Jwt-Assertion')||''),part=token.split('.')[1]||'',base64=part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'=');return JSON.parse(atob(base64))}catch{return{}}}
const ACCESS_OWNER={id:'user-federico-181099',email:'federico181099@gmail.com',display_name:'Federico Quadri',role:'admin'};
async function accessUser(request,env){const email=String(request.headers.get('Cf-Access-Authenticated-User-Email')||'').trim().toLowerCase();if(email){if(email===ACCESS_OWNER.email){try{const row=await env.DB.prepare("SELECT id,email,display_name,role,status FROM app_users WHERE lower(email)=?").bind(email).first();return row?row.status==='active'?row:null:ACCESS_OWNER}catch(error){console.error('access_owner_d1_lookup_failed',error);return ACCESS_OWNER}}return env.DB.prepare("SELECT id,email,display_name,role FROM app_users WHERE lower(email)=? AND status='active'").bind(email).first();}const claims=accessClaims(request);if(claims.type==='app'&&String(claims.common_name||'').endsWith('.access'))return env.DB.prepare("SELECT id,email,display_name,role FROM app_users WHERE id='user-courtwatch-ci' AND status='active'").first();return null}
function deviceLabel(userAgent){const ua=String(userAgent||'');const browser=/Edg\//.test(ua)?'Edge':/CriOS\//.test(ua)?'Chrome iOS':/Chrome\//.test(ua)?'Chrome':/FxiOS\//.test(ua)?'Firefox iOS':/Firefox\//.test(ua)?'Firefox':/Safari\//.test(ua)?'Safari':'Browser';const device=/iPad/i.test(ua)?'iPad':/iPhone/i.test(ua)?'iPhone':/Android/i.test(ua)?'Android':/Windows/i.test(ua)?'PC Windows':/Macintosh|Mac OS X/i.test(ua)?'Mac':/Linux/i.test(ua)?'Linux':'Dispositivo';return device+' · '+browser}
function deviceId(request){const value=String(request.headers.get('X-CourtWatch-Device')||'').trim();return/^[A-Za-z0-9_-]{16,96}$/.test(value)?value:''}
async function recordDevice(request,env,user,path){const id=deviceId(request);if(!id||user.id!==ACCESS_OWNER.id)return{tracked:false};try{const existing=await env.DB.prepare('SELECT status,last_seen,user_agent FROM app_user_devices WHERE user_id=? AND device_id=?').bind(user.id,id).first();if(existing?.status==='revoked')return{tracked:true,revoked:true};const now=new Date().toISOString(),ua=String(request.headers.get('User-Agent')||'').slice(0,500),currentPath=String(path||'').slice(0,160),label=deviceLabel(ua),lastSeen=Date.parse(existing?.last_seen||'');if(existing&&existing.user_agent===ua&&Number.isFinite(lastSeen)&&Date.now()-lastSeen<10*60*1000)return{tracked:true,revoked:false};await env.DB.prepare("INSERT INTO app_user_devices(user_id,device_id,label,user_agent,first_seen,last_seen,last_path,status,revoked_at) VALUES(?,?,?,?,?,?,?,'active',NULL) ON CONFLICT(user_id,device_id) DO UPDATE SET label=excluded.label,user_agent=excluded.user_agent,last_seen=excluded.last_seen,last_path=excluded.last_path").bind(user.id,id,label,ua,now,now,currentPath).run();return{tracked:true,revoked:false}}catch(error){if(missingOptionalTable(error))return{tracked:false};console.error('device_tracking_failed',error);return{tracked:false}}}
async function revokeDevice(request,env){const form=await request.formData(),id=String(form.get('deviceId')||'').trim();if(!/^[A-Za-z0-9_-]{16,96}$/.test(id))return new Response('Dispositivo non valido',{status:400,headers:adminHeaders});try{await env.DB.prepare("UPDATE app_user_devices SET status='revoked',revoked_at=? WHERE user_id=? AND device_id=?").bind(new Date().toISOString(),ACCESS_OWNER.id,id).run()}catch(error){if(missingOptionalTable(error))return new Response('Registro dispositivi non ancora disponibile',{status:503,headers:adminHeaders});throw error}return Response.redirect(new URL('/admin/utenti',request.url),303)}
async function protectedApp(request,env,path,url,timing=playerLoadTiming()){
  // Cloudflare Access authorizes /app before the request reaches this Worker.
  // Keep the application shell independent from D1 so maintenance imports cannot make page loading fail.
  if(path==='/app'){const assetUrl=new URL('/v3.html',request.url);const response=await env.ASSETS.fetch(new Request(assetUrl));if(!response.ok)return new Response('Applicazione temporaneamente non disponibile',{status:503});return new Response(await response.text(),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'}});}
  const user=await timing.measure('authentication',()=>accessUser(request,env));if(!user)return privateJson({error:'access_authentication_required'},401);
  const device=await timing.measure('device',()=>recordDevice(request,env,user,path));if(device.revoked)return privateJson({error:'device_revoked'},403);
  const apiPath=path.replace(/^\/app(?:-api|\/api)/,'');
  if(apiPath==='/tournament-acceptance-list'&&request.method==='GET')return itfAcceptanceListResponse(env.ARCHIVE,url.searchParams.get('competitionId'),url.searchParams.get('gender'));
  if(apiPath==='/tournament-search'&&request.method==='GET'){try{const catalogue=await withItfAcceptanceAvailability(env.ARCHIVE,await searchTournaments(env.RUNTIME_DOCUMENTS,{query:url.searchParams.get('q')||'',cursor:url.searchParams.get('cursor')||'',circuit:url.searchParams.get('circuit')||'',competitionId:url.searchParams.get('competitionId')||''}));if(catalogue.tournament)await attachFitpConditions(env.ARCHIVE,[catalogue.tournament]);return privateJson(catalogue);}catch(error){return privateJson({error:'tournament_search_unavailable'},error.message==='invalid_tournament_cursor'?400:503);}}
  if(['/tournament-draw-links','/tournament-draw-view'].includes(apiPath)&&request.method==='GET'){try{const circuit=url.searchParams.get('circuit')||'',competitionId=url.searchParams.get('competitionId')||'';if(!(circuit==='itf'?/^J-[A-Z0-9]+-[A-Z]{3}-\d{4}-\d{3}$/i.test(competitionId):circuit==='tennis-europe'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(competitionId)))return privateJson({error:'invalid_draw_tournament'},400);const result=await searchTournaments(env.RUNTIME_DOCUMENTS,{circuit,competitionId});if(!result.tournament)result.tournament=await storedTournamentByNativeId(env.DB,circuit,competitionId);if(!result.tournament)return privateJson({error:'tournament_not_found'},404);if(apiPath==='/tournament-draw-view'){const target=officialItfDrawUrl(result.tournament,url.searchParams.get('event'));return target?Response.redirect(target,303):new Response('Tabellone non disponibile',{status:404});}const catalogue=await loadTournamentDrawCatalogue(result.tournament,{archive:env.ARCHIVE,db:env.DB,withParticipants:apiPath==='/tournament-draw-view'||url.searchParams.get('withParticipants')==='1'});return privateJson({...catalogue,draws:catalogue.draws.map(({matches,...draw})=>draw)});}catch{return privateJson({error:'tournament_draw_catalogue_unavailable'},503);}}
  if(apiPath==='/fitp-draw-links'&&request.method==='GET'){try{return privateJson(await readFitpLinksLite(env.ARCHIVE,url.searchParams.get('competitionId')||'',{withParticipants:url.searchParams.get('withParticipants')==='1'}))}catch(error){console.error('fitp_draw_links_failed',{competitionId:url.searchParams.get('competitionId')||'',reason:String(error.message||'unknown')});return privateJson({error:error.status===400?error.message:'fitp_draw_links_unavailable'},error.status||502)}}
  let group;try{group=playerListGroup(request.headers.get('X-CourtWatch-Group')||'main')}catch(error){return privateJson({error:error.message},400)}
  const membership=playerMembershipTable(group);
  const memberSelection=`SELECT courtwatch_id FROM ${membership} u WHERE user_id=? AND ${playerMembershipGuard(group)}`;
  if(apiPath==='/calendar-events'){
    if(request.method==='GET')return privateJson({events:await calendarEvents(env.DB,user.id,group)});
    if(!['POST','PATCH','DELETE'].includes(request.method))return privateJson({error:'method_not_allowed'},405);
    if(request.headers.get('Origin')!==url.origin)return privateJson({error:'origin_not_allowed'},403);
    const result=await writeCalendarEvent(request,env.DB,user.id,group,membership);return privateJson(result,result.status||200);
  }
  if(apiPath.startsWith('/documents/')&&request.method==='GET'){
    const name=apiPath.slice('/documents/'.length);if(!FRONTEND_DOCUMENTS.has(name))return privateJson({error:'document_not_allowed'},404);
    return privateJson(await env.RUNTIME_DOCUMENTS.get('dist/v3/'+name));
  }
  if(apiPath==='/courtwatch-player'){
    if(request.method==='POST'){
      if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return privateJson({error:'origin_not_allowed'},403);
      const body=await request.json().catch(()=>null);
      try{return privateJson(await timing.measure('addition',()=>addCourtWatchPlayer(env,user,{...body,group},{measure:timing.measure})))}catch(error){console.error('add_courtwatch_player_failed',error);return privateJson({error:missingOptionalTable(error)?'player_addition_initializing':error.message},missingOptionalTable(error)?503:error.status||500)}
    }
    if(request.method!=='DELETE')return privateJson({error:'method_not_allowed'},405);
    const playerId=String(url.searchParams.get('playerId')||'').trim();
    if(!playerId||playerId.length>160)return privateJson({error:'player_id_required'},400);
    const linked=await env.DB.prepare(`SELECT courtwatch_id FROM ${membership} WHERE user_id=? AND courtwatch_id=?`).bind(user.id,playerId).first();
    if(!linked)return privateJson({error:'player_not_in_your_list'},404);
    const removalPlan=buildIncrementalSyncPlan({current:[linked],incoming:[],keyOf:row=>row.courtwatch_id,sourceComplete:true});
    if(removalPlan.deletes.length)await env.DB.batch([
      ...(group==='main'?[env.DB.prepare('INSERT INTO user_app_player_removals(user_id,courtwatch_id,removed_at) VALUES(?,?,?) ON CONFLICT(user_id,courtwatch_id) DO UPDATE SET removed_at=excluded.removed_at').bind(user.id,playerId,new Date().toISOString())]:[]),
      env.DB.prepare(`DELETE FROM ${membership} WHERE user_id=? AND courtwatch_id=?`).bind(user.id,playerId)
    ]);
    return privateJson({removed:true,playerId,group});
  }
  if(apiPath==='/session'&&request.method==='GET')return privateJson({user:{id:user.id,email:user.email,displayName:user.display_name,role:user.role}});
  if(apiPath==='/opponent-profile'&&request.method==='GET'){const profileId=String(url.searchParams.get('profileId')||'').trim().slice(0,160),name=String(url.searchParams.get('name')||'').trim().slice(0,160),asOf=String(url.searchParams.get('asOf')||'').trim(),excludeMatchId=String(url.searchParams.get('excludeMatchId')||'').trim().slice(0,240),event=String(url.searchParams.get('event')||'').trim().slice(0,80);if(!name&&!profileId)return privateJson({error:'opponent_required'},400);const options={profileId,name,asOf,excludeMatchId,event,...(url.searchParams.get('sourceCircuit')==='fitp'&&/^\d{6,12}$/.test(profileId)?{sourceCircuit:'fitp'}:{}),measure:(stage,operation)=>timing.measure(stage,operation)};return url.searchParams.get('streamProfile')==='1'?progressiveOpponentProfile((onProfile,measure)=>universalOpponentHistory(env,{...options,onProfile,measure:(stage,operation)=>measure(stage,()=>options.measure(stage,operation))})):privateJson(await universalOpponentHistory(env,options))}
  if(apiPath==='/player-ranking'&&request.method==='GET'){const playerId=String(url.searchParams.get('playerId')||'').trim().slice(0,120),name=String(url.searchParams.get('name')||'').trim().slice(0,160);if(!playerId&&!name)return privateJson({error:'player_required'},400);return privateJson(await currentTennisEuropePlayerRanking(env,{playerId,name}))}
  if(apiPath==='/player-search'&&request.method==='GET'){const query=String(url.searchParams.get('q')||'').trim().slice(0,100);try{return privateJson({query,...(query.length>=2?await timing.measure('search',()=>searchPlayers(env,query,user.id,url.searchParams.get('cursor')||'')):{results:[],nextCursor:null})})}catch(error){if(error.status===400)return privateJson({error:error.message},400);throw error}}
  if(apiPath==='/known-match-results'&&request.method==='POST'){
    if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return privateJson({error:'origin_not_allowed'},403);
    const body=await request.json().catch(()=>null);
    try{return privateJson({group,matches:await knownMatchResults(env.DB,body?.matchIds)})}catch(error){if(error.status===400)return privateJson({error:error.message},400);throw error}
  }
  if(apiPath==='/player-list'&&request.method==='GET'){
    const list=await personalPlayerList(env.DB,user.id,group);
    const overrides=await optionalRows(env.DB.prepare("SELECT entity_type,entity_id,action,payload FROM manual_overrides WHERE active=1 AND entity_type='player' ORDER BY updated_at"));
    return privateJson({group,generatedAt:new Date().toISOString(),membershipIds:list.membershipIds,players:applyOverrides(list.players,overrides,'player').filter(p=>list.membershipIds.includes(p.id))});
  }
  if(apiPath==='/app-snapshot'&&request.method==='GET'){const coverageOnly=url.searchParams.get('coverageOnly')==='1';const acceptanceAvailability=coverageOnly?Promise.resolve([]):loadItfAcceptanceAvailability(env.ARCHIVE);const playerId=url.searchParams.get('playerId')||'',progressive=!url.searchParams.has('playerId')&&url.searchParams.get('streamRankings')==='1';
    const view=url.searchParams.get('view'),from=url.searchParams.get('from'),until=url.searchParams.get('until');
    const focusedRange=view?{from,until}:null;
    if(view&&(!['agenda','calendar'].includes(view)||playerId||!/^\d{4}-\d{2}-\d{2}$/.test(from||'')||!/^\d{4}-\d{2}-\d{2}$/.test(until||'')||!Number.isFinite(Date.parse(from))||!Number.isFinite(Date.parse(until))||new Date(from).toISOString().slice(0,10)!==from||new Date(until).toISOString().slice(0,10)!==until||from>until||Date.parse(until)-Date.parse(from)>62*86400000))return privateJson({error:'invalid_snapshot_range'},400);
    const fastPhase=progressive||Boolean(focusedRange);
    if(url.searchParams.has('playerId')&&(!playerId||playerId.length>160))return privateJson({error:'invalid_player'},400);
    const membershipIds=await timing.measure('membership',()=>appSnapshotMembership(env.DB,memberSelection,user.id));
    if(playerId&&!membershipIds.includes(playerId))return privateJson({error:'player_not_in_your_list'},404);
    const selection=memberSelection+(playerId?' AND courtwatch_id=?':''),selectionBinds=[user.id,...(playerId?[playerId]:[])];
    const [[players,tournaments,matches,manifest,overrides],added]=await Promise.all([
      timing.measure('base',()=>Promise.all([all(env,'app_players',`WHERE id IN (${selection}) ORDER BY seq`,selectionBinds),all(env,'app_tournaments',`WHERE player_id IN (${selection}) ORDER BY seq`,selectionBinds),all(env,'app_matches',`WHERE player_id IN (${selection}) ORDER BY seq`,selectionBinds),env.DB.prepare("SELECT * FROM generations WHERE id='current'").first(),optionalRows(env.DB.prepare("SELECT entity_type,entity_id,action,payload FROM manual_overrides WHERE active=1 AND NOT (entity_type='player' AND ?='main' AND EXISTS (SELECT 1 FROM user_app_player_removals r WHERE r.user_id=? AND r.courtwatch_id=manual_overrides.entity_id)) ORDER BY updated_at").bind(group,user.id))])),
      timing.measure('identity',()=>personalPlayerAdditions(env,user.id,group,playerId)).catch(error=>{if(!missingOptionalTable(error))throw error;return []})
    ]);
    const playerMap=new Map(players.map(player=>[player.id,player]));for(const player of added)playerMap.set(player.id,{...playerMap.get(player.id),...player});players.splice(0,players.length,...playerMap.values());
    const enrichment=await timing.measure('history_identities',()=>snapshotHistoryPlayers(env.DB,players,added));
    const historyPlayers=enrichment.players,nativePlayers=historyPlayers.map(p=>snapshotEntryPlayer(p,enrichment.configuredIds));
    const entryPlayers=snapshotFitpEntryPlayers(nativePlayers,players,enrichment.configuredIds);
    const historyProfile=historyReadProfile(env.DB),historyDb=historyReadDb(historyProfile.db);
    const readHistory=p=>enrichment.configuredIds.has(p.id)?personalItfHistory(historyDb,p):personalCircuitHistory(historyDb,p);
    const presentation=coverageOnly?null:tournamentPresentationContext(undefined,timing.measure,env.RUNTIME_DOCUMENTS);
    presentation?.prepare(tournaments);
    const prepare=rows=>{presentation?.prepare(rows);return rows};
    const recentHistoryFrom=focusedRange?.from||(progressive?new Date(Date.now()-14*86400000).toISOString().slice(0,10):null);
    const scopedData=await Promise.all([
      timing.measure('entries',()=>exactPersonalEntryProfiles(env.DB,entryPlayers).then(profiles=>boundedPlayerMap(entryPlayers,async player=>{
        const entries=await playerEntryTournaments(env,player,{entryRows:profiles.get(player.id)});
        return [player.id,prepare(entries)];
      }))),
      fastPhase?Promise.resolve([[],new Map()]):timing.measure('native_tournaments',()=>personalUnreleasedTournamentHistory(env.DB,added,nativePlayers).then(async rows=>{
        prepare(rows);
        return [rows,!coverageOnly&&rows.some(t=>t.circuit==='itf')?await itfTournamentMetadata(env):new Map()];
      })),
      timing.measure('match_history',async()=>{
        try{
          if(!playerId){
            const histories=await sharedPlayerHistories(historyProfile.db,historyPlayers,{configuredIds:enrichment.configuredIds,since:recentHistoryFrom,until:focusedRange?.until||null});
            for(const history of histories)prepare(history.tournaments);
            timing.record('hist_scope',0,`players=${historyPlayers.length} shared=1`);
            return histories;
          }
          return await boundedPlayerMap(historyPlayers,async player=>{
            const history=await historyProfile.player(()=>readHistory(player));prepare(history.tournaments);return history;
          });
        }finally{historyProfile.report(timing)}
      }),
      coverageOnly?null:timing.measure('rankings_read',()=>preparedTennisEuropeRankingData(env,[...new Set(players.map(p=>p.id))])).then(data=>({data}),error=>({error})),
      coverageOnly?null:timing.measure('fitp_metadata_read',()=>fitpMetadataRows(env.DB,players)),
      coverageOnly?null:timing.measure('birth_metadata_read',()=>playerBirthMetadataRows(env.DB,players)),
      coverageOnly?null:timing.measure('profile_mapping_read',()=>circuitProfileRows(env.DB,players))
    ]);
    // Full and single-player snapshots share independent reads and the same merge order.
    // Each player branch is bounded; no source is fetched twice.
    const entryProfiles=scopedData?null:await exactPersonalEntryProfiles(env.DB,entryPlayers);
    const entrySets=scopedData?new Map(scopedData[0]):null;
    for(const player of entryPlayers){
      const entries=scopedData?entrySets.get(player.id):await playerEntryTournaments(env,player,{entryRows:entryProfiles.get(player.id)});
      const live=mergePersonalLiveTournaments(tournaments,entries.map(t=>({...t,playerName:player.name})),player.id);
      tournaments.splice(0,tournaments.length,...live);
    }
    const registeredTournaments=tournaments.map(t=>({...t}));
    const unreleasedHistory=scopedData?scopedData[1][0]:await personalUnreleasedTournamentHistory(env.DB,added,nativePlayers);
    const officialItf=scopedData?scopedData[1][1]:unreleasedHistory.some(t=>t.circuit==='itf')?await itfTournamentMetadata(env):new Map();
    const allHistory=new Map(tournaments.map(t=>[`${t.playerId}|${t.circuit}|${t.competitionId}`,t]));
    for(const t of unreleasedHistory){const official=officialItf.get(String(t.competitionId||'').toUpperCase())||{};const key=`${t.playerId}|${t.circuit}|${t.competitionId}`;allHistory.set(key,mergePersonalHistoryTournament({...t,location:t.location||official.location||'',startDate:t.startDate||official.startDate||'',endDate:t.endDate||official.endDate||''},allHistory.get(key)));}
    tournaments.splice(0,tournaments.length,...allHistory.values());
    for(const player of historyPlayers){
      const history=scopedData?scopedData[2][historyPlayers.indexOf(player)]:await readHistory(player);
      const position=players.findIndex(p=>p.id===player.id);if(position>=0)players[position]=personalPlayerMetadata({...history.player,sourceCircuit:player.sourceCircuit});
      const tournamentMap=new Map(tournaments.map(t=>[`${t.playerId}|${t.circuit}|${t.competitionId}`,t]));
      for(const t of history.tournaments){const key=`${t.playerId}|${t.circuit}|${t.competitionId}`;tournamentMap.set(key,mergePersonalHistoryTournament(t,tournamentMap.get(key)));}
      tournaments.splice(0,tournaments.length,...tournamentMap.values());
      const matchMap=new Map(matches.map(m=>[`${m.playerId}|${m.matchId||m.id}`,m]));
      for(const m of history.matches)matchMap.set(`${m.playerId}|${m.matchId||m.id}`,mergeTennisEuropeProjection(matchMap.get(`${m.playerId}|${m.matchId||m.id}`),m));
      matches.splice(0,matches.length,...matchMap.values());
    }
    if(coverageOnly){
      const visiblePlayers=applyOverrides(players,overrides,'player').filter(p=>membershipIds.includes(p.id));
      const selected=new Set(visiblePlayers.map(p=>p.id));
      const manual=calendarEventTournaments(await calendarEvents(env.DB,user.id,group),selected);
      const visibleTournaments=[...applyOverrides(tournaments,overrides,'tournament').filter(t=>selected.has(t.playerId)),...manual];
      return privateJson({group,membershipIds,players:visiblePlayers.map(p=>({id:p.id})),tournaments:visibleTournaments.map(t=>({playerId:t.playerId,circuit:t.circuit,competitionId:t.competitionId,itfTournamentKey:t.itfTournamentKey,teTournamentId:t.teTournamentId,calendarEventId:t.calendarEventId,id:t.id}))});
    }
    const rankingProfiles=timing.measure('profile_links',()=>resolveCircuitProfiles(env.DB,players,scopedData[6]));
    const oopProfiles=await rankingProfiles;for(const player of players)player.circuitProfiles=oopProfiles.get(player)||player.circuitProfiles||[];
    try {const fitpRows=await timing.measure('fitp_oop',()=>fitpOopRows(env.ARCHIVE,players,tournaments));for(const row of fitpRows)matches.push(row);}catch{console.error('fitp_oop_unavailable');}
    const oop=await timing.measure('itf_oop',()=>readItfOop(env.ARCHIVE,players,p=>oopPlayerIdentities(p).find(x=>x.circuit==='itf')?.profileId||''));
    matches.splice(0,matches.length,...mergeItfOopMatches(matches,oop.matches));
    await timing.measure('itf_oop_labels',()=>enrichItfOopDrawLabels(env.DB,env.ARCHIVE,matches));
    const oopTournaments=new Map(tournaments.map(t=>[`${t.playerId}|${t.circuit}|${String(t.competitionId).toUpperCase()}`,t]));
    for(const t of oop.tournaments){const key=`${t.playerId}|itf|${t.competitionId}`;if(!oopTournaments.has(key))oopTournaments.set(key,t);}
    tournaments.splice(0,tournaments.length,...oopTournaments.values());
    const rankPlayers=async()=>{try{await timing.measure('rankings',async()=>{
      await applyPreparedTennisEuropeRankings(env,players,matches,[...new Set(players.map(p=>p.id))],scopedData?.[3]);
      const profiles=await rankingProfiles;for(const p of players)p.circuitProfiles=profiles.get(p)||p.circuitProfiles||[];
      await enrichItfJuniorRankings(env.DB,players,matches);
    });return true}catch(error){console.error('app_ranking_projection_failed',error);return false}};
    // Tournament presentation changes only tournaments; rankings and profile links
    // use the already merged players/matches, so neither must wait for catalogues.
    const [presented,,linkedProfiles,advancementSource]=await Promise.all([
      (progressive&&!focusedRange)?Promise.resolve(tournaments):timing.measure('presentation_wait',()=>(presentation?presentation.enrich(tournaments):enrichPersonalTournamentPresentation(tournaments,env.RUNTIME_DOCUMENTS))),
      progressive?undefined:rankPlayers(),rankingProfiles,
      env.DB.prepare("SELECT value FROM app_state WHERE key='tennis_europe_agenda_advancements'").first()
    ]);
    tournaments.splice(0,tournaments.length,...presented);
    await attachFitpConditions(env.ARCHIVE,tournaments,matches);
    annotateAgendaTimeZones(tournaments,matches);
    const agendaAdvances=agendaAdvancementRows(advancementSource?JSON.parse(advancementSource.value):[],players,matches);
    for(const player of players)player.circuitProfiles=linkedProfiles.get(player)||[];await enrichFitpMetadata(env.DB,players,scopedData[4]);await enrichPlayerBirthMetadata(env.DB,players,scopedData[5]);
    if(env.ARCHIVE?.get&&players.some(p=>!p.sex&&!p.gender))try{
      const categories=await fitpSinglesCategories(env.ARCHIVE);
      for(const player of players)if(!player.sex&&!player.gender&&['M','F'].includes(categories?.[player.id]))player.sex=categories[player.id];
    }catch{console.warn('fitp_singles_categories_unavailable');}
    const selectedIds=new Set(players.map(p=>p.id));const scoped=(rows,field)=>(playerId||group==='others')?rows.filter(row=>selectedIds.has(row[field])):rows;const manualRows=calendarEventTournaments(await calendarEvents(env.DB,user.id,group),selectedIds);const acceptanceIds=await acceptanceAvailability;const snapshot=()=>({group,...(playerId?{playerId}:{}),matchHistoryComplete:!fastPhase,matchHistoryRange:focusedRange||(fastPhase?{from:recentHistoryFrom,until:null}:null),membershipIds,generatedAt:manifest?.generated_at||new Date().toISOString(),schemaVersion:manifest?.schema_version||'',...(url.searchParams.get('oopDiagnostics')==='1'?{oopDiagnostics:oop.diagnostics}:{}),players:scoped(applyOverrides(players,overrides,'player'),'id'),tournaments:decorateItfAcceptanceAvailability([...scoped(applyOverrides(tournaments,overrides,'tournament'),'playerId').map(t=>personalLiveEntry(t)),...manualRows],acceptanceIds),matches:[...matches,...agendaAdvances]});return progressive?progressiveSnapshot(snapshot(),async()=>{if(!await rankPlayers())throw Error('rankings_unavailable');return snapshot()},{completeHistory:focusedRange?undefined:async(signal)=>{
      // Current registrations and recent Agenda are already on screen. Complete
      // the same authorized history in the same response, without another fetch.
      const [histories,unreleased]=await Promise.all([sharedPlayerHistories(historyProfile.db,historyPlayers,{configuredIds:enrichment.configuredIds,signal}),personalUnreleasedTournamentHistory(env.DB,added,nativePlayers)]);
      if(signal.aborted)throw Error('history_cancelled');
      const official=unreleased.some(t=>t.circuit==='itf')?await itfTournamentMetadata(env):new Map();
      const tournamentMap=new Map(registeredTournaments.map(t=>[`${t.playerId}|${t.circuit}|${t.competitionId}`,t]));
      const matchMap=new Map(matches.map(m=>[`${m.playerId}|${m.matchId||m.id}`,m])),newMatches=[];
      for(const t of unreleased){const metadata=official.get(String(t.competitionId||'').toUpperCase())||{},key=`${t.playerId}|${t.circuit}|${t.competitionId}`;tournamentMap.set(key,mergePersonalHistoryTournament({...t,location:t.location||metadata.location||'',startDate:t.startDate||metadata.startDate||'',endDate:t.endDate||metadata.endDate||''},tournamentMap.get(key)));}
      for(const history of histories){
        for(const t of history.tournaments){const key=`${t.playerId}|${t.circuit}|${t.competitionId}`;tournamentMap.set(key,mergePersonalHistoryTournament(t,tournamentMap.get(key)));}
        for(const m of history.matches){const key=`${m.playerId}|${m.matchId||m.id}`;if(!matchMap.has(key))newMatches.push(m);matchMap.set(key,mergeTennisEuropeProjection(matchMap.get(key),m));}
      }
      for(const t of oop.tournaments){const key=`${t.playerId}|itf|${t.competitionId}`;if(!tournamentMap.has(key))tournamentMap.set(key,t);}
      matches.splice(0,matches.length,...matchMap.values());
      await enrichItfOopDrawLabels(env.DB,env.ARCHIVE,newMatches);
      const completeTournaments=await(presentation?presentation.enrich([...tournamentMap.values()]):enrichPersonalTournamentPresentation([...tournamentMap.values()],env.RUNTIME_DOCUMENTS));
      await attachFitpConditions(env.ARCHIVE,completeTournaments,newMatches);
      tournaments.splice(0,tournaments.length,...completeTournaments);annotateAgendaTimeZones(tournaments,matches);
      return snapshot();
    }}):privateJson(snapshot())}
  if(apiPath==='/match-analysis-status'&&request.method==='GET'){const rows=await optionalRows(env.DB.prepare('SELECT match_key,updated_at FROM user_match_analyses WHERE user_id=? ORDER BY updated_at DESC').bind(user.id));return privateJson({matches:rows.map(row=>({matchKey:row.match_key,updatedAt:row.updated_at}))})}
  if(apiPath==='/match-analysis'){const matchKey=String(url.searchParams.get('matchKey')||'').trim().slice(0,240);if(request.method==='GET'){if(!matchKey)return privateJson({error:'match_key_required'},400);const row=await env.DB.prepare('SELECT match_key,analysis,updated_at FROM user_match_analyses WHERE user_id=? AND match_key=?').bind(user.id,matchKey).first();return privateJson(row?{matchKey:row.match_key,analysis:row.analysis,updatedAt:row.updated_at}:{matchKey,analysis:'',updatedAt:null})}if(request.method==='PUT'){const body=await request.json().catch(()=>null),key=String(body?.matchKey||'').trim().slice(0,240),analysis=String(body?.analysis||'').trim();if(!key||!analysis||analysis.length>20000)return privateJson({error:'invalid_analysis'},400);const now=new Date().toISOString();await env.DB.prepare('INSERT INTO user_match_analyses(user_id,match_key,analysis,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,match_key) DO UPDATE SET analysis=excluded.analysis,updated_at=excluded.updated_at').bind(user.id,key,analysis,now).run();return privateJson({matchKey:key,analysis,updatedAt:now})}if(request.method==='DELETE'){if(!matchKey)return privateJson({error:'match_key_required'},400);await env.DB.prepare('DELETE FROM user_match_analyses WHERE user_id=? AND match_key=?').bind(user.id,matchKey).run();return privateJson({success:true,matchKey})}return privateJson({error:'method_not_allowed'},405)}
  return privateJson({error:'not_found'},404)
}
function age(value){const ms=Date.now()-Date.parse(value||'');if(!Number.isFinite(ms))return'—';const minutes=Math.max(0,Math.round(ms/60000));return minutes<60?minutes+' min fa':minutes<1440?Math.round(minutes/60)+' h fa':Math.round(minutes/1440)+' g fa'}
function tone(status){const value=String(status||'').toLowerCase();return value==='success'||value==='green'||value.includes('complete')||value.includes('built')?'ok':value==='failure'||value==='cancelled'||value==='red'||value.includes('error')?'bad':'warn'}
async function adminRemote(view,env){const documents=adminRuntimeDocuments(env.DB,env.ARCHIVE);await documents.preload((ADMIN_REMOTE_FILES_BY_VIEW[view]||[]).map(file=>'dist/v3/'+file)).catch(()=>null);return loadAdminRemote({primaryBase:PUBLIC_DATA,files:ADMIN_REMOTE_FILES_BY_VIEW[view]||[],cache:null,fetcher:async url=>({ok:true,json:()=>documents.get(new URL(url).pathname.slice(1))})})}
function engineRow(label,status,generatedAt,detail,url=''){const title=url?`<a href="${esc(url)}" rel="noreferrer">${esc(label)}</a>`:esc(label);return `<tr><td><b>${title}</b></td><td><span class="pill ${tone(status)}">${esc(status||'non disponibile')}</span></td><td>${esc(age(generatedAt))}</td><td class="muted">${esc(detail||'—')}</td></tr>`}
const QUERY_TABLES={
  observed_players:{label:'Profili osservati',from:'observed_players',select:'*',search:'payload',fields:{display_name:'Nome',circuit:'Circuito',official_id:'ID ufficiale',monitored:'Monitorato',observations:'Osservazioni',last_observed_at:'Ultima osservazione'}},
  players:{label:'Giocatori canonici',from:'players',select:'*',search:'payload',fields:{display_name:'Nome',courtwatch_id:'Court Watch ID',active:'Attivo'}},
  tournaments:{label:'Tornei canonici',from:'tournaments',select:'*',search:'payload',fields:{circuit:'Circuito',source_tournament_id:'ID torneo',start_date:'Data inizio',end_date:'Data fine'}},
  entries:{label:'Presenze universali',from:'entries',select:'*',search:'payload',fields:{player_id:'Player ID',tournament_id:'Tournament ID',circuit:'Circuito',state:'Stato'}},
  player_tournaments:{label:'Relazione giocatore → tornei',from:'entries e JOIN players p ON p.id=e.player_id JOIN tournaments t ON t.id=e.tournament_id',select:"e.id,p.display_name AS player_name,p.courtwatch_id,t.circuit,t.source_tournament_id,json_extract(t.payload,'$.name') AS tournament_name,json_extract(t.payload,'$.location') AS tournament_location,t.start_date,t.end_date,e.state,e.payload",search:"(p.display_name || ' ' || t.payload)",fields:{'p.display_name':'Nome giocatore','p.courtwatch_id':'Court Watch ID','t.circuit':'Circuito',"json_extract(t.payload,'$.name')":'Nome torneo','t.source_tournament_id':'ID torneo','t.start_date':'Data inizio','t.end_date':'Data fine','e.state':'Stato'}},
  schedules:{label:'Programmazione',from:'schedules',select:'*',search:'payload',fields:{tournament_id:'Tournament ID',circuit:'Circuito',local_date:'Data'}},
  matches:{label:'Match',from:'matches',select:'*',search:'payload',fields:{tournament_id:'Tournament ID',circuit:'Circuito',played_date:'Data'}},
  results:{label:'Risultati',from:'results',select:'*',search:'payload',fields:{tournament_id:'Tournament ID',circuit:'Circuito',played_date:'Data'}},
  app_players:{label:'Giocatori visibili app',from:'app_players',select:'*',search:'payload',fields:{id:'Player ID',seq:'Ordine'}},
  app_tournaments:{label:'Tornei visibili app',from:'app_tournaments',select:'*',search:'payload',fields:{player_id:'Player ID',competition_id:'Competition ID',circuit:'Circuito',seq:'Ordine'}},
  app_matches:{label:'Match visibili app',from:'app_matches',select:'*',search:'payload',fields:{player_id:'Player ID',competition_id:'Competition ID',match_date:'Data',seq:'Ordine'}},
  app_users:{label:'Account utenti',from:'app_users',select:'*',search:'payload',fields:{email:'Email',display_name:'Nome',role:'Ruolo',status:'Stato',created_at:'Creato'}},
  user_player_profiles:{label:'Utenti → profili',from:'user_player_profiles',select:'*',search:'payload',fields:{user_id:'User ID',observed_source_key:'Profilo',relationship:'Relazione',alerts_enabled:'Notifiche'}},
  manual_overrides:{label:'Override manuali',from:'manual_overrides',select:'*',search:'payload',fields:{entity_type:'Tipo',entity_id:'Entity ID',action:'Azione',active:'Attivo',updated_at:'Aggiornato'}},
  admin_audit:{label:'Audit Admin',from:'admin_audit',select:'*',search:'new_payload',fields:{override_id:'Override ID',operation:'Operazione',created_at:'Creato'}}
};
const QUERY_OPERATORS={eq:'=',neq:'!=',contains:'LIKE',starts:'LIKE',gt:'>',gte:'>=',lt:'<',lte:'<='};
function adminQuerySpec(url,{exportMode=false}={}){
  const table=QUERY_TABLES[url.searchParams.get('table')]?url.searchParams.get('table'):'observed_players',cfg=QUERY_TABLES[table],clauses=[],binds=[],filters=[];
  const q=String(url.searchParams.get('q')||'').trim().slice(0,160);if(q){clauses.push(cfg.search+' LIKE ?');binds.push('%'+q+'%')}
  for(let i=1;i<=2;i++){const field=url.searchParams.get('f'+i),op=url.searchParams.get('op'+i),value=String(url.searchParams.get('v'+i)||'').trim().slice(0,160);if(!cfg.fields[field]||!QUERY_OPERATORS[op]||!value)continue;clauses.push(field+' '+QUERY_OPERATORS[op]+' ?');binds.push(op==='contains'?'%'+value+'%':op==='starts'?value+'%':value);filters.push({field,op,value})}
  const sort=cfg.fields[url.searchParams.get('sort')]?url.searchParams.get('sort'):Object.keys(cfg.fields)[0],direction=url.searchParams.get('direction')==='desc'?'DESC':'ASC',limit=exportMode?5000:[25,50,100].includes(Number(url.searchParams.get('limit')))?Number(url.searchParams.get('limit')):50,page=exportMode?1:Math.max(1,Number(url.searchParams.get('page'))||1),where=clauses.length?' WHERE '+clauses.join(' AND '):'';
  const countSql=table==='observed_players'&&!where?'SELECT COALESCE(MAX(rowid),0) AS n FROM observed_players':`SELECT COUNT(*) AS n FROM ${cfg.from}${where}`;
  return{table,cfg,q,filters,sort,direction,limit,page,where,binds,sql:`SELECT ${cfg.select} FROM ${cfg.from}${where} ORDER BY ${sort} ${direction} LIMIT ? OFFSET ?`,countSql}
}
async function executeAdminQuery(env,spec){const [count,result]=await Promise.all([env.DB.prepare(spec.countSql).bind(...spec.binds).first(),env.DB.prepare(spec.sql).bind(...spec.binds,spec.limit,(spec.page-1)*spec.limit).all()]);return{total:Number(count?.n||0),rows:result.results||[]}}
function queryString(url,changes={}){const p=new URLSearchParams(url.searchParams);for(const[k,v]of Object.entries(changes))v===null?p.delete(k):p.set(k,String(v));return p.toString()}
function csvValue(value){const text=typeof value==='object'&&value!==null?JSON.stringify(value):String(value??'');return '"'+text.replaceAll('"','""')+'"'}
async function adminQueryExport(request,env){const url=new URL(request.url),spec=adminQuerySpec(url,{exportMode:true}),data=await executeAdminQuery(env,spec),rows=data.rows.map(row=>{const out={...row};try{if(typeof out.payload==='string')out.payload=JSON.parse(out.payload)}catch{}return out}),format=url.searchParams.get('format')==='csv'?'csv':'json',stamp=new Date().toISOString().slice(0,10);if(format==='json')return new Response(JSON.stringify({table:spec.table,total:data.total,exported:rows.length,rows},null,2),{headers:{'Content-Type':'application/json; charset=utf-8','Content-Disposition':`attachment; filename="courtwatch-${spec.table}-${stamp}.json"`,'Cache-Control':'no-store'}});const columns=[...new Set(rows.flatMap(row=>Object.keys(row)))],csv=[columns.map(csvValue).join(','),...rows.map(row=>columns.map(c=>csvValue(row[c])).join(','))].join('\n');return new Response(csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="courtwatch-${spec.table}-${stamp}.csv"`,'Cache-Control':'no-store'}})}
function compactNumber(value){const n=Number(value||0);return Math.abs(n)>=1e9?(n/1e9).toFixed(2)+' mld':Math.abs(n)>=1e6?(n/1e6).toFixed(2)+' mln':Math.abs(n)>=1e3?Math.round(n).toLocaleString('it-IT'):String(Math.round(n))}
function usageMetricRow(label,metric,todayValue,unit='',kind='counter'){
  const unavailable=()=>`<tr><td><b>${esc(label)}</b></td><td colspan="5"><span class="pill warn">Dato non disponibile</span></td></tr>`;
  if(!metric)return kind==='storage'?unavailable():'';
  const storage=kind==='storage'||metric.kind==='storage';
  if(metric.available===false||storage&&(metric.total==null||!Number.isFinite(Number(metric.total))))return unavailable();
  // Also correct older R2 snapshots whose storage projection used a counter formula.
  if(storage)metric=storageUsageMetric(metric.total,metric.limit);
  const percent=Math.round(Number(metric.utilization||0)*100),projectedPercent=Math.round(Number(metric.projectedUtilization||0)*100),status=metric.status||'yellow',today=todayValue==null?'—':compactNumber(todayValue)+unit;
  const budget=metric.last24hBudget==null?'—':compactNumber(metric.last24hBudget)+unit;
  const projection=(storage?'Occupato: ':'')+compactNumber(metric.projected)+unit+' / '+compactNumber(metric.limit)+unit;
  const detail=storage?`${percent}% occupato`:`${percent}% ora · ${projectedPercent}% previsto`;
  return `<tr><td><b>${esc(label)}</b></td><td>${esc(compactNumber(metric.total))}${unit}</td><td>${esc(today)}</td><td>${esc(budget)}</td><td>${esc(projection)}</td><td><span class="pill ${tone(status)}">${esc(status)} · ${esc(detail)}</span></td></tr>`;
}
async function adminPage(request,env,ctx){
  const url=new URL(request.url),viewCandidate=url.pathname.split('/')[2]||'diagnostica',view=['diagnostica','cloudflare','id','itf','utenti'].includes(viewCandidate)?viewCandidate:'diagnostica',pageTitles={diagnostica:'Diagnostica',cloudflare:'Cloudflare',id:'ID',itf:'ITF',utenti:'Utenti e modifiche'};
  const playerIdSection=view==='id'?await unifiedIdentityReport(env,url):'';
  const diagnosticView=view==='diagnostica',userView=view==='utenti';
  const tables=diagnosticView?['players','tournaments','entries','schedules','app_players','app_tournaments','app_matches','manual_overrides','admin_audit','app_users','user_player_profiles']:userView?['app_users','user_player_profiles']:[];
  // Independent reads start together; each page waits only for its own data.
  const [generation,cloudflareUsage,countRows,presenceResult,devices,overrideRowsRaw,r2CurrentPointers,remote]=await Promise.all([
    diagnosticView?env.DB.prepare("SELECT * FROM generations WHERE id='current'").first():null,
    view==='cloudflare'&&env.ARCHIVE?(async()=>{try{const object=await env.ARCHIVE.get('monitoring/cloudflare-usage/current.json');return object?await object.json():null}catch(error){console.error('cloudflare_usage_read_failed',error);return null}})():null,
    optionalCounts(env,tables),
    diagnosticView?env.DB.prepare('SELECT circuit,COUNT(*) AS presences,COUNT(DISTINCT player_id) AS players FROM app_tournaments GROUP BY circuit').all():{results:[]},
    userView?(async()=>{try{return{rows:(await env.DB.prepare("SELECT device_id,label,first_seen,last_seen,last_path,status,revoked_at FROM app_user_devices WHERE user_id=? ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END,last_seen DESC").bind(ACCESS_OWNER.id).all()).results||[],warning:''}}catch(error){console.error('admin_devices_read_failed',error);return{rows:[],warning:'Registro dispositivi in inizializzazione'}}})():{rows:[],warning:''},
    userView?optionalRows(env.DB.prepare("SELECT id,entity_type,entity_id,action,payload,created_at,updated_at FROM manual_overrides WHERE active=1 ORDER BY updated_at DESC LIMIT 50")):[],
    diagnosticView&&env.ARCHIVE?Promise.all(['fitp/cache','tennis-europe/cache','itf/database'].map(async prefix=>{try{const object=await env.ARCHIVE.get(prefix+'/pointers/current.json');if(!object)return 0;await object.json();return 1}catch{return 0}})).then(values=>values.reduce((sum,value)=>sum+value,0)):0,
    adminRemote(view,env),
  ]);
  const generationCounts=(()=>{try{return JSON.parse(generation?.counts_json||'{}')}catch{return{}}})();
  const counts={...Object.fromEntries(countRows),observed_players:Number(generationCounts.observedPlayers||0)},presenceByCircuit=Object.fromEntries((presenceResult.results||[]).map(row=>[row.circuit,row]));
  const deviceRowsRaw=devices.rows,deviceRegistryWarning=devices.warning;
  const activeCutoff=Date.now()-15*60*1000,activeDevices=deviceRowsRaw.filter(row=>row.status==='active'&&Date.parse(row.last_seen)>=activeCutoff).length;
  const deviceRows=deviceRowsRaw.map(row=>{const active=row.status==='active'&&Date.parse(row.last_seen)>=activeCutoff,status=row.status==='revoked'?'revocato':active?'attivo':'inattivo';return `<tr><td><b>${esc(row.label||'Dispositivo')}</b><br><small><code>${esc(String(row.device_id||'').slice(0,8))}…</code></small></td><td>${esc(row.first_seen||'—')}</td><td>${esc(row.last_seen||'—')}</td><td><span class="pill ${row.status==='revoked'?'bad':active?'ok':'warn'}">${esc(status)}</span></td><td>${row.status==='active'?`<form method="post" action="/admin/device/revoke"><input type="hidden" name="deviceId" value="${esc(row.device_id)}"><button type="submit">Revoca</button></form>`:'—'}</td></tr>`}).join('')||'<tr><td colspan="5" class="muted">Nessun dispositivo registrato. Comparirà dopo il prossimo accesso all’app.</td></tr>';
  const overrideResult={results:overrideRowsRaw};
  const overrideRows=(overrideResult.results||[]).map(row=>`<tr><td>${esc(row.entity_type)}</td><td><code>${esc(row.entity_id)}</code></td><td><span class="pill ${row.action==='hide'?'bad':'ok'}">${esc(row.action)}</span></td><td>${esc(row.updated_at)}</td><td><form method="post" action="/admin/override/undo"><input type="hidden" name="overrideId" value="${esc(row.id)}"><button type="submit">Annulla</button></form></td></tr>`).join('')||'<tr><td colspan="5" class="muted">Nessun override attivo.</td></tr>';
  const docs=remote.docs,diag=docs['diagnostics.json']||{},sync=docs['sync_status.json']||{},fitp=docs['source_fitp_entries.json']||{},te=docs['tennis_europe_system_diagnostics.json']||{},itf=docs['itf_system_diagnostics.json']||{},itfSource=docs['source_itf_entries.json']||{},itfQueue=docs['itf_t1_queue_status.json']||{};
  const fresh=doc=>Date.now()-Date.parse(doc?.generatedAt||'')<36*3600*1000;
  const sources=generationCounts.observedSources||{},r2Checks={pointers:r2CurrentPointers===3,indexedSources:sources.fitp==='current'&&sources.tennisEurope==='current'&&sources.itf==='current'};
  const r2Certified=Object.values(r2Checks).every(Boolean),acquisitionFresh=[fitp,te,itfSource].every(fresh),r2Detail=`backup ${r2CurrentPointers}/3 puntatori current · indici FITP ${sources.fitp??'—'} · TE ${sources.tennisEurope??'—'} · ITF ${sources.itf??'—'}`,acquisitionDetail=`acquisizioni ${acquisitionFresh?'recenti':'da aggiornare'} · FITP ${fitp.participantSnapshots??'—'} snapshot · TE ${te.checks?.participantsRead??'—'} partecipazioni · ITF ${itfSource.participantsFound??'—'} partecipazioni`;
  const fitpAdminStatus=fresh(fitp)&&String(fitp.status||'').includes('complete')&&!(fitp.errors||[]).length?'green':fitp.status,itfT1=itf.checks?.tMinus1||{},itfAdminStatus=fresh(itf)&&itf.fullyCertified&&Number(itfT1.globalPendingPublication||0)===0&&Number(itfT1.globalPendingTechnical||0)===0&&!(itf.errors||[]).length?'green':itf.status;
  const engines=[
    engineRow('FITP',fitpAdminStatus,fitp.generatedAt,(presenceByCircuit.fitp?.presences??0)+' presenze · '+(presenceByCircuit.fitp?.players??0)+' giocatori · '+(fitp.participantSnapshots??'—')+' snapshot'),
    engineRow('Tennis Europe',te.status,te.generatedAt,(presenceByCircuit['tennis-europe']?.presences??0)+' presenze · '+(presenceByCircuit['tennis-europe']?.players??0)+' giocatori · '+(te.checks?.mapTournaments??'—')+' tornei'),
    engineRow('ITF',itfAdminStatus,itf.generatedAt,(itfSource.currentAcceptanceEntries??0)+' acceptance correnti monitorate · '+(itfSource.participantsFound??'—')+' partecipazioni osservate · '+(presenceByCircuit.itf?.presences??0)+' presenze in app'),
  ].join('');
  const workflowRows=WORKFLOWS.map(([label,file])=>{const pool=file==='courtwatch-v3-fitp-entries.yml'?[...(remote.fitpRuns||[]),...remote.runs]:file==='courtwatch-cloudflare-watchdog-deploy.yml'?[...(remote.watchdogRuns||[]),...remote.runs]:file==='courtwatch-v3-itf-safety-120d.yml'?[...(remote.itfSafetyRuns||[]),...remote.runs]:file==='courtwatch-v3-itf-live.yml'?[...(remote.itfAcceptanceRuns||[]),...remote.runs]:file==='courtwatch-v3-tennis-europe-live.yml'?[...(remote.tennisEuropeRuns||[]),...remote.runs]:file==='courtwatch-v3-itf-t-minus-one.yml'?[...(remote.itfT1Runs||[]),...remote.runs]:remote.runs,run=pool.find(x=>String(x.path||'').endsWith('/'+file));const observedAt=remote.workflowCheckedAt,observationFresh=Date.now()-Date.parse(observedAt||'')<30*60000,state=run?(observationFresh?(run.status==='completed'?run.conclusion:run.status):'verifica da aggiornare'):null;return `<tr><td><b>${esc(label)}</b></td><td><span class="pill ${tone(state)}">${esc(state||'non disponibile')}</span></td><td>${esc(age(run?.updated_at||run?.created_at))}</td><td>${run?.html_url?`<a href="${esc(run.html_url)}" rel="noreferrer">run ${esc(run.id)}</a>`:'—'}</td></tr>`}).join('');
  const failures=remote.runs.filter(x=>x.conclusion==='failure').slice(0,8);const failureRows=failures.length?failures.map(run=>`<li><a href="${esc(run.html_url)}" rel="noreferrer">${esc(run.name)} · run ${esc(run.id)}</a> <span class="muted">(${esc(age(run.updated_at))})</span></li>`).join(''):remote.workflowStatusAvailable?'<li class="okText">Nessun fallimento tra gli ultimi 50 run verificati.</li>':'<li>Storico workflow non disponibile: impossibile verificare i fallimenti.</li>';
  const diagnosticRows=(diag.items||[]).map(item=>engineRow(item.label,item.status,item.generatedAt||diag.generatedAt,item.detail,item.url||'')).join('');
  const reasonLabel={never_processed:'mai processato',incomplete_draw:'incompleto',empty_or_not_published:'vuoto/non pubblicato',draw_without_players:'tabellone senza giocatori',incapsula_blocked:'blocco Incapsula',technical_error:'errore tecnico',round_robin_incomplete:'Round Robin: gironi incompleti'};
  const queueUnknownCount=group=>Array.isArray(group?.tournaments)?group.tournaments.filter(row=>row.needsInventory||row.missingDraws===null||row.missingDraws===undefined).length:null;
  const queueUnknownLabel=group=>{const count=queueUnknownCount(group);return count===null?' · inventari da verificare: n/d':count?` · ${count} tornei con inventario da verificare`:''};
  const queueOfficialLink=row=>{let url;try{url=new URL(row.sourceUrl||'')}catch{}if(url?.protocol==='https:'&&url.hostname==='www.itftennis.com')return url.href;
    const links={'J-J30-MAD-2026-002':'https://www.itftennis.com/en/tournament/j30-antananarivo/mad/2026/j-j30-mad-2026-002/draws-and-results/','J-J30-MAD-2026-003':'https://www.itftennis.com/en/tournament/j30-antananarivo/mad/2026/j-j30-mad-2026-003/draws-and-results/'};return links[row.competitionId]||''};
  const queueTournamentIdentity=row=>{const link=queueOfficialLink(row),dates=[row.startDate,row.endDate].filter(Boolean).join(' – ');return `<b>${esc(row.tournamentName||row.competitionId)}</b><br><code>${esc(row.competitionId)}</code>${dates?`<br><small>${esc(dates)}</small>`:''}${link?`<br><a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Tabelloni ufficiali di questa edizione</a>`:''}`};
  const queueRows=rows=>(rows||[]).map(row=>{const missing=(row.missingEvents||[]).map(item=>{const label=reasonLabel[item.reasonCode]||item.reasonCode||'mancante',detail=item.detail&&item.detail!==label?` · ${item.detail}`:'';return `<div><code>${esc(item.event)}</code> · <b>${esc(label)}</b>${esc(detail)}${item.lastError?` · <code>${esc(item.lastError)}</code>`:''}</div>`}).join('')+(row.resolvedEvents||[]).map(item=>`<div><code>${esc(item.event)}</code> · <b>qualificazione singolare vuota risolta</b></div>`).join('')||(row.inventoryError?`inventario ${row.inventoryError==='empty_inventory'?'vuoto all’ultimo controllo; tabelloni non determinati, da ritentare':esc(row.inventoryError)}`:'—');return `<tr><td>${queueTournamentIdentity(row)}</td><td><span class="pill warn">${esc(row.status||'mancante')}</span></td><td>${esc(row.acquiredDraws??'—')}</td><td>${esc(row.missingDraws??'n/d')}</td><td>${missing}</td><td>${esc(row.checkedAt?age(row.checkedAt):'mai')}<br><small>${esc(row.checkedAt?new Date(row.checkedAt).toLocaleString('it-IT',{timeZone:'Europe/Rome'}):'')}</small></td></tr>`}).join('');
  const ordinaryQueueRows=queueRows(itfQueue.ordinary?.tournaments),extraordinaryQueueRows=queueRows(itfQueue.extraordinary?.tournaments);
  const itfQueueSection=`<section class="card"><h2>Completezza tabelloni ITF</h2><p class="muted">${esc(itfQueue.criterion||'Copertura tabelloni non disponibile')}</p><div class="summary"><span class="pill warn">ordinario ${esc(itfQueue.ordinary?.total??'—')} tornei · ${esc(itfQueue.ordinary?.missingDraws??'—')} tabelloni mancanti noti${esc(queueUnknownLabel(itfQueue.ordinary))}</span><span class="pill warn">straordinario ${esc(itfQueue.extraordinary?.total??'—')} tornei · ${esc(itfQueue.extraordinary?.missingDraws??'—')} tabelloni mancanti noti${esc(queueUnknownLabel(itfQueue.extraordinary))}</span><span class="pill warn">audit urgente ${esc(itfQueue.audit?.urgentUnverifiable??'—')} · conclusi non verificabili ${esc(itfQueue.audit?.concludedUnverifiable??'—')}</span><span class="pill warn">futuri in attesa ${esc(itfQueue.waiting?.total??'—')}</span><span class="pill ok">risolti ${esc(itfQueue.coverage?.resolved??'—')} tornei</span><span class="pill ok">aggiornato ${esc(age(itfQueue.generatedAt))}</span></div><h3>Ordinario</h3><table><thead><tr><th>Torneo</th><th>Status</th><th>Presi</th><th>Mancanti</th><th>Perché mancano</th><th>Controllo</th></tr></thead><tbody>${ordinaryQueueRows||'<tr><td colspan="6">Nessun torneo nella finestra ordinaria.</td></tr>'}</tbody></table><h3>Straordinario</h3><table><thead><tr><th>Torneo</th><th>Status</th><th>Presi</th><th>Mancanti</th><th>Perché mancano</th><th>Controllo</th></tr></thead><tbody>${extraordinaryQueueRows||'<tr><td colspan="6">Coda straordinaria vuota.</td></tr>'}</tbody></table></section>`;
  const dbRows=Object.entries(counts).map(([name,count])=>`<tr><td>${esc(name)}</td><td>${esc(count)}</td></tr>`).join('');
  const usageToday=(group,field)=>{const rows=cloudflareUsage?.[group]?.daily||[],row=rows.find(item=>item.date===new Date().toISOString().slice(0,10));return row?Number(row[field]||0):0};
  const usageRows=cloudflareUsage?[usageMetricRow('D1 letture',cloudflareUsage.d1?.rowsRead,usageToday('d1','rowsRead')),usageMetricRow('D1 scritture',cloudflareUsage.d1?.rowsWritten,usageToday('d1','rowsWritten')),usageMetricRow('D1 storage',cloudflareUsage.d1?.storage,null,' B','storage'),usageMetricRow('Workers richieste',cloudflareUsage.workers?.requests,usageToday('workers','requests')),usageMetricRow('Workers CPU',cloudflareUsage.workers?.cpu,usageToday('workers','duration'),' ms'),r2UsageRows(cloudflareUsage.r2,usageMetricRow,new Date().toISOString().slice(0,10)),usageMetricRow('R2 storage',cloudflareUsage.r2?.structure?.success===false?null:cloudflareUsage.r2?.storage,null,' B','storage'),observabilityUsageRows(cloudflareUsage.observability,usageMetricRow,new Date().toISOString().slice(0,10),esc)].join(''):'';
  const cloudflareUsageSection=cloudflareUsage?`<section class="card"><h2>Consumi Cloudflare</h2><div class="summary"><span class="pill ok">ciclo ${esc(cloudflareUsage.cycle?.start||'—')} → ${esc(cloudflareUsage.cycle?.end||'—')}</span><span class="pill warn">aggiornato ${esc(age(cloudflareUsage.generatedAt))}</span></div><table><thead><tr><th>Risorsa</th><th>Ciclo</th><th>Oggi</th><th>Budget/giorno residuo</th><th>Proiezione / soglia</th><th>Stato</th></tr></thead><tbody>${usageRows}</tbody></table><p class="muted">Snapshot orario conservato in R2: nessuna scrittura D1 del monitoraggio. Per D1 storage e R2 storage lo stato indica lo spazio occupato, senza proiezione mensile o budget giornaliero. R2 Standard: Class A e Class B hanno soglie mensili separate di 1 e 10 milioni. Le proiezioni sono stime analitiche; le operazioni non classificate restano segnalate separatamente. Egress R2 gratuito. Le importazioni D1 correnti usano hash e confronti SQL: i dati invariati vengono saltati. Il superamento dovuto a nuovi dati resta visibile nella proiezione, senza blocco automatico.</p><p class="muted">Observability Paid: dal 1 dicembre 2026 soglie separate di 50 GB acquisiti e 10 GB-mese conservati per ciclo; extra $0,25/GB e $0,10/GB-mese. Il piano Observability è indipendente da Workers Paid. I valori provengono dai consumi fatturabili di tutto l’account Cloudflare, aggiornati giornalmente dalla fonte e riletti dal normale audit orario. Il ciclo indicato sotto ogni voce è quello restituito da Cloudflare; la proiezione è una stima. GB-mese misura lo spazio conservato nel tempo, non lo spazio occupato in questo istante. Le soglie future non rappresentano addebiti applicati prima del 1 dicembre. Un dato non disponibile non vale zero e non certifica il rispetto della soglia. Il monitoraggio non modifica il piano, il campionamento o i log raccolti.</p></section>`:`<section class="card"><h2>Consumi Cloudflare</h2><span class="pill warn">snapshot non ancora disponibile</span><p class="muted">Comparirà dopo il primo audit orario salvato in R2.</p></section>`;
  const d1Age=age(generation?.generated_at),d1Tone=tone(generation?.status),remoteWarning=(remote.failures.length?`<p class="pill warn">Sorgenti non disponibili: ${remote.failures.map(item=>esc(item.file+' ('+item.error+')')).join(' · ')}</p>`:'')+(remote.stale.length?`<p class="pill warn">Ultima copia disponibile: ${remote.stale.map(item=>esc(item.file+' · '+age(item.cachedAt))).join(' · ')}</p>`:'');
  const itfRankingPanel=diagnosticView?await renderItfRankingDiagnostics(env.DB):'';
  const itfRankingCoveragePanel=view==='itf'?await renderItfRankingCoverage(env.DB):'';
  const itfOopLinkPanel=view==='itf'?'<section class="card"><h2>OOP ITF live</h2><p><a href="/admin/itf-oop">Giornate acquisite, blocchi e dati dei giocatori su R2</a></p></section>':'';
  const html=`<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Court Watch Control Center</title>${['diagnostica','id'].includes(view)?'':'<meta http-equiv="refresh" content="300">'}<style>:root{color-scheme:dark}html{scroll-behavior:smooth}body{font:15px/1.45 system-ui;background:#07111f;color:#e8eef7;margin:0}main{max-width:1120px;margin:auto;padding:24px}h1{margin:0 0 4px}nav{position:sticky;top:0;z-index:5;display:flex;gap:8px;flex-wrap:wrap;padding:10px 0;background:#07111fee;backdrop-filter:blur(8px)}nav a{padding:7px 10px;border:1px solid #29415d;border-radius:999px;text-decoration:none}.admin-page{display:none}body:has(.page-${view}) .page-${view}{display:block}.muted{color:#9fb0c5}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.card{background:#111f31;border:1px solid #29415d;border-radius:14px;padding:17px;margin:16px 0;overflow:auto}.grid .card{margin:0}table{width:100%;border-collapse:collapse}td,th{padding:9px;border-bottom:1px solid #29415d;text-align:left;vertical-align:top}.pill{display:inline-block;border-radius:999px;padding:3px 8px;font-size:12px;font-weight:750}.pill.ok{background:#113b2c;color:#74e4ad}.pill.warn{background:#463912;color:#ffd66b}.pill.bad{background:#491d24;color:#ff9da9}.okText{color:#74e4ad}a{color:#86c9ff}ul{padding-left:20px}form{display:flex;gap:10px;flex-wrap:wrap;align-items:end}.editForm label{display:flex;flex-direction:column;gap:4px}.editForm .wide{flex-basis:100%}.editForm textarea{width:min(760px,90vw)}input,select,button,textarea{font:inherit;color:#e8eef7;background:#07111f;border:1px solid #42617f;border-radius:8px;padding:8px}button{cursor:pointer}.records details{border-top:1px solid #29415d;padding:9px 0}.records summary{cursor:pointer;font-weight:700}.records pre{white-space:pre-wrap;word-break:break-word;background:#07111f;padding:10px;border-radius:8px;max-height:360px;overflow:auto}.summary{display:flex;gap:8px;flex-wrap:wrap}@media(max-width:760px){main{padding:12px}.grid{grid-template-columns:1fr}table{font-size:13px}td,th{padding:7px}}</style></head><body><main><h1>Court Watch Control Center · ${esc(pageTitles[view])}</h1><p class="muted">Diagnostica, Cloudflare, ID, ITF e utenti · protezione server-side · ${['diagnostica','id'].includes(view)?'aggiornamento manuale':'aggiornamento automatico ogni 5 minuti'}</p><nav><a href="/admin/diagnostica">Diagnostica</a><a href="/admin/cloudflare">Cloudflare</a><a href="/admin/id">ID</a><a href="/admin/itf">ITF</a><a href="/admin/utenti">Utenti</a></nav>${remoteWarning}<div class="admin-page page-diagnostica"><div id="diagnostica" class="grid"><section class="card"><h2>D1 operativo</h2><div class="summary"><span class="pill ${d1Tone}">${esc(generation?.status||'non inizializzato')}</span><span class="pill warn">${esc(d1Age)}</span></div><p>Generazione D1: ${esc(generation?.generated_at||'—')}</p><p>Generazione pubblica visualizzata: <b>${esc(sync.generatedAt||'—')}</b></p><p class="muted">Lo stato tecnico dei singoli circuiti è riportato nelle sezioni Motori e Workflow.</p><p>Schema: ${esc(generation?.schema_version||'—')}</p></section><section class="card"><h2>Copertura</h2><p>Dal: <b>${esc(sync.coverageFrom||'—')}</b></p><p>Giocatori: <b>${esc(sync.checks?.players??counts.app_players)}</b></p><p>Presenze visibili: <b>${esc(sync.checks?.tournamentEntries??counts.app_tournaments)}</b></p><p>Stato complessivo: <span class="pill ${tone(diag.overall)}">${esc(diag.overall||'—')}</span></p>${renderCoverageCauses(diag)}</section></div><section class="card">${itfRankingPanel}</section><section class="card"><h2>Motori</h2><table><thead><tr><th>Motore</th><th>Stato</th><th>Freschezza</th><th>Dettaglio</th></tr></thead><tbody>${engines}</tbody></table></section><section class="card">${renderCurrentWorkflows(docs['operational_status.json'])}</section><section class="card"><h2>Diagnostica applicativa</h2><table><thead><tr><th>Controllo</th><th>Stato</th><th>Generazione</th><th>Dettaglio</th></tr></thead><tbody>${diagnosticRows||'<tr><td colspan="4">Diagnostica non disponibile</td></tr>'}</tbody></table></section><div class="grid"><section class="card"><h2>Conteggi D1</h2><table><tbody>${dbRows}</tbody></table></section><section class="card"><h2>R2 backup</h2><span class="pill ${tone(r2Certified?'green':'red')}">${r2Certified?'backup certificato':'backup incompleto'}</span><p>${esc(r2Detail)}</p><p><span class="pill ${tone(acquisitionFresh?'green':'yellow')}">${esc(acquisitionDetail)}</span></p><p class="muted">Integrità del backup e freschezza dei motori sono controlli distinti. L’app legge esclusivamente D1.</p></section></div></div><div class="admin-page page-cloudflare">${cloudflareUsageSection}</div><div class="admin-page page-id">${playerIdSection}</div><div class="admin-page page-itf">${itfOopLinkPanel}${renderMetadataQueue(docs['itf_metadata_queue_status.json'],esc,age)}${itfRankingCoveragePanel}${itfQueueSection}</div><div class="admin-page page-utenti"><section class="card"><h2>Dispositivi connessi</h2><div class="summary"><span class="pill ok">${esc(activeDevices)} attivi</span><span class="pill warn">${esc(deviceRowsRaw.length)} registrati</span>${deviceRegistryWarning?`<span class="pill bad">${esc(deviceRegistryWarning)}</span>`:''}</div><p class="muted">Solo account Federico Quadri. “Attivo” indica una richiesta dell’app negli ultimi 15 minuti; il registro si aggiorna durante il normale utilizzo, senza polling.</p><table><thead><tr><th>Dispositivo</th><th>Prima connessione</th><th>Ultimo accesso</th><th>Stato</th><th></th></tr></thead><tbody>${deviceRows}</tbody></table></section><section id="utenti" class="card"><h2>Account utenti futuri</h2><div class="summary"><span class="pill warn">accesso pubblico non ancora attivo</span><span class="pill ok">schema D1 predisposto</span></div><p><b>Questa sezione non contiene i giocatori.</b> Gli account resteranno a zero finché non verranno attivati registrazione e login. Gli identificativi dei giocatori sono nella sezione ID.</p><p>La fondazione conserva utenti, ruoli e collegamenti ai profili senza inserire credenziali nel browser o nei file Git.</p><table><tbody><tr><td>Utenti registrati</td><td><b>${esc(counts.app_users??0)}</b></td></tr><tr><td>Collegamenti utente–giocatore</td><td><b>${esc(counts.user_player_profiles??0)}</b></td></tr><tr><td>Ruoli previsti</td><td>admin · operatore · utente</td></tr><tr><td>Prossimo requisito</td><td>provider di autenticazione, verifica email, sessioni server-side e recupero account</td></tr></tbody></table></section><section class="card"><h2>Modifiche manuali</h2><p>Gli override hanno priorità nella proiezione dell’app ma non modificano i dati grezzi dei motori.</p><form method="post" action="/admin/override" class="editForm"><label>Tipo <select name="entityType"><option value="player">Giocatore</option><option value="tournament">Torneo</option></select></label><label>ID stabile <input name="entityId" required maxlength="160" placeholder="es. evento-scolastico-2026"></label><label>Azione <select name="action"><option value="upsert">Aggiungi/aggiorna</option><option value="hide">Nascondi</option></select></label><label class="wide">Payload JSON <textarea name="payload" rows="8" placeholder='{"id":"evento-scolastico-2026","name":"Evento manuale","playerId":"martina-danesi","startDate":"2026-09-10","endDate":"2026-09-10","circuit":"manual"}'></textarea></label><button type="submit">Salva override</button></form><p class="muted">Per upsert il payload deve essere un oggetto JSON. Per hide può restare vuoto.</p><table><thead><tr><th>Tipo</th><th>ID</th><th>Azione</th><th>Aggiornato</th><th></th></tr></thead><tbody>${overrideRows}</tbody></table></section></div></main></body></html>`;
  return html.replace(/<div class="admin-page page-([a-z]+)">[\s\S]*?(?=<div class="admin-page page-|<\/main>)/g,(markup,page)=>page===view?markup:'');
}
function sameOriginPost(request){const url=new URL(request.url),origin=request.headers.get('origin');return origin===url.origin}
async function writeOverride(request,env,undo=false){
  if(!sameOriginPost(request))return new Response('Origine non valida',{status:403,headers:adminHeaders});
  const form=await request.formData(),now=new Date().toISOString();
  if(undo){const id=String(form.get('overrideId')||'');const current=await env.DB.prepare('SELECT * FROM manual_overrides WHERE id=? AND active=1').bind(id).first();if(!current)return new Response('Override non trovato',{status:404,headers:adminHeaders});const statements=[env.DB.prepare('UPDATE manual_overrides SET active=0,updated_at=? WHERE id=?').bind(now,id)];if(current.supersedes_id)statements.push(env.DB.prepare('UPDATE manual_overrides SET active=1,updated_at=? WHERE id=?').bind(now,current.supersedes_id));statements.push(env.DB.prepare('INSERT INTO admin_audit(id,override_id,operation,previous_payload,new_payload,created_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),id,'undo',current.payload||null,null,now));await env.DB.batch(statements);return Response.redirect(new URL('/admin/utenti',request.url),303)}
  const entityType=String(form.get('entityType')||''),entityId=String(form.get('entityId')||'').trim(),action=String(form.get('action')||''),raw=String(form.get('payload')||'').trim();if(!['player','tournament'].includes(entityType)||!entityId||entityId.length>160||!['upsert','hide'].includes(action))return new Response('Dati override non validi',{status:400,headers:adminHeaders});let payload=null;if(action==='upsert'){try{payload=JSON.parse(raw)}catch{return new Response('Payload JSON non valido',{status:400,headers:adminHeaders})}if(!payload||Array.isArray(payload)||typeof payload!=='object')return new Response('Il payload deve essere un oggetto JSON',{status:400,headers:adminHeaders});payload.id=payload.id||entityId;if(entityType==='player'&&!payload.name)return new Response('Il giocatore richiede il campo name',{status:400,headers:adminHeaders});if(entityType==='tournament'&&(!payload.name||!payload.playerId))return new Response('Il torneo richiede name e playerId',{status:400,headers:adminHeaders})}
  const previous=await env.DB.prepare('SELECT * FROM manual_overrides WHERE entity_type=? AND entity_id=? AND active=1').bind(entityType,entityId).first(),id=crypto.randomUUID(),encoded=payload?JSON.stringify(payload):null,statements=[];if(previous)statements.push(env.DB.prepare('UPDATE manual_overrides SET active=0,updated_at=? WHERE id=?').bind(now,previous.id));statements.push(env.DB.prepare('INSERT INTO manual_overrides(id,entity_type,entity_id,action,payload,active,supersedes_id,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?,?)').bind(id,entityType,entityId,action,encoded,previous?.id||null,now,now));statements.push(env.DB.prepare('INSERT INTO admin_audit(id,override_id,operation,previous_payload,new_payload,created_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),id,action,previous?.payload||null,encoded,now));await env.DB.batch(statements);return Response.redirect(new URL('/admin/utenti',request.url),303)
}
function applyOverrides(rows,overrides,type){
  const automatic=rows.map((row,index)=>({key:'base|'+index,row})),manual=new Map();
  for(const item of overrides.filter(x=>x.entity_type===type)){
    const key=String(item.entity_id);
    if(item.action==='hide'){manual.delete(key);continue}
    try{const patch=JSON.parse(item.payload||'{}'),old=manual.get(key)||{};manual.set(key,{...old,...patch,id:patch.id||key,manualOverrideId:key,manual:true})}catch{}
  }
  return[...automatic.map(item=>item.row),...manual.values()]
}
const R2_PREFIXES={fitp:'fitp/cache','tennis-europe':'tennis-europe/cache',itf:'itf/database'};
async function adminR2Page(request,env){if(!env.ARCHIVE)return new Response('Binding R2 non configurata',{status:503,headers:adminHeaders});const url=new URL(request.url),circuit=url.searchParams.get('circuit'),slot=url.searchParams.get('slot'),prefix=R2_PREFIXES[circuit];if(!prefix||!['current','backup-1','backup-2'].includes(slot))return new Response('Percorso R2 non valido',{status:400,headers:adminHeaders});const pointerObject=await env.ARCHIVE.get(prefix+'/pointers/'+slot+'.json');if(!pointerObject)return new Response('Puntatore R2 assente',{status:404,headers:adminHeaders});const pointer=await pointerObject.json(),generation=String(pointer.generation||'');if(!generation)return new Response('Generazione R2 non valida',{status:500,headers:adminHeaders});const objectPrefix=prefix+'/generations/'+generation+'/',listed=await env.ARCHIVE.list({prefix:objectPrefix,limit:1000}),rows=listed.objects.map(object=>`<tr><td><code>${esc(object.key)}</code></td><td>${esc(object.size)}</td><td>${esc(object.uploaded||'—')}</td><td><a href="/admin/r2/object?key=${encodeURIComponent(object.key)}">scarica</a></td></tr>`).join('')||'<tr><td colspan="4">Nessun oggetto.</td></tr>';return new Response(`<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>R2 ${esc(circuit)}</title><style>body{font:15px system-ui;margin:24px;background:#07111f;color:#e8eef7}a{color:#86c9ff}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #29415d;text-align:left}code{word-break:break-all}</style></head><body><p><a href="/admin">← Admin</a></p><h1>${esc(circuit)} · ${esc(slot)}</h1><pre>${esc(JSON.stringify(pointer,null,2))}</pre><table><thead><tr><th>Oggetto</th><th>Byte</th><th>Caricato</th><th></th></tr></thead><tbody>${rows}</tbody></table></body></html>`,{headers:adminHeaders})}
async function adminR2Object(request,env){if(!env.ARCHIVE)return new Response('Binding R2 non configurata',{status:503,headers:adminHeaders});const url=new URL(request.url),key=String(url.searchParams.get('key')||''),allowed=Object.values(R2_PREFIXES).some(prefix=>key.startsWith(prefix+'/generations/'));if(!allowed)return new Response('Oggetto R2 non consentito',{status:403,headers:adminHeaders});const object=await env.ARCHIVE.get(key);if(!object)return new Response('Oggetto R2 assente',{status:404,headers:adminHeaders});const name=key.split('/').pop()||'courtwatch-r2-object';return new Response(object.body,{headers:{'Content-Type':object.httpMetadata?.contentType||'application/octet-stream','Content-Disposition':`attachment; filename="${name.replace(/[^w.-]+/g,'_')}"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})}
function appSnapshot(players,tournaments,entries,schedules,manifest){
  const playerMap=new Map(players.map(p=>[p.id,p])),tournamentMap=new Map(tournaments.map(t=>[t.id,t]));
  const appPlayers=players.filter(p=>p.active!==false).map(p=>({id:p.courtwatchId,name:p.displayName,club:p.club||'',membershipCard:p.identifiers?.fitpMembershipCard||'',circuits:p.circuits||[]}));
  const appTournaments=entries.flatMap(e=>{const p=playerMap.get(e.playerId),t=tournamentMap.get(e.tournamentId);return p&&t?[{playerId:p.courtwatchId,playerName:p.displayName,competitionId:t.sourceTournamentId,name:t.name,location:t.location||'',startDate:t.startDate,endDate:t.endDate,officialStartDate:t.officialStartDate,status:e.state,entryStatus:e.state,entryPosition:e.acceptance?.position??null,calendarListLabel:e.acceptance?.label||'',sourceId:t.circuit,sourceName:t.circuit,circuit:t.circuit,sourceUrl:t.source?.url||''}]:[]});
  const appMatches=schedules.flatMap(s=>{const t=tournamentMap.get(s.tournamentId);return(s.playerIds||[]).map(id=>{const p=playerMap.get(id);return p&&t?{id:s.id,playerId:p.courtwatchId,playerName:p.displayName,competitionId:t.sourceTournamentId,tournamentName:t.name,date:s.localDate,time:s.localTime||'',court:s.court||'',status:s.status,opponent:s.opponentText||'',partner:s.partnerText||'',sourceId:t.circuit}:null}).filter(Boolean)});
  return{generatedAt:manifest.generated_at||new Date().toISOString(),schemaVersion:manifest.schema_version,players:appPlayers,tournaments:appTournaments,matches:appMatches};
}
export default{
  async fetch(request,env,ctx){
    env={...env,RUNTIME_DOCUMENTS:runtimeDocumentReader(env.DB,env.ARCHIVE)};
    try{
      const assetPath=new URL(request.url).pathname;
      if((['GET','HEAD'].includes(request.method)&&['/places/overture-it.json','/places/NOTICE.txt'].includes(assetPath))||['/v3.js','/v3.css'].includes(assetPath)||(['GET','HEAD'].includes(request.method)&&/^\/flags\/(?:[a-z]{2}|mx-flat)\.svg$/.test(assetPath)))return env.ASSETS.fetch(request);
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
      const warm=request.method==='GET'&&/^\/app(?:-api|\/api)\/(?:app-snapshot|opponent-profile)\/?$/.test(assetPath)&&env.MATCH_WARM_CACHE!=='off'&&ctx?.waitUntil;
      const metrics=warm?{hits:0,gets:0}:null;
      const profileMetrics=warm&&env.PROFILE_WARM_CACHE!=='off'?{hits:0,gets:0,coalesced:0}:null;
      env={...env,PROFILE_R2_READ_METRICS:profileMetrics};
      env={...env,DB:metrics?matchPayloadReadDb(env.DB,env.ARCHIVE,{hydrate:createMatchPayloadHydrator(env.ARCHIVE,metrics)}):matchPayloadReadDb(env.DB,env.ARCHIVE)};
      const url=new URL(request.url),path=url.pathname.replace(/\/$/,'');
      if(path==='/app'||path.startsWith('/app-api/')||path.startsWith('/app/api/')){
        const api=path.replace(/^\/app(?:-api|\/api)/,''),enabled=(request.method==='GET'&&(api==='/player-search'||api==='/app-snapshot'||api==='/opponent-profile'))||(request.method==='POST'&&api==='/courtwatch-player');
        const timing=playerLoadTiming(enabled);
        try{return timing.response(await timing.measure('total',()=>protectedApp(request,env,path,url,timing)));}
        finally{if(metrics&&(metrics.hits||metrics.gets))console.log('R2_MATCH_SNAPSHOT='+JSON.stringify(metrics));if(profileMetrics&&(profileMetrics.hits||profileMetrics.gets))console.log('R2_PROFILE_READS='+JSON.stringify(profileMetrics));}
      }
      if(path==='/admin/match-data-r2/read')return matchR2ReadResponse(request,env,{authorized:adminAuthorized(request,env)});
      if(path==='/admin'||path.startsWith('/admin/')||path==='/admin/query-export'||path==='/admin/override'||path==='/admin/override/undo'||path==='/admin/r2'||path==='/admin/r2/object'){if(!env.ADMIN_TOKEN)return new Response('Admin non configurata',{status:503,headers:adminHeaders});if(!adminAuthorized(request,env))return new Response('Autenticazione richiesta',{status:401,headers:{...adminHeaders,'WWW-Authenticate':'Basic realm="Court Watch Admin", charset="UTF-8"'}});if(path==='/admin/coverage'&&request.method==='GET'){
        try{
          const coverage=await loadObservedCoverage(async group=>{
            const endpoint=new URL('/app/api/app-snapshot?coverageOnly=1',url);
            const internal=new Request(endpoint,{headers:{'Cf-Access-Authenticated-User-Email':ACCESS_OWNER.email,'X-CourtWatch-Group':group}});
            const response=await protectedApp(internal,env,endpoint.pathname,endpoint);
            if(response.status!==200)throw Error('observed_coverage_projection_failed');
            return response.json();
          });
          return new Response(JSON.stringify({html:renderObservedCoverage(coverage),coverage}),{headers:{...adminHeaders,'Content-Type':'application/json; charset=utf-8'}});
        }catch(error){console.error('admin_observed_coverage_failed',error);return new Response(JSON.stringify({error:'Copertura corrente non disponibile'}),{status:503,headers:{...adminHeaders,'Content-Type':'application/json; charset=utf-8'}})}
      }if(path==='/admin/itf-oop'&&request.method==='GET')return new Response(await renderOopAdmin(env.ARCHIVE,url),{headers:adminHeaders});if(path==='/admin/automation')return changeAutomation(request,env,adminHeaders);if(path==='/admin/id'&&request.method==='POST'){if(request.headers.get('Origin')!==url.origin)return new Response('Origine non valida',{status:403,headers:adminHeaders});const id=url.searchParams.get('refreshSection');if(!['ids','review','birth'].includes(id))return new Response('Sezione non valida',{status:400,headers:adminHeaders});const ok=await refreshIdentitySection(env,url,id);return new Response(null,{status:303,headers:{...adminHeaders,Location:'/admin/id'+(ok?'':'?refreshFailed='+id)}});}if(path==='/admin/panels.js'&&request.method==='GET')return new Response(ADMIN_PANEL_SCRIPT,{headers:{...adminHeaders,'Content-Type':'text/javascript; charset=utf-8'}});if(path==='/admin'&&request.method==='GET')return Response.redirect(new URL('/admin/diagnostica',request.url),302);if(['/admin/diagnostica','/admin/cloudflare','/admin/id','/admin/itf','/admin/utenti'].includes(path)&&request.method==='GET'){const view=path.split('/')[2];if(view==='id'&&url.searchParams.get('refreshIdentity')==='1'){const refreshRequest=new Request(new URL('/admin/id?refreshIds=1',request.url),{headers:request.headers});const html=await savedAdminPage(refreshRequest,env,'id',()=>adminPage(refreshRequest,env));const updated=html.includes('data-identity-snapshot="1"')&&!html.includes('Aggiornamento non riuscito.')&&!html.includes('Questa lettura non è stata salvata');return new Response(JSON.stringify({updated,...(!updated?{reason:/data-identity-refresh-error="(ids|review|birth)"/.exec(html)?.[1]||(html.includes('Questa lettura non è stata salvata')?'save':'unknown')}: {})}),{status:updated?200:503,headers:{...adminHeaders,'Content-Type':'application/json; charset=utf-8'}})}if(view==='id'&&url.searchParams.get('birthExport')==='1'){const report=await loadObservedBirthAdmin(env.DB);return new Response(JSON.stringify(report,null,2),{status:report.available?200:503,headers:{...adminHeaders,'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="courtwatch-anni-mancanti.json"'}})}if(view==='id'&&url.searchParams.get('reviewExport')==='1'){const report=await loadIdentityReviewCases(env.DB,url);return new Response(JSON.stringify(report,null,2),{status:report.available?200:503,headers:{...adminHeaders,'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="courtwatch-identita-sospette.json"'}})}if(['id','diagnostica'].includes(view)&&url.searchParams.get('currentPanels')==='1')return adminPanelResponse(view,env,url,adminHeaders);const pageRequest=view==='id'?new Request(new URL('/admin/id',url),{headers:request.headers}):request;const page=await savedAdminPage(pageRequest,env,view,()=>adminPage(pageRequest,env));return new Response(view==='id'?await renderIdentitySections(env,url,page):attachAdminPanels(await automationControlPage(page,view,env),view,url),{headers:{...adminHeaders,...(['id','diagnostica'].includes(view)?{'Referrer-Policy':'same-origin'}:{}),'Content-Security-Policy':adminHeaders['Content-Security-Policy']+"; script-src 'self'; connect-src 'self'"}});}if(path==='/admin/query-export'&&request.method==='GET')return adminQueryExport(request,env);if(path==='/admin/r2'&&request.method==='GET')return adminR2Page(request,env);if(path==='/admin/r2/object'&&request.method==='GET')return adminR2Object(request,env);if(path==='/admin/override'&&request.method==='POST')return writeOverride(request,env,false);if(path==='/admin/override/undo'&&request.method==='POST')return writeOverride(request,env,true);if(path==='/admin/device/revoke'&&request.method==='POST')return revokeDevice(request,env);return new Response('Metodo non consentito',{status:405,headers:adminHeaders})}
      if(path==='/v1/match-analysis-status'&&request.method==='GET'){const rows=await optionalRows(env.DB.prepare('SELECT match_key,updated_at FROM match_analyses ORDER BY updated_at DESC'));return json({matches:rows.map(row=>({matchKey:row.match_key,updatedAt:row.updated_at}))})}
      if(path==='/v1/match-analysis'){
        if(!adminAuthorized(request,env))return json({error:'authentication_required'},401);
        const matchKey=String(url.searchParams.get('matchKey')||'').trim().slice(0,240);
        if(request.method==='GET'){if(!matchKey)return json({error:'match_key_required'},400);const row=await env.DB.prepare('SELECT match_key,analysis,updated_at FROM match_analyses WHERE match_key=?').bind(matchKey).first();return json(row?{matchKey:row.match_key,analysis:row.analysis,updatedAt:row.updated_at}:{matchKey,analysis:'',updatedAt:null})}
        if(request.method==='PUT'){const body=await request.json().catch(()=>null),key=String(body?.matchKey||'').trim().slice(0,240),analysis=String(body?.analysis||'').trim();if(!key||!analysis||analysis.length>20000)return json({error:'invalid_analysis'},400);const now=new Date().toISOString();await env.DB.prepare('INSERT INTO match_analyses(match_key,analysis,updated_at) VALUES(?,?,?) ON CONFLICT(match_key) DO UPDATE SET analysis=excluded.analysis,updated_at=excluded.updated_at').bind(key,analysis,now).run();return json({matchKey:key,analysis,updatedAt:now})}
        if(request.method==='DELETE'){if(!matchKey)return json({error:'match_key_required'},400);await env.DB.prepare('DELETE FROM match_analyses WHERE match_key=?').bind(matchKey).run();return json({success:true,matchKey})}
        return json({error:'method_not_allowed'},405)
      }
      if(request.method!=='GET')return json({error:'method_not_allowed'},405);
      if(path===''||path==='/health'){const row=await env.DB.prepare("SELECT * FROM generations WHERE id='current'").first();return json({service:'courtwatch-app-api',status:row?.status||'uninitialized',runtimeStorageReader:'r2-v1',generation:row||null})}
      if(path==='/v1/manifest'){const row=await env.DB.prepare("SELECT * FROM generations WHERE id='current'").first();return json(row||{},row?200:503)}
      if(path==='/v1/player-search'){const q=String(url.searchParams.get('q')||'').trim().slice(0,100);if(q.length<2)return json({players:[]});const result=await env.DB.prepare("SELECT payload FROM observed_players WHERE normalized_name LIKE ? OR display_name LIKE ? OR official_id LIKE ? ORDER BY monitored DESC,display_name LIMIT 25").bind('%'+q.toUpperCase()+'%','%'+q+'%','%'+q+'%').all();return json({players:parseRows(result)})}
      if(path==='/v1/players')return json({players:await all(env,'players','WHERE active=1 ORDER BY display_name')});
      if(path==='/v1/tournaments'){const circuit=url.searchParams.get('circuit');return json({tournaments:await all(env,'tournaments',circuit?'WHERE circuit=? ORDER BY start_date':'',circuit?[circuit]:[])})}
      if(path==='/v1/entries'){const playerId=url.searchParams.get('playerId');return json({entries:await all(env,'entries',playerId?'WHERE player_id=?':'',playerId?[playerId]:[])})}
      if(path==='/v1/app-snapshot'){const[players,tournaments,matches,manifest,overrides]=await Promise.all([all(env,'app_players','ORDER BY seq'),all(env,'app_tournaments','ORDER BY seq'),all(env,'app_matches','ORDER BY seq'),env.DB.prepare("SELECT * FROM generations WHERE id='current'").first(),optionalRows(env.DB.prepare("SELECT entity_type,entity_id,action,payload FROM manual_overrides WHERE active=1 ORDER BY updated_at"))]);return json({generatedAt:manifest?.generated_at||new Date().toISOString(),schemaVersion:manifest?.schema_version||'',players:applyOverrides(players,overrides,'player'),tournaments:applyOverrides(tournaments,overrides,'tournament'),matches})}
      return json({error:'not_found'},404);
    }catch(error){console.error(error);return json({error:'internal_error'},500)}
  },
};
