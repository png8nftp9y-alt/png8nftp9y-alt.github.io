import vm from 'node:vm';
import {tennisEuropeNativeId} from '../lib/opponent-linked-identity.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const source = await readFile(fileURLToPath(new URL('../../../v3.js', import.meta.url)), 'utf8');
const apiSource = await readFile(fileURLToPath(new URL('../src/index.js', import.meta.url)), 'utf8');
const opponentSources = await readFile(fileURLToPath(new URL('../lib/opponent-europe-sources.mjs', import.meta.url)), 'utf8');
const html = await readFile(fileURLToPath(new URL('../../../v3.html', import.meta.url)), 'utf8');
const canonical = value => String(value).replace(/\s+/g, '').replace(/"/g, "'");
const hasSource = marker => canonical(source).includes(canonical(marker));
const hasApiSource = marker => canonical(apiSource).includes(canonical(marker));

assert.doesNotMatch(source, /\bprompt\s*\(/, 'v3.js must not use native prompt dialogs');
assert.doesNotMatch(source, /\bconfirm\s*\(/, 'v3.js must not use native confirm dialogs');
for (const marker of [
  'function analysisEditor()',
  'function editMatchAnalysis(',
  'Analisi della partita',
  "loadingText.value='Caricamento…'",
  'aria-label="Testo analisi"',
  '>Salva<',
  '>Elimina<',
  "method:'PUT'",
  "method:'DELETE'",
  "location.origin+'/app/api'"
]) {
  assert.ok(hasSource(marker), `missing analysis UI marker: ${marker}`);
}
assert.ok(hasSource('playerRankingSummary(p)'), 'player profile must render both FITP and Tennis Europe rankings');
assert.doesNotMatch(source, /profileTitle\.append\(profileRankings\)/, 'player rankings must remain in the muted detail row');
assert.ok(hasSource("source==='tennis-europe'?tournamentTeRanking:source==='fitp'?playerRecord?.ranking:source==='itf'?rows.find(row=>row.playerItfRanking)?.playerItfRanking||playerRecord?.itfJuniorRanking:''"), 'tournament page must use the ranking appropriate to that tournament');
// Check rendered output rather than the old template spelling: future Europe
// rankings now use an asynchronously filled span between nationality and rank.
const headingLines=source.split('\n').filter(line=>line.includes('const playerHeading = '));
assert.equal(headingLines.length,1,'tournament participant heading must be unique');
const headingExpression=headingLines[0].trim().replace(/^const playerHeading = /,'').replace(/;$/,'');
for(const scenario of [
 {source:'tennis-europe',futureEurope:true,rank:'n°23 TE'},
 {source:'tennis-europe',futureEurope:true,rank:'NR'},
 {source:'tennis-europe',futureEurope:false,rank:'23'},
 {source:'fitp',futureEurope:false,rank:'2.7'},
 {source:'fitp',futureEurope:false,rank:'3.2',conditions:'INDOOR · SINTETICO',designation:'3'}
]) {
 const ctx={...scenario,playerConditions:scenario.conditions||'',europeCategories:['14'],group:{playerId:'player-test',playerName:'Test Person'},rows:[{designation:scenario.designation||'WC'}],playerRecord:{},europeCategories:['G14'],playerNationality:'UKR',playerRanking:scenario.rank,
  esc:value=>String(value??''),readablePerson:value=>value,readableText:value=>value,
  participantDesignation:row=>row?.designation||'',participantDesignationHtml:value=>value?'[DESIGNATION:'+value+']':'',nationalityHtml:value=>'[NATIONALITY:'+value+']',teRankHtml:value=>'[RANK:'+value+']',
  playerRankingCache:new Map([['player-test',{label:scenario.rank}]]),futureTournamentEuropeRanking:(_player,data)=>data.label};
 const rendered=vm.runInNewContext(headingExpression,ctx);
 assert.ok(!rendered.includes('tournamentConditions')&&!rendered.includes('INDOOR'));
 assert.ok(!rendered.includes('[DESIGNATION:3]'));
 const designation=rendered.indexOf('[DESIGNATION:WC]'),nationality=rendered.indexOf('[NATIONALITY:UKR]'),ranking=rendered.indexOf(scenario.rank,nationality);
 assert.ok(nationality>=0&&ranking>nationality,'tournament ranking order: '+JSON.stringify(scenario));
 assert.ok(scenario.source==='tennis-europe'||scenario.designation==='3'?designation<0:designation>=0,'tournament labels: '+JSON.stringify(scenario));
}
const labelStart=source.indexOf('function playerLabelHtml('), labelEnd=source.indexOf('function playerTeamHtml(',labelStart);
const labels=source.slice(labelStart,labelEnd);
assert.ok(!labels.includes('participantDesignationHtml') && labels.indexOf('nationalityHtml')<labels.indexOf('teRankHtml'), 'personal match rows show nationality/rank only; designations are Agenda-only');
assert.ok(hasSource('function tournamentSurfaceLabel(') && hasSource('[place,courtConditions].filter(Boolean).join'), 'agenda and player tournament headers must expose court conditions');
assert.ok(hasSource('m.opponentDesignations||m.opponentEntryTypes||m.opponentSeeds') && hasSource('participantDesignation(m,"player")'), 'all match views must normalize seed, WC and Q aliases');
assert.ok(hasSource('const projection=await projectionPromise'), 'the UI must wait for the authoritative projection instead of flickering to a partial fallback');
assert.ok(hasSource('retained=projected?.tennisEuropeRankings||projected?.tennisEuropeRanking?projected:previousPlayers.get(player.id)'), 'last known Tennis Europe rankings must survive a temporary projection gap');
const retentionContext = vm.createContext({circuit: match => match.circuit || "fitp", agendaKey: match => `${match.playerId}|${match.matchId || match.id}`});
vm.runInContext(source.slice(source.indexOf('function agendaKey('), source.indexOf('function clearDemographicFilters(')), retentionContext);
const retainedMatches = retentionContext.mergeKnownMatches(
  [{playerId: 'a', circuit: 'tennis-europe', id: 'historical', date: '2026-01-01', score: '6-4 6-3'}, {playerId: 'a', circuit: 'tennis-europe', id: 'current', score: '6-2 6-2'}],
  [{playerId: 'a', circuit: 'tennis-europe', id: 'current', score: ''}],
);
assert.equal(retainedMatches.length, 2, 'acquired matches must survive a partial projection without an age cutoff');
assert.equal(retainedMatches.find(match => match.id === 'current').score, '6-2 6-2', 'partial score fields must not erase known results');
assert.ok(hasSource('tennisEuropeRanking:retained.tennisEuropeRanking||retained.ranking'), 'JSON merge must preserve the FITP ranking');
assert.ok(hasApiSource('player.tennisEuropeRanking=labels.join'), 'API must expose Tennis Europe ranking separately');
assert.ok(hasApiSource("apiPath==='/player-ranking'") && hasApiSource('currentTennisEuropePlayerRanking') && hasSource('loadCurrentPlayerRanking(p)'), 'player page must read the current Tennis Europe ranking directly from D1');
assert.ok(hasSource('PLAYER_RANKING_CACHE') && hasSource('playerRankingCache.set(key,data)') && !hasSource('(ranking del ${displayDate(row.ranking_date)})'), 'player ranking must render immediately from its last live value without a parenthesized date');
assert.ok(hasApiSource("apiPath==='/player-search'") && hasApiSource('searchPlayers(env,query,user.id,url.searchParams.get') && hasSource('renderPlayerSearchPage(') && hasSource('playerSearchSuggestions'), 'players environment must provide global D1 search with suggestions and a results page');
assert.ok(hasApiSource('paginatedPlayerSearch(env.DB') && hasApiSource('resolveCircuitProfiles') && hasSource('page.nextCursor') && hasSource('Mostra altri'), 'search must include acquired players and expose pagination without joining homonyms by name alone');
assert.ok(hasSource('result.sources || []') && hasSource('Court Watch" : "", ...sourceLabels'), 'player search must render all merged profile sources');
assert.ok(hasApiSource('player.tennisEuropeRankingDates') && hasApiSource("if(player.tennisEuropeRankingDates[key]&&player.tennisEuropeRankingDates[key]>date)return"), 'API must retain the newest Tennis Europe ranking by date');
assert.ok(hasApiSource('applyPreparedTennisEuropeRankings') && hasApiSource('tennis_europe_current_player_rankings') && hasApiSource("app_ranking_projection_failed"), 'private snapshot must read prepared Tennis Europe projections and remain available if optional ranking enrichment fails');
assert.ok(hasApiSource('tennisEuropeNameKey') && hasApiSource('h.normalized_name LIKE ?') && hasApiSource('playersByName.get(tennisEuropeNameKey(row.normalized_name))'), 'current player rankings must resolve reversed Tennis Europe names');
assert.ok(hasSource('function renderOpponentProfile(') && hasSource('profile.ranking_date'), 'opponent page must expose the current ranking date');
assert.ok(hasSource('profile.category') && hasSource('follow.onclick = () => addCourtWatchPlayerFromUi({identity,name}, follow)'), 'opponent header must expose current age category and follow action');
assert.ok(hasSource('(ranking del ${displayDate(profile.ranking_date)})'), 'opponent ranking date must be parenthesized');
assert.ok(hasSource('function partnerHtml(') && hasSource('data-open-current-opponent'), 'partners must use current opponent-profile navigation');
assert.ok(hasSource('doublesPartnerLink'), 'doubles partners must remain bold');
assert.ok(hasSource('function loadOpponentHistory(') && hasSource('/opponent-profile?name='), 'opponent page must load current history with frozen match rankings');
assert.ok(hasSource('function opponentTournamentEventLinks(') && hasSource('opponentTournamentDraw'), 'opponent tournaments must link event badges to draws');
assert.ok(hasSource('gender: agendaGenderClass(match)') && hasSource('drawCode ${esc(event.gender)}'), 'opponent event badges must reuse agenda gender colors');
assert.ok(hasSource('matchup = `vs ${opponents || "Avversario da definire"}`') && hasSource('Doppio${partner === "__double__" ? "" : ` con ${partner}`}') && !hasSource('matchup = `${partners ? `con ${partners} ` : ""}vs ${opponents'), 'opponent doubles must show the partner only in the section heading');
assert.ok(hasApiSource("apiPath==='/opponent-profile'"), 'API must expose opponent history');
assert.ok(hasApiSource('universalOpponentHistory') && hasApiSource('opponentEntryTournaments') && hasApiSource('opponent_entry_profiles'), 'opponent profiles must merge Tennis Europe history with FITP and ITF tournament entries');
assert.ok(hasSource('function opponentTournamentAcceptanceLabel(') && hasSource('tournament.acceptanceCode') && hasSource('Acceptance list: ${esc(acceptanceLabel)}') && hasSource('sourceDot ${esc(source)}'), 'opponent profiles must distinguish entry-only FITP and ITF tournaments without inventing matches');
assert.equal(tennisEuropeNativeId('78'), '', 'draw-local numeric IDs cannot identify a Europe person');
assert.equal(tennisEuropeNativeId('12345678-1234-1234-1234-123456789ABC'), '12345678-1234-1234-1234-123456789abc', 'official GUIDs must be normalized');
assert.ok(hasSource('&profileId=') && hasApiSource('opponentEuropeSources') && hasApiSource('opponentSelfParticipant'), 'opponent history must use the ID-aware source and participant resolver');
assert.ok(opponentSources.includes('verifiedParticipantAliases') && opponentSources.includes('aliases.has(JSON.stringify([participant.match_id,participant.participant_key]))'), 'draw-local aliases require verified canonical evidence for the exact participant');
assert.ok(opponentSources.includes('source_player_id IN') && opponentSources.includes('normalized_name IN') && opponentSources.includes('candidateSql=native'), 'official ID seeks are primary; exact names are only the missing-ID fallback');
assert.ok(hasSource('const asOf = iso(new Date())') && !hasSource('&excludeMatchId='), 'opponent profile must always load through today without excluding the clicked match');
assert.ok(hasApiSource('tennisEuropePerspectiveScore(rawScore,self?.team_index)') && hasSource('opponentHistoryRoundLabel'), 'opponent study rows must orient scores to the viewed player and show full rounds');
assert.ok(!hasApiSource('tennisEuropePerspectiveScore(rawScore,winnerTeam)') && !source.includes('Aggiornato al'), 'opponent scores must never be forced into the winner perspective and profile must not show an updated-at label');
assert.ok(hasSource('data-follow-opponent>Aggiungi giocatore') && hasSource('opponentTournamentDateLabel'), 'opponent history must show follow prompt and tournament dates');
assert.ok(hasApiSource('tennis_europe_match_ranking_snapshots WHERE match_id IN') && hasApiSource('snapshotFor(player,row.match_id)'), 'opponent-of-opponent rankings must use frozen match snapshots');
assert.ok(hasSource('opponentHistoryPersonLink') && hasSource('openCurrentOpponent(') && hasSource('#opponent-profile'), 'every non-CourtWatch participant must support recursive profile navigation');
const opponentPrefetchSetup=source.slice(source.indexOf('function bindParticipantNavigation('),source.indexOf('function incompleteCompletedScore(',source.indexOf('function bindParticipantNavigation(')))+source.slice(source.indexOf('function preloadOpponentHistory('),source.indexOf('async function loadOpponentHistory(',source.indexOf('function preloadOpponentHistory(')));
assert.ok(hasSource('preloadOpponentHistory(') && hasSource('opponentHistoryRequests = new Map()') && hasSource('pointerenter') && !opponentPrefetchSetup.includes('requestIdleCallback'), 'clickable opponent profiles must use targeted prefetch and share in-flight requests without a request storm');
assert.ok(hasSource('opponentPrefetchActive<2') && hasSource('savedEntries(OPPONENT_HISTORY_CACHE)') && hasSource('queueOpponentPreload('), 'opponent pages must use at most two intent-triggered background requests and persistent cache');
const startup = canonical(source.slice(source.lastIndexOf('restoreCachedProjectionBeforeFirstRender();')));
const startupSteps = ['restoreCachedProjectionBeforeFirstRender();', 'wire();', 'wireAccount();', 'opponentDurableRestore=restoreDurableOpponents();', 'const restoring=Promise.all([restoreDurableProjection(),opponentDurableRestore]);', 'initialProjectionRequest=load(null,null,true);', 'route();'].map(step => startup.indexOf(canonical(step)));
assert.ok(startupSteps.every((position, index) => position >= 0 && (!index || position > startupSteps[index - 1])), 'startup must begin durable restore and API without awaiting disk before routing');
assert.ok(!startup.includes(canonical('await Promise.all([restoreDurableProjection(),restoreDurableOpponents()]);')) && !startup.includes(canonical('await opponentDurableRestore')) && hasSource('version !== (state.completeProjectionVersion || 0)'), 'disk restore must not block startup or overwrite a newer API projection');
assert.ok(hasSource('else if(currentOpponent)') && hasSource('data-retry-opponent') && hasSource('controller.abort(),15000'), 'opponent routes must survive manual refresh and failed history loads must be bounded and retryable');
assert.ok(hasSource("if (!/^#opponent(?:-profile)?\\//.test(location.hash)) load()") && hasSource("if (/^#opponent(?:-profile)?\\//.test(location.hash))"), 'opponent profiles must not rerender during the periodic refresh');
assert.ok(hasApiSource('normalized_name IN') && hasApiSource("nameKey(row.normalized_name)===playerNameKey") && !hasApiSource('participantTokens'), 'opponent participants must resolve frozen rankings through indexed exact D1 lookups');
assert.ok(!hasSource('Caricamento storico…') && hasSource('if(prepared){') && hasSource('renderOpponentHistory(prepared)'), 'prepared opponent profiles must render immediately without a visible loading state');
assert.ok(hasSource('ACTIVE_OPPONENT_CACHE') && hasSource('savedActiveOpponent(requestKey)') && hasSource('saveActiveOpponent(requestKey,data)'), 'the active opponent profile must survive a full page refresh without becoming empty');
assert.ok(hasApiSource('tournament.drawFormat') && hasApiSource('retirementReason') && hasSource('Rit.') && hasApiSource("?' Rit.':''") && hasApiSource('self?.is_winner!=null') && hasApiSource("match.score||match.result") && hasSource('completeSet = high >= 6') && hasApiSource('completeSet=high>=6'), 'RR payload evidence, valid tennis sets and API-visible retirement labels must be preserved');
assert.ok(hasSource('KAZ: "KZ"') && hasSource('flags/${flagFile}.svg'), 'Kazakhstan nationality must render its flat flag asset');
assert.ok(hasSource('<h3>Tornei</h3>') && hasSource('m.roundName, m.stage, m.phase, m.group'), 'player page heading and extended RR recognition must be present');
assert.ok(hasSource('matchResultText') && hasSource('data-follow-opponent') && hasSource('incompleteCompletedScore'), 'retirement formatting and opponent follow control must be present');
assert.ok(hasSource('nextCalendarMonth') && hasSource('retirementStatus') && hasSource('completedBy'), 'independent next month and extended retirement evidence must be present');
assert.ok(hasSource('if (!matchResultText(m)) return ""') && (hasSource('matchResultText(m) ? `<p class="result') || hasSource('result = matchResultText(m)')), 'all public match views must render score fallback and retirement labels');
assert.ok(hasSource('/^round\\s*\\d+$/i.test(round)'), 'numbered round-robin rounds must render as RR in opponent history');
assert.ok(hasApiSource('partners=people.filter') && hasSource('Doppio${partner === "__double__" ? "" : ` con ${partner}`}'), 'doubles partner must appear in the section heading and not before vs');
assert.ok(hasApiSource("const targets=[...new Set(matches.flatMap"), 'match snapshot must backfill participant rankings by date');
assert.ok(hasSource('https://te.tournamentsoftware.com/tournament/'), 'opponent tournament name must link to its official homepage');
assert.ok(hasSource('bindParticipantNavigation($("profileContent"))'), 'profile and tournament pages must bind participant links');
assert.ok(hasSource('opponentHistoryCourtWatch') && hasSource('bindParticipantNavigation(body)'), 'CourtWatch players in opponent history must open their full profile');
assert.ok(hasSource('function dedupeAgendaMatches('), 'agenda deduplication function must exist');
const agendaContext={URL,circuit:m=>m.circuit,agendaCourtMatchNumber:m=>Number(m.courtMatchNumber)||0,sameAgendaMatch:(a,b)=>Boolean(a.matchId)&&a.matchId===b.matchId};
vm.createContext(agendaContext);
const agendaStart=source.indexOf('function dedupeVerifiedEuropeResults('),agendaEnd=source.indexOf('function agendaMatchRows(',agendaStart);
assert.ok(agendaStart>=0&&agendaEnd>agendaStart,'agenda deduplication block must exist');
vm.runInContext(source.slice(agendaStart,agendaEnd),agendaContext);
const sharedMatch={matchId:'shared-test',circuit:'tennis-europe',date:'2026-10-13'};
assert.equal(agendaContext.dedupeAgendaMatches([{...sharedMatch,playerId:'one'},{...sharedMatch,playerId:'two'}]).length,1,'agenda must deduplicate shared CourtWatch matches');
assert.equal(agendaContext.dedupeAgendaMatches([{...sharedMatch,playerId:'one'},{...sharedMatch,matchId:'different',playerId:'two'}]).length,2,'agenda must retain distinct matches');
const resultUi=vm.createContext({matchResultText:()=> '6-4 6-3',circuit:()=> 'tennis-europe',
 courtWatchPlayerByName:name=>name==='B'?{name}:null,readablePerson:String,esc:String});
vm.runInContext(source.slice(source.indexOf('function agendaResultHtml('),source.indexOf('function plainOpponentHtml(')),resultUi);
const sharedResult={playerName:'A',opponentOptions:['B'],advances:true};
assert.match(resultUi.agendaResultHtml(sharedResult,{}),/sharedCourtWatchResult.*Vincitore: A · Risultato: 6-4 6-3/);
assert.match(resultUi.agendaResultHtml({...sharedResult,partner:'C',opponentOptions:['B','D'],advances:false},{isDouble:true}),/sharedCourtWatchResult.*Vincitori: B \/ D · Risultato: 6-4 6-3/);
assert.ok(hasSource('courtWatchOpponent') && hasSource('opponentPlayerLink'), 'opponent styling must distinguish CourtWatch players');
assert.ok(hasApiSource("profileKey=prefix+'ProfileIds'") && hasApiSource("dateKey=prefix+'RankingDates'"), 'API must expose opponent ranking identity and date');
assert.ok(hasApiSource('stableProfileId?await optionalRows') && hasApiSource('profileRows=stableProfileId?profileById:await optionalRows') && hasApiSource('profile,tournaments:') && hasSource('profileRanking.textContent'), 'opponent header must reject draw-local numeric IDs and keep a known official ID without a same-name fallback');
assert.ok(hasApiSource('surface:tournament.surface') && hasApiSource('environment:tournament.environment') && hasSource('tournamentSurfaceLabel(tournament)'), 'opponent tournaments must expose their own surface and environment');
assert.ok(hasApiSource('tennisEuropeTournamentMetadata(env)') && hasApiSource('officialTournament.surface') && hasApiSource('officialTournament.indoorOutdoor'), 'opponent tournaments must recover official conditions outside the CourtWatch projection');
assert.ok(hasSource('[data-home-route]') && hasSource('primaryView = location.hash.match') && hasSource('${primaryView}View'), 'home must route to dedicated players, calendar and agenda pages');
assert.ok(hasSource('quickSectionNav') && hasSource('renderWeeklyAgenda()') && hasSource('agendaGoToday'), 'internal views must expose quick navigation, weekly tournaments and today return');
assert.ok(hasSource('function matchHistoryRowHtml(') && hasSource('opponentHistoryMatch unifiedMatchRow matchWithAnalysis') && hasSource('matchHistorySectionsHtml(matches)'), 'player and tournament matches must share the opponent-history row structure');
assert.ok(hasSource('function groupedMatchSections(') && hasSource('matchTypeHeading') && hasSource('opponentHistoryMatchSectionsHtml'), 'player, tournament and opponent pages must group singles and doubles');
assert.ok(hasSource('function fullMatchRoundLabel(') && hasSource('Qualification round ${Math.max') && hasSource('matchRoundFull'), 'all match pages must use full round labels and ordinal qualification rounds');
assert.ok(hasSource('/bonus\\s*draw/i.test(source)') && hasSource('Bonus ${value}'), 'bonus draws must prefix the complete round label');
assert.ok(!hasSource('<span class="matchType">${matchType}</span>'), 'grouped match rows must not repeat the match type');
assert.ok((html.match(/<button\b[^>]*\bdata-switch-player-group(?:\s|>)/g) || []).length === 1 && html.includes('class="brandGroup"') && hasSource('X-CourtWatch-Group') && hasSource('GROUP_CACHE_SUFFIX'), 'Altri must share routes with a scoped persistent player list and caches');
assert.ok(hasSource('Acceptance list: '), 'scheduled Tennis Europe tournaments must label the acceptance list');
assert.ok(hasSource('querySelectorAll(".unifiedMatchRow")') && hasSource('class="result ${outcome}"') && hasSource('$("brandHome").onclick'), 'tournament counters must read unified rows and the brand must return home');
assert.ok(!hasSource('$("resetHome")') && hasSource('String(a.startDate || "").localeCompare'), 'home label must be absent and weekly tournaments must be ordered');
assert.doesNotMatch(apiSource, /player\.ranking=labels\.join/, 'Tennis Europe ranking must not overwrite FITP ranking');
console.log(JSON.stringify({ analysisUi: 'green', nativePrompt: false, nativeConfirm: false, actions: ['read', 'save', 'update', 'delete'] }));
