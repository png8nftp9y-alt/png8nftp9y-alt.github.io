import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {personalLiveEntry,mergePersonalLiveTournaments,mergePersonalHistoryTournament,personalProfileTournaments,personalTournamentWithdrawn} from '../lib/personal-live-entry.mjs';
test('all personal TE and ITF additions use the same live MD/Q/A acceptance labels',()=>{
 for(const circuit of ['tennis-europe','itf'])for(const code of ['MD','Q','A']){
  const t=personalLiveEntry({circuit,acceptanceCode:code,acceptancePosition:7});
  assert.equal(t.calendarListLabel,code+'-7');assert.equal(t.acceptancePosition,7);
 }
});
test('each snapshot updates labels immediately and preserves matches/tournament identity without writes',()=>{
 const old={playerId:'cw-person',competitionId:'T',circuit:'tennis-europe',calendarListLabel:'A-12',acceptancePosition:12,matches:[{id:'m'}]},entry={competitionId:'T',circuit:'tennis-europe',acceptanceCode:'Q',acceptancePosition:3};
 const first=mergePersonalLiveTournaments([old],[entry],'cw-person');assert.equal(first.length,1);assert.equal(first[0].calendarListLabel,'Q-3');assert.equal(first[0].matches[0].id,'m');
 const second=mergePersonalLiveTournaments(first,[{...entry,acceptanceCode:'MD',acceptancePosition:2}],'cw-person');assert.equal(second[0].calendarListLabel,'MD-2');
 const absent=mergePersonalLiveTournaments(second,[{...entry,acceptanceCode:'Q',acceptancePosition:null}],'cw-person');assert.equal(absent[0].calendarListLabel,'Q');assert.equal(absent[0].acceptancePosition,null);
 assert.equal(mergePersonalLiveTournaments(absent,[{...entry,acceptanceCode:'',acceptancePosition:null}],'cw-person')[0].calendarListLabel,'');
});
test('withdrawals remain withdrawn and unknown positions are never fabricated as zero',()=>{
 assert.equal(personalLiveEntry({circuit:'itf',acceptanceCode:'W',acceptancePosition:null}).status,'withdrawn');
 for(const position of [undefined,null,'',0,-1,'invalid'])assert.equal(personalLiveEntry({circuit:'itf',acceptanceCode:'MD',acceptancePosition:position}).calendarListLabel,'MD');
 assert.equal(personalLiveEntry({circuit:'fitp',entryStatus:'iscritto'}).calendarListLabel,undefined);
});
test('protected personal snapshot merges current labels and history cannot replace acceptance fields',()=>{
 const source=readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
 assert.ok(source.includes('mergePersonalLiveTournaments(tournaments,entries.map('));
 assert.ok(source.includes("tournamentMap.set(key,mergePersonalHistoryTournament(t,tournamentMap.get(key)))"));
});
test('certified draw presence survives acceptance refresh, scoped to player circuit and tournament',()=>{
 const old={playerId:'one',competitionId:'T',circuit:'tennis-europe',calendarState:'draw_confirmed',entryStatus:'official_draw',calendarListLabel:''};
 const entries=[{competitionId:'T',circuit:'tennis-europe',acceptanceCode:'MD',acceptancePosition:2},{competitionId:'future',circuit:'tennis-europe',acceptanceCode:'Q',acceptancePosition:4},{competitionId:'T',circuit:'itf',acceptanceCode:'A',acceptancePosition:3}];
 const merged=mergePersonalLiveTournaments([old],entries,'one');assert.equal(merged[0].calendarListLabel,'');assert.equal(merged[0].calendarState,'draw_confirmed');assert.equal(merged[1].calendarListLabel,'Q-4');assert.equal(merged[2].calendarListLabel,'A-3');
 assert.equal(mergePersonalLiveTournaments([old],[entries[0]],'two')[1].calendarListLabel,'MD-2');
 assert.equal(personalLiveEntry({...entries[0],drawUrl:'https://example.org/draw'}).calendarListLabel,'MD-2');
});

