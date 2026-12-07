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
 const nodes={},node=id=>nodes[id]??=(id==='weeklyAgendaPanel'?{hidden:true}:{querySelectorAll:()=>[]});let calls=0;
 const context={syncWeeklyAgendaVisibility:()=>true,calendarEventCity:t=>t.location,displayDate:x=>x,state:{data:{agenda:matches},selected:new Set(players),agenda:new Date(day+'T12:00:00'),agendaMode:mode},$:node,groups:()=>{calls++;return withManual?[t,manual]:[t]},iso:()=>day,agendaBtnFmt:()=>day,dedupeAgendaMatches:x=>x,agendaChronologicalCompare:()=>0,circuit:x=>x?.circuit||'fitp',readableText:x=>String(x||''),agendaEstimatedMinutes:()=>600,agendaTime:()=> '10:00',agendaTournamentCategoryPlan:()=>({header:'',matchCategories:new Map()}),tournamentKey:t=>t.competitionId,tournamentDisplayName:t=>t?.name||'Automatic',agendaTournamentLocation:()=> 'Monza',tournamentSurfaceLabel:()=>'',agendaMatchRows:x=>[x],agendaCircuitBadges:()=>'',matchMeta:()=>({}),agendaCourtMatchNumber:()=>'',agendaRoundCode:()=>'',agendaSchedule:()=>({timeText:'10:00'}),agendaOrderOfPlayUrl:()=>'',agendaLongCourt:()=>false,agendaDrawCodeHtml:()=>'',agendaPlayerTeamLinksHtml:m=>m.playerName,opponentHtml:()=> 'Opponent',agendaResultHtml:()=>'',overlap:()=>true,esc,updateDailyAgenda:(node,markup)=>{node.innerHTML=markup;return true},bindParticipantNavigation:()=>{}};
 vm.createContext(context);vm.runInContext(functions,context);
 context.renderAgenda();assert.equal(calls,1);assert.equal((node('dailyAgenda').innerHTML.match(/class="agendaItem(?: loss| win| agendaLongCourt)?"/g)||[]).length,3);assert.equal((node('dailyAgenda').innerHTML.match(/class="agendaTournamentBlock manual/g)||[]).length,withManual?1:0);
 context.state.selected=new Set(['p1']);calls=0;context.renderAgenda();assert.equal(calls,1);assert.equal((node('dailyAgenda').innerHTML.match(/class="agendaItem(?: loss| win| agendaLongCourt)?"/g)||[]).length,1);
 context.state.selected.clear();calls=0;context.renderAgenda();assert.equal(calls,1);assert.doesNotMatch(node('dailyAgenda').innerHTML,/class="agendaItem|class="agendaTournamentBlock manual/);
});

function currentWeekHarness(today='2026-12-09') {
 const RealDate=Date;class Clock extends RealDate{constructor(...a){super(...(a.length?a:[today+'T12:00:00']));}}
 const nodes={},node=id=>nodes[id]??={hidden:false,innerHTML:'old',setAttribute(k,v){this[k]=v}};
 const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 const monday=d=>{const x=new RealDate(d);x.setDate(x.getDate()-((x.getDay()+6)%7));return x};
 const add=(d,n)=>{const x=new RealDate(d);x.setDate(x.getDate()+n);return x};
 let reads=0,bounds=[];const c={Date:Clock,state:{agenda:new RealDate(today+'T12:00:00')},$:node,iso,monday,add,fmt:iso,groups:()=>{reads++;return[{name:'This week',startDate:today,players:['Player']}]},weeklyActiveTournament:t=>t,overlap:(t,a,b)=>{bounds.push([a,b]);return true},circuit:()=> 'itf',esc:x=>x,tournamentKey:()=> 'cup',tournamentDisplayName:t=>t.name,tournamentLocationLabel:()=>'',document:{querySelectorAll:()=>[]}};
 vm.createContext(c);vm.runInContext(source.slice(source.indexOf('function syncWeeklyAgendaVisibility('),source.indexOf('// STABLE_MATCH_DOM_START')),c);
 return{c,node,select:day=>{c.state.agenda=new RealDate(day+'T12:00:00')},reads:()=>reads,bounds};
}
test('weekly toggle is visible only Monday through Sunday of the real current week; leaving closes and clears panel',()=>{
 const h=currentWeekHarness();for(const day of ['2026-12-07','2026-12-09','2026-12-13']){h.select(day);assert.equal(h.c.syncWeeklyAgendaVisibility(),true);assert.equal(h.node('weeklyAgendaToggle').hidden,false)}
 for(const day of ['2026-12-06','2026-12-14']){h.node('weeklyAgendaPanel').hidden=false;h.node('weeklyAgendaToggle')['aria-expanded']='true';h.select(day);h.c.renderWeeklyAgenda();assert.equal(h.node('weeklyAgendaToggle').hidden,true);assert.equal(h.node('weeklyAgendaPanel').hidden,true);assert.equal(h.node('weeklyAgendaToggle')['aria-expanded'],'false');assert.equal(h.node('weeklyAgendaContent').innerHTML,'')}
 assert.equal(h.reads(),0);h.select('2026-12-09');h.c.syncWeeklyAgendaVisibility();assert.equal(h.node('weeklyAgendaToggle').hidden,false);assert.equal(h.node('weeklyAgendaPanel').hidden,true);
});
test('weekly tournament interval stays tied to today across selected days, months and years',()=>{
 for(const [today,days,first,last] of [['2026-12-09',['2026-12-07','2026-12-13'],'2026-12-07','2026-12-13'],['2027-01-01',['2026-12-28','2027-01-03'],'2026-12-28','2027-01-03']]){
  const h=currentWeekHarness(today);for(const d of days){h.select(d);h.c.renderWeeklyAgenda();assert.equal(h.node('weeklyAgendaTitle').textContent,`Tornei · ${first}–${last}`);assert.deepEqual(h.bounds.at(-1),[first,last])}
 }
 assert.match(source,/if \(syncWeeklyAgendaVisibility\(\) && !\$\("weeklyAgendaPanel"\)\.hidden\) renderWeeklyAgenda\(\)/);
 const css=readFileSync(new URL('../../v3.css',import.meta.url),'utf8');assert.match(css,/\.weeklyAgendaToggle\[hidden\]\{display:none\}/);
});
