import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
const functions=source.slice(source.indexOf('function createMatchTournamentResolver('),source.indexOf('function matchTournament('))+source.slice(source.indexOf('function renderAgenda()'),source.indexOf('function tournamentKey('))+source.slice(source.indexOf('function calendarEventAnalysisButton('),source.indexOf('function wireCalendarEvents('));
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
for(const mode of ['tournament','chronological'])for(const withManual of [false,true])test(`actual agenda renders three matches once: ${mode}, manual=${withManual}`,()=>{
 const day='2026-11-22',players=['p1','p2','p3'],t={competitionId:'official',name:'Automatic',circuit:'tennis-europe',people:players.map(playerId=>({playerId,playerName:playerId}))};
 const manual={competitionId:'manual-event',manualEvent:true,eventColor:'red',name:'Gara a squadre',location:'Monza',startDate:day,endDate:day,circuit:'manual',people:t.people.slice(0,2)};
 const matches=players.map((playerId,i)=>({id:'match'+i,playerId,date:day,circuit:'tennis-europe',competitionId:'official',tournamentName:'Automatic',playerName:playerId}));
 const nodes={},node=id=>nodes[id]??=(id==='weeklyAgendaPanel'?{hidden:true}:{querySelectorAll:()=>[]});let calls=0,refreshes=0;
 const context={refreshVisibleData:()=>refreshes++,agendaMatchDay:m=>m.date,agendaItalianTimeHtml:()=>'',syncWeeklyAgendaVisibility:()=>true,calendarEventCity:t=>t.location,displayDate:x=>x,state:{data:{agenda:matches},selected:new Set(players),agenda:new Date(day+'T12:00:00'),agendaMode:mode},$:node,groups:()=>{calls++;return withManual?[t,manual]:[t]},iso:()=>day,agendaBtnFmt:()=>day,dedupeAgendaMatches:x=>x,agendaChronologicalCompare:()=>0,circuit:x=>x?.circuit||'fitp',readableText:x=>String(x||''),agendaEstimatedMinutes:()=>600,agendaTime:()=> '10:00',agendaTournamentCategoryPlan:()=>({header:'',matchCategories:new Map()}),tournamentKey:t=>t.competitionId,tournamentDisplayName:t=>t?.name||'Automatic',agendaTournamentLocation:()=> 'Monza',tournamentSurfaceLabel:()=>'',agendaMatchRows:x=>[x],agendaCircuitBadges:()=>'',matchMeta:()=>({}),agendaCourtMatchNumber:()=>'',agendaRoundCode:()=>'',agendaSchedule:()=>({timeText:'10:00'}),agendaOrderOfPlayUrl:()=>'',agendaLongCourt:()=>false,agendaDrawCodeHtml:()=>'',agendaPlayerTeamLinksHtml:m=>m.playerName,opponentHtml:()=> 'Opponent',agendaResultHtml:()=>'',overlap:()=>true,esc,updateDailyAgenda:(node,markup)=>{node.innerHTML=markup;return true},bindParticipantNavigation:()=>{}};
 vm.createContext(context);vm.runInContext(functions,context);
 context.renderAgenda();assert.equal(refreshes,1);assert.equal(calls,1);assert.equal((node('dailyAgenda').innerHTML.match(/class="agendaItem(?: loss| win| agendaLongCourt)?"/g)||[]).length,3);assert.equal((node('dailyAgenda').innerHTML.match(/class="agendaTournamentBlock manual/g)||[]).length,withManual?1:0);
 context.state.selected=new Set(['p1']);calls=0;context.renderAgenda();assert.equal(calls,1);assert.equal((node('dailyAgenda').innerHTML.match(/class="agendaItem(?: loss| win| agendaLongCourt)?"/g)||[]).length,1);
 context.state.selected.clear();calls=0;context.renderAgenda();assert.equal(calls,1);assert.doesNotMatch(node('dailyAgenda').innerHTML,/class="agendaItem|class="agendaTournamentBlock manual/);assert.equal(refreshes,3);
});

function currentWeekHarness(today='2026-12-09') {
 const RealDate=Date; class Clock extends RealDate {constructor(...a){super(...(a.length?a:[today+'T12:00:00']));}}
 const nodes={},node=id=>nodes[id]??={hidden:false,innerHTML:'old',setAttribute(k,v){this[k]=v}};
 const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 const tournaments=[{name:'Torneo',startDate:'2026-12-06',endDate:'2026-12-12',players:['Player']}];
 const c={Date:Clock,state:{data:{},agenda:new RealDate(today+'T12:00:00')},$:node,iso,
 groups:()=>tournaments,weeklyActiveTournament:t=>t,overlap:(t,a,b)=>(!t.startDate||t.startDate<=b)&&(!t.endDate||t.endDate>=a),
 circuit:()=> 'itf',esc:x=>x,tournamentKey:()=> 'cup',tournamentDisplayName:t=>t.name,tournamentLocationLabel:()=>'',document:{querySelectorAll:()=>[]}};
 vm.createContext(c);vm.runInContext(source.slice(source.indexOf('function syncWeeklyAgendaVisibility('),source.indexOf('// STABLE_MATCH_DOM_START')),c);
 return {c,node,select:day=>{c.state.agenda=new RealDate(day+'T12:00:00')},tournaments};
}
test('players show ongoing tournaments independently of the agenda date',()=>{
 const h=currentWeekHarness();
 for(const [date,expected] of [['2026-12-05',true],['2026-12-06',true],['2026-12-12',true],['2026-12-13',true]]){
  h.select(date);assert.equal(h.c.syncWeeklyAgendaVisibility(),expected);assert.equal(h.node('weeklyAgendaToggle').hidden,!expected);
 }
 h.tournaments[0].endDate='2026-12-08';h.select('2026-12-07');assert.equal(h.c.syncWeeklyAgendaVisibility(),false);
});
test('hiding the control closes the panel and resets expanded state',()=>{
 const h=currentWeekHarness();h.node('weeklyAgendaPanel').hidden=false;h.node('weeklyAgendaToggle')['aria-expanded']='true';
 h.tournaments.length=0;h.select('2026-12-20');h.c.syncWeeklyAgendaVisibility();
 assert.equal(h.node('weeklyAgendaPanel').hidden,true);assert.equal(h.node('weeklyAgendaToggle')['aria-expanded'],'false');assert.equal(h.node('weeklyAgendaContent').innerHTML,'');
});
test('list contains only tournaments covering today',()=>{
 const h=currentWeekHarness();h.tournaments.push({name:'Other',startDate:'2026-12-10',endDate:'2026-12-15',players:['Other']});
 h.select('2026-12-06');h.c.renderWeeklyAgenda();
 assert.match(h.node('weeklyAgendaContent').innerHTML,/Torneo/);assert.doesNotMatch(h.node('weeklyAgendaContent').innerHTML,/Other/);
});