test('FITP withdrawal behavior remains unchanged',()=>{
for(const circuit of ['fitp']){
 const prior={playerId:'one',circuit,competitionId:'T',calendarState:'draw_confirmed',entryStatus:'official_draw'};
 const withdrawn=mergePersonalLiveTournaments([prior],[{competitionId:'T',circuit,entryStatus:'withdrawn'}],'one')[0];
 assert.equal(withdrawn.entryStatus,'withdrawn');assert.equal(withdrawn.status,'withdrawn');
 assert.equal(mergePersonalHistoryTournament(prior,withdrawn).entryStatus,'withdrawn');
 assert.equal(personalLiveEntry({...prior,acceptanceCode:'W'}).entryStatus,'withdrawn');
}
});

test('Calandra W-7 acceptance cannot hide certified WC draw presence, in either merge order',()=>{
 for(const circuit of ['tennis-europe','itf']){
  const draw={playerId:'calandra',circuit,competitionId:'304541B6-24C6-45A9-806E-633242627228',calendarState:'draw_confirmed',entryStatus:'official_draw',designation:'WC'};
  const acceptance={...draw,calendarState:'pre_tournament_acceptance',entryStatus:'confirmed_on_acceptance_list',acceptanceCode:'W',acceptancePosition:7,acceptanceList:'Withdrawn',status:'withdrawn'};
  const results=[mergePersonalHistoryTournament(draw,acceptance),mergePersonalLiveTournaments([draw],[acceptance],'calandra')[0],personalLiveEntry({...acceptance,calendarState:'draw_confirmed'})];
  for(const row of results){assert.equal(row.entryStatus,'official_draw');assert.notEqual(row.status,'withdrawn');assert.equal(row.acceptanceList,'');assert.equal(row.acceptanceCode,'');assert.equal(row.calendarListLabel,'');assert.equal(row.designation,'WC');}
  assert.equal(personalLiveEntry(acceptance).status,'withdrawn');
 }
});
test('FITP automatic cancellation remains outside the international permanent-proof rule',()=>{
 for(const cancellation of [{cancelled:true},{canceled:true},{tournamentStatus:'cancelled'},{status:'cancelled'}]){
  const row=personalLiveEntry({circuit:'fitp',calendarState:'draw_confirmed',entryStatus:'official_draw',...cancellation});assert.equal(row.status,'withdrawn');
 }
});

