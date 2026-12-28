import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
const slice=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start);assert(start>=0&&end>start,a);return source.slice(start,end)};
function matchContext(){
 const c={circuit:m=>m.circuit||'fitp',URL,Date,Map,Set,agendaCourtMatchNumber:m=>m.courtMatchNumber||null};vm.createContext(c);
 vm.runInContext(slice('function agendaKey(','function clearDemographicFilters(')+slice('function dedupeVerifiedEuropeResults(','function agendaMatchRows(')+slice('function mergeOpponentHistory(','function opponentHistoryEpoch('),c);return c;
}
const base={playerId:'tigani',circuit:'tennis-europe',competitionId:'867E61DA-051E-42C7-B7D6-9CDFE5EE74D9',date:'2026-10-25',event:'BD14 - Boys Doubles 14 Main Draw',drawUrl:'https://te.tournamentsoftware.com/sport/draw.aspx?id=867E61DA-051E-42C7-B7D6-9CDFE5EE74D9&draw=5',round:'Final'};
const stale={...base,matchId:'te|867E61DA|20261025|BD14|Final|105-18',partner:'',opponent:'Mattia Bongiovanni',opponentTeProfileIds:['18'],status:'scheduled',score:'',result:'',outcomeConfirmed:false};
const final={...base,matchId:'te|867E61DA|20261025|BD14|Final|64-93-105-18',partner:'Mattia Bongiovanni',partnerTeProfileIds:['875ca69e-f501-479c-8159-a6ce76f27a39'],opponent:'Tomas Gabor / Jakub Kyncl',opponentOptions:['Tomas Gabor','Jakub Kyncl'],status:'completed',score:'6-1 6-4',result:'6-1 6-4',won:true,outcomeConfirmed:true};
const oldR16={...final,matchId:'old-r16',date:'2026-10-22',round:'Round of 16',opponent:'Teo Barteau / Marc Jacob Kiselev',opponentOptions:['Teo Barteau','Marc Jacob Kiselev'],status:'scheduled',score:'',result:'',outcomeConfirmed:false};
const realR16={...final,matchId:'real-r16',date:'2026-10-22',round:'Round of 16',opponent:'Leo Robas / Arthur Ulmann-Roggi',opponentOptions:['Leo Robas','Arthur Ulmann-Roggi'],score:'6-1 6-1',result:'6-1 6-1'};
test('real Vilas stale partner-final and stale R16 cannot reappear when cached and fresh player data merge',()=>{
 const c=matchContext(),old=[stale,oldR16],fresh=[final,realR16],before=JSON.stringify([old,fresh]);
 for(const rows of [[old,fresh],[fresh,old]]){
  const result=c.mergeKnownMatches(...rows);assert.deepEqual(Array.from(result,m=>m.matchId).sort(),[final.matchId,realR16.matchId].sort());
  const projection=c.normalizeMatchProjection({matches:result,agenda:[...old,...fresh]});assert.equal(projection.matches.length,2);assert.equal(projection.agenda.length,2);assert.equal(projection.matches.find(m=>m.matchId===final.matchId).partner,'Mattia Bongiovanni');
 }
 assert.equal(JSON.stringify([old,fresh]),before);
});
test('opponent cache merge removes the same bad copies while preserving partner, score and historical rankings',()=>{
 const c=matchContext(),project=m=>({...m,partners:m.partner?[{name:'Samuel Tigani',profileId:'3692d252-43b5-43eb-801a-83cd853bc620',ranking:247}]:[],opponents:m===stale?[{name:'Samuel Tigani',profileId:'3692d252-43b5-43eb-801a-83cd853bc620'}]:m.opponentOptions.map(name=>({name}))});
 const t={circuit:'tennis-europe',competitionId:base.competitionId,startDate:'2026-10-17'};
 const old={profile:{ranking:192},tournaments:[{...t,matches:[project(stale),project(oldR16)]}]},fresh={tournaments:[{...t,matches:[project(final),project(realR16)]}]};
 for(const data of [c.mergeOpponentHistory(old,fresh),c.mergeOpponentHistory(fresh,old)]){assert.equal(data.tournaments[0].matches.length,2);assert.equal(data.profile.ranking,192);assert(data.tournaments[0].matches.every(m=>m.partners[0].name==='Samuel Tigani'));}
 assert.equal(c.reconcileOpponentDoublesHistory({tournaments:[{...t,matches:[project(stale),project(final)]}]}).tournaments[0].matches.length,1);
});
test('doubles repair protects other days, draws, people, singles, manual, partial, round-robin and ambiguous results',()=>{
 const c=matchContext();assert.equal(c.reconcileEuropeDoublesCopies([stale]).length,1);
 for(const patch of [{date:'2026-10-24'},{drawId:'7',drawUrl:''},{playerId:'someone-else'},{competitionId:'different'},{event:'BS14',draw:'BS14'},{round:'Semi final'},{manual:true},{manualEvent:true},{score:'3-2'},{roundRobin:true},{opponent:'Another Partner'},{opponentTeProfileIds:['11111111-1111-1111-1111-111111111111']}] ){
  assert.equal(c.reconcileEuropeDoublesCopies([{...stale,...patch},final]).length,2,JSON.stringify(patch));
 }
 assert.equal(c.reconcileEuropeDoublesCopies([stale,{...final,score:'3-2',status:'in_progress',outcomeConfirmed:false}]).length,2);
 assert.equal(c.reconcileEuropeDoublesCopies([stale,final,{...final,matchId:'conflict',score:'6-0 6-0'}]).length,3);
 assert.equal(c.reconcileEuropeDoublesCopies([stale,final,{...final,matchId:'same-result'}]).length,2);
});
function calendarContext(){
 const players=[{id:'galbiati',name:'Riccardo Galbiati',birthYear:2010,sex:'M'},{id:'rossoni',name:'Virginia Rossoni',birthYear:2016,sex:'F'},{id:'brambilla',name:'Paolo Brambilla',birthYear:2009,sex:'M'},{id:'u18f',name:'Under Eighteen Female',birthYear:2009,sex:'F'},{id:'unknown',name:'Unknown'}];
 const c={PLAYER_DEMOGRAPHICS:{},restoredUi:{selected:players.map(p=>p.id),knownPlayerIds:players.map(p=>p.id)},restoredMonth:new Date('2026-12-01T12:00:00Z'),restoredAgenda:new Date('2026-12-28T12:00:00Z'),restoredCategories:['U18'],URL,Date,Map,Set,readablePerson:x=>x||'',active:t=>t.status!=='withdrawn',effectiveAcceptanceLabel:()=>'',tournamentKey:t=>t.competitionId,circuitRank:()=>0};
 vm.createContext(c);vm.runInContext('const CATEGORY_VALUES=["U10","U12","U14","U16","U18","O18"];'+slice('const state = {','let calendarHeightObserver')+';this.state=state;'+slice('function playerDemographics(','function renderFilters(')+slice('function groups(','function renderCalendar('),c);
 c.state.sexFilter='F';c.state.data={players,tournaments:players.map(p=>({playerId:p.id,competitionId:'shared',name:'Tournament'}))};return c;
}
test('Under18 female excludes Galbiati, Rossoni and Brambilla even with stale all-player selection',()=>{
 const c=calendarContext();assert.deepEqual(Array.from(c.calendarEligiblePlayers(),p=>p.id),['u18f']);
 const grouped=c.groups();assert.equal(grouped.length,1);assert.deepEqual(Array.from(grouped[0].playerIds),['u18f']);assert.equal(c.groups(false)[0].playerIds.length,5);
 c.applyDemographicSelection();assert.deepEqual(Array.from(c.state.selected),['u18f']);
});
test('membership and demographic enrichment preserve filters; new incompatible members never become selected',()=>{
 const c=calendarContext(),male={id:'new-m',name:'New Male',birthYear:2009,sex:'M'},female={id:'new-f',name:'New Female',birthYear:2009,sex:'F'};
 const players=[...c.state.data.players,male,female];c.state.reconcileSelection(players);assert.deepEqual(Array.from(c.state.selected).sort(),['new-f','u18f']);
 players.find(p=>p.id==='new-f').birthYear=2013;c.state.reconcileSelection(players);assert.deepEqual(Array.from(c.state.selected),['u18f']);
 const pending={id:'pending',name:'Pending'};c.state.reconcileSelection([...players,pending]);assert(!c.state.selected.has('pending'));
 pending.sex='F';pending.birthYear=2009;c.state.reconcileSelection([...players,pending]);assert(c.state.selected.has('pending'));
 c.state.selected.delete('pending');c.state.reconcileSelection([...players,pending]);assert(!c.state.selected.has('pending'),'manual deselection remains respected');
 c.state.sexFilter='all';c.state.categoryFilters.clear();c.state.reconcileSelection([...players,{id:'any'}]);assert(c.state.selected.has('any'));
});
test('all category/sex combinations use the current calendar year and intersect explicit selections',()=>{
 const c=calendarContext(),year=2026,ages={U10:10,U12:12,U14:14,U16:16,U18:18,O18:19};
 c.state.data.players=Object.entries(ages).flatMap(([cat,age])=>['M','F'].map(sex=>({id:cat+sex,name:cat+sex,birthYear:year-age,sex})));
 for(const cat of Object.keys(ages))for(const sex of ['M','F']){c.state.categoryFilters=new Set([cat]);c.state.sexFilter=sex;assert.deepEqual(Array.from(c.calendarEligiblePlayers(),p=>p.id),[cat+sex]);}
 c.state.month=new Date('2027-01-01T12:00:00Z');c.state.categoryFilters=new Set(['U18']);c.state.sexFilter='F';assert.deepEqual(Array.from(c.calendarEligiblePlayers(),p=>p.id),['U16F']);
});
test('FITP resolves one slot and preserves a second match on the same day',()=>{
 const c=matchContext(),p={date:'2026-12-29',competitionId:'G',playerId:'p',circuit:'fitp',source:'fitp_oop',court:'Campo 1',courtMatchNumber:2,opponentPending:true,opponent:'Avversario da definire',id:'pending'};
 const r={...p,id:'resolved',opponentPending:false,opponent:'Mario Rossi'};
 assert.deepEqual(Array.from(c.mergeKnownMatches([p,{...p,id:'later',courtMatchNumber:4}],[r]),m=>m.id).sort(),['later','resolved']);
});
test('FITP later numeric round loss closes participation and avatar',()=>{
 const c=matchContext(),t={playerId:'p',circuit:'fitp',competitionId:'G',startDate:'2026-12-20',endDate:'2026-12-31',entryStatus:'iscritto'};
 const m={...t,source:'fitp_oop',date:'2026-12-27',status:'completed',event:'SM16',matchType:'singles',outcomeConfirmed:true,won:true,id:'1',round:'1'};
 c.tournamentCancelled=()=>false;c.state={data:{tournaments:[t],matches:[m],agenda:[{...m,id:'2',round:'2',won:false}]}};
 vm.runInContext(slice('function playerTournamentInProgress(','function renderPlayers('),c);
 assert.equal(c.activeTournamentPlayers('2026-12-28').size,0);
 assert.equal(c.weeklyActiveTournament({...t,people:[t]},'2026-12-28'),null);
});
test('alternate gender fields and localized values respect the selection',()=>{
 const c=calendarContext();assert.equal(c.playerDemographics({gender:'Female'}).sex,'F');assert.equal(c.playerDemographics({sex:' Maschile '}).sex,'M');
});
test('Europe partner copy marked agenda-only with descriptive event',()=>{
 const c=matchContext();assert.equal(c.mergeAgenda([{...stale,agendaOnly:true,event:'Boys Doubles 14 Main Draw'}],[final]).length,1);
});
test('calendar select all respects the current sex and age instead of resetting them',()=>{
 const c=calendarContext(),btn={};
 c.$=()=>btn;c.saveUiState=()=>{};c.renderHome=()=>{};
 vm.runInContext(slice('$("toggleAll").onclick =','document.querySelectorAll("[data-home-route]")'),c);
 c.state.selected.clear();btn.onclick();assert.deepEqual([...c.state.selected],['u18f']);
 btn.onclick();assert.equal(c.state.selected.size,0);
 c.state.sexFilter='M';btn.onclick();assert.deepEqual([...c.state.selected],['brambilla']);
});