const lemon='F95FA871-82B3-4EED-BB3B-343B40EE6132';
async function projectedProfile(profile,{circuit='fitp',card='7796082617'}={}){
 const source=readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
 const start=source.indexOf('async function opponentEntryTournaments('),end=source.indexOf('async function playerEntryTournaments(',start);
 assert(start>=0&&end>start);
 const ctx={normalizeTennisEuropeName:v=>v.toLowerCase(),tennisEuropeNameVariants:v=>[v],tennisEuropeNameKey:v=>v.toLowerCase(),selectOpponentEntryProfiles:rows=>rows,readOpponentProfilePayload:async row=>row.payload,personalProfileTournaments,Date,Map};
 vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);
 return ctx.opponentEntryTournaments({ARCHIVE:{}},{profileId:card,name:'Observed Player',includePast:true,sourceCircuit:circuit,exactIdentity:true,exactRows:[{circuit,source_player_id:card,normalized_name:'observed player',payload:JSON.stringify(profile)},{circuit,source_player_id:'another-card',normalized_name:'observed player',payload:JSON.stringify({tournaments:[],withdrawnTournaments:[{competitionId:'FOREIGN'}]})}]});
}
test('real API reader carries Burato Lemon Bowl withdrawal through stale calendar and subsequent history merges',async()=>{
 const profile={tournaments:[],withdrawnTournaments:[{competitionId:lemon,name:'Lemon Bowl',startDate:'2026-12-09',endDate:'2027-01-06',withdrawnAt:'2026-12-20T02:52:21.918Z'}]};
 const incoming=await projectedProfile(profile);assert.equal(incoming.length,1);assert.equal(incoming[0].competitionId,lemon);assert.equal(incoming[0].status,'withdrawn');assert.equal(incoming[0].entryStatus,'withdrawn');
 const stale={playerId:'burato',circuit:'fitp',competitionId:lemon,entryStatus:'iscritto'};
 const result=mergePersonalLiveTournaments([stale],incoming,'burato');assert.equal(result.length,1);assert(personalTournamentWithdrawn(result[0]));
 assert(personalTournamentWithdrawn(mergePersonalHistoryTournament(stale,result[0])));
});
test('same general withdrawal projection works for arbitrary players and tournaments, scoped to native identity',async()=>{
 for(const [playerId,competitionId] of [['gelli','A4B13AF8-5F76-4ACE-8706-5FB6424BE986'],['arbitrary-player','ARBITRARY-EVENT']]){
  const rows=await projectedProfile({tournaments:[],withdrawnTournaments:[{competitionId}]});
  const current=[{playerId,circuit:'fitp',competitionId:competitionId.toLowerCase(),entryStatus:'iscritto'},{playerId:'other',circuit:'fitp',competitionId,entryStatus:'iscritto'},{playerId,circuit:'fitp',competitionId:'KEEP',entryStatus:'iscritto'},{playerId,circuit:'tennis-europe',competitionId,entryStatus:'official_draw'}];
  const result=mergePersonalLiveTournaments(current,rows,playerId);assert.equal(result.length,4);assert(personalTournamentWithdrawn(result.find(t=>t.playerId===playerId&&t.circuit==='fitp'&&t.competitionId.toUpperCase()===competitionId)));
  assert.equal(result.filter(personalTournamentWithdrawn).length,1);assert.equal(rows.some(t=>t.competitionId==='FOREIGN'),false);
 }
});
test('withdrawal overrides an obsolete positive row for the same FITP event without changing saved payload',async()=>{
 const profile={tournaments:[{competitionId:lemon.toLowerCase(),entryStatus:'iscritto'}],withdrawnTournaments:[{competitionId:lemon,withdrawnAt:'2026-12-20T00:00:00Z'}]},before=JSON.stringify(profile);
 const rows=await projectedProfile(profile);assert.equal(rows.length,1);assert(personalTournamentWithdrawn(rows[0]));assert.equal(JSON.stringify(profile),before);
});
test('verified FITP re-entry with no remaining withdrawal marker replaces stale withdrawn presentation',async()=>{
 const rows=await projectedProfile({tournaments:[{competitionId:lemon,entryStatus:'iscritto'}],withdrawnTournaments:[]});
 const result=mergePersonalLiveTournaments([{playerId:'person',circuit:'fitp',competitionId:lemon,status:'withdrawn',entryStatus:'withdrawn',cancelled:true}],rows,'person');
 assert.equal(result.length,1);assert.equal(result[0].entryStatus,'iscritto');assert.equal(personalTournamentWithdrawn(result[0]),false);
});
test('unavailable or absent profile evidence cannot manufacture a FITP withdrawal',()=>{
 const current=[{playerId:'person',circuit:'fitp',competitionId:'KEEP',entryStatus:'iscritto'}];
 assert.deepEqual(mergePersonalLiveTournaments(current,personalProfileTournaments({},'fitp'),'person'),current);
});
test('international profile projections ignore FITP-only withdrawal metadata',()=>{
 for(const circuit of ['itf','tennis-europe']){
  const profile={tournaments:[{competitionId:'KEEP',entryStatus:'official_draw'}],withdrawnTournaments:[{competitionId:'FOREIGN'}]};
  assert.equal(personalProfileTournaments(profile,circuit),profile.tournaments);
 }
});
