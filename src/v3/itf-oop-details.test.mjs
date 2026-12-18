import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseOopDay} from './itf-oop-source.mjs';
import {oopSchedule} from './itf-oop-schedule.mjs';
import {projectOopMatch} from '../../cloudflare/app-api/lib/itf-oop.mjs';
// Contract fixture, not a claim about a real match's time, labels or score.
const tournament={competitionId:'J-J30-NCA-2026-005',name:'Managua',surface:'Hard',indoorOutdoor:'Outdoor',sourceUrl:'https://www.world.tennis/en/tournament/j30-managua/nca/2026/j-j30-nca-2026-005/',startDate:'2026-12-14',endDate:'2026-12-19'};
const person=(id,name)=>({playerId:42,givenName:name,familyName:'Fixture',nationality:'LUX',profileLink:`/en/players/${name.toLowerCase()}-fixture/${id}/lux/jt/s/`});
const raw=(schedules,numbers=schedules.map((_,i)=>i+1))=>[{courtName:'Court 2',matches:schedules.map((schedule,i)=>({matchId:100+i,matchNumber:numbers[i],schedule,eventDesc:'Boys Singles',eventClassificationCode:'Q',roundGroupDesc:'First Round',teams:[{players:[person('800602934','Evan')],scores:[],isWinner:false,seeding:2,entryStatus:'WC'},{players:[person('800855630','Caiden')],scores:[],isWinner:false,seeding:4,entryStatus:'LL'}]}))}];
const parsed=(schedules,numbers)=>parseOopDay(raw(schedules,numbers),tournament,{id:'2606214',date:'2026-12-16'},'2026-12-16T08:00:00Z');
const ui=readFileSync(new URL('../../v3.js',import.meta.url),'utf8'),slice=(a,b)=>ui.slice(ui.indexOf(a),ui.indexOf(b,ui.indexOf(a)));
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function view(){
 const c=vm.createContext({URL,circuit:m=>m.circuit||'itf',readableText:x=>String(x??''),readablePerson:x=>String(x??''),esc,displayDate:x=>x,nationalityHtml:x=>x?`<flag>${x}</flag>`:'',knownNationality:(_,x)=>x,state:{data:{players:[]}},courtWatchPlayerByName:()=>null,monitoredOpponentPlayer:()=>null,monitoredNationality:()=> 'LUX',agendaCircuitLabel:m=>m.circuit==='itf'?'ITF':'Tennis Europe'});
 vm.runInContext(slice('const itfRankingText =','const playerRankingSummary =')+slice('const normalizedDesignation =','const circuit =')+slice('// ITF_MATCH_DISPLAY_START','// ITF_MATCH_DISPLAY_END')+slice('// AGENDA_TIME_HELPERS_START','// AGENDA_TIME_HELPERS_END')+slice('function itfAgendaClockMinutes(','function pendingOpponentHtml(')+slice('function participantLinkHtml(','function partnerHtml(')+slice('function agendaTournamentCategoryBadge(','function agendaTournamentLocation(')+slice('function tournamentSurfaceLabel(','function fitpTournamentSubscriptionHtml(')+slice('function agendaPlayerTeamHtml(','function agendaTeamNames(')+slice('function opponentHtml(','function plainOpponentHtml('),c);
 return c;
}
test('explicit clocks survive relative labels, punctuation, noon/midnight and NB qualifiers',()=>{
 for(const [text,expected] of [['Starting at 09:00','09:00'],['Followed by - not before 2:30 PM','14:30'],['After rest 12:00 AM','00:00'],['After suitable rest, 12.00 PM','12:00'],['Followed by 09:30 a.m.','09:30']])assert.equal(oopSchedule(text).time,expected,text);
 assert.equal(oopSchedule('After suitable rest').afterRest,true);assert.equal(oopSchedule('Followed by').time,'');assert.throws(()=>oopSchedule('After rest 25:00'),/invalid_time/);assert.throws(()=>oopSchedule('09:00 or 11:00'),/ambiguous_time/);
});
test('all official court slots, including unobserved players, determine numbers and anchors',()=>{
 const rows=parsed(['09:00','Followed by','After rest','Not before 14:00','Followed by'],[1,1,1,1,1]);
 assert.deepEqual(rows.map(m=>m.courtMatchNumber),[1,2,3,4,5]);assert.ok(rows.every(m=>m.courtMatchNumberSource==='official_oop_court_sequence'));assert.equal(rows[4].relativeAnchorMatchNumber,4);assert.equal(rows[4].relativeFromTime,'14:00');
 assert.equal(rows[0].tournament.surface,'Hard');assert.equal(rows[0].tournament.environment,'Outdoor');
});
test('valid official match numbers remain authoritative, independent of visible app players',()=>{
 const rows=parsed(['09:00','Followed by'],[7,8]);assert.deepEqual(rows.map(m=>m.courtMatchNumber),[7,8]);assert.equal(rows[1].relativeAnchorMatchNumber,7);
});
test('ITF uses Europe relative labels, explicit times and shared duration curve',()=>{
 const c=view(),rows=parsed(['09:00','Followed by','After rest','Not before 14:00','Followed by']);
 const schedule=rows.map(m=>c.agendaSchedule({...m,circuit:'itf'}));
 assert.equal(schedule[0].hideNumber,false);assert.equal(schedule[1].hideNumber,true);assert.equal(schedule[1].numberText,'A seguire');assert.match(schedule[1].numberDetail,/2° match dalle 09:00/);assert.equal(schedule[1].timeText,'10:30');assert.equal(schedule[2].timeText,'12:15');assert.equal(schedule[2].restText,'Dopo riposo');assert.equal(schedule[3].timeText,'N.B. 14:00');assert.equal(schedule[4].timeText,'15:45');
 const explicit=c.agendaSchedule({circuit:'itf',courtMatchNumber:2,followedBy:true,scheduleLabel:'Followed by 1:15 PM'});assert.equal(explicit.timeText,'13:15');assert.equal(c.agendaEstimatedMinutes({circuit:'itf',time:'13:15',followedBy:true,overallFromTime:'09:00',courtMatchNumber:2}),795);
 assert.equal(c.agendaSchedule({circuit:'itf',afterRest:true,courtMatchNumber:2}).timeText,'','no invented time without a source anchor');
});
test('Europe and ITF share the same estimate without an approximation prefix',()=>{
 const c=view();const result=c.agendaSchedule({circuit:'tennis-europe',followedBy:true,relativeMatchNumber:2,relativeFromTime:'09:00'});
 assert.equal(result.numberText,'A seguire');assert.equal(result.hideNumber,true);assert.equal(result.timeText,'10:30');assert.equal(c.agendaEstimatedMinutes({circuit:'tennis-europe',followedBy:true,courtMatchNumber:2,overallFromTime:'09:00'}),630);
});
test('native opponent/partner IDs and team-specific seeds/entries survive OOP projection',()=>{
 const row=parsed(['09:00'])[0];row.teams[0].players.push({officialId:'800800422',name:'Partner Fixture',nationality:'CAN'});const m=projectOopMatch(row,{id:'evan-palumbo',name:'Evan Palumbo'},'800602934');
 assert.deepEqual(m.opponentSourceIds,['800855630']);assert.deepEqual(m.partnerSourceIds,['800800422']);assert.equal(m.opponents[0].worldTennisId,'800855630');assert.equal(m.playerSeed,2);assert.equal(m.playerEntryType,'WC');assert.deepEqual(m.opponentEntryTypes,['LL']);assert.deepEqual(m.partnerSeeds,[2]);
 const c=view();assert.match(c.participantLinkHtml(m,'opponent','Caiden Fixture',0,'Caiden'),/data-open-current-opponent="800855630"/);assert.match(c.participantLinkHtml(m,'partner','Partner Fixture',0,'Partner'),/data-open-current-opponent="800800422"/);
});
test('Agenda renders own/opponent/partner labels with existing ITF rankings, without cross-draw seed borrowing',()=>{
 const row=parsed(['09:00'])[0],m=projectOopMatch(row,{id:'evan-palumbo',name:'Evan Palumbo'},'800602934'),c=view();
 m.playerItfRanking={status:'ranked',ranking:123};m.opponentItfRankings=[{status:'ranked',ranking:456}];
 const own=c.agendaPlayerTeamLinksHtml(m),opponent=c.opponentHtml(m,{op:m.opponent},true);assert.match(own,/>2<\/span>/);assert.match(own,/>WC<\/span>/);assert.doesNotMatch(own,/n°123 ITF Junior/);assert.match(opponent,/>LL<\/span>/);assert.doesNotMatch(opponent,/n°456 ITF Junior/);
 row.teams[0].seeding=null;row.teams[0].entryStatus='Q';row.eventClassificationCode='M';const main=projectOopMatch(row,{id:'evan-palumbo',name:'Evan Palumbo'},'800602934');assert.match(c.agendaPlayerTeamLinksHtml(main),/>Q<\/span>/);assert.doesNotMatch(c.agendaPlayerTeamLinksHtml(main),/>2<\/span>/);
});
test('qualification event alone is never labelled Q; conditions belong to the right-hand badge',()=>{
 const row=parsed(['09:00'])[0];row.teams[0].entryStatus='DA';row.teams[0].seeding=null;const m=projectOopMatch(row,{id:'p',name:'Evan Fixture'},'800602934'),c=view();assert.doesNotMatch(c.agendaPersonHtml(m,'player',0,'Evan Fixture',''),/>Q<\/span>/);
 const html=c.agendaCircuitBadges({circuit:'itf'},row.tournament);assert.match(html,/class="type itf">ITF/);assert.match(html,/class="type tournamentConditions">Hard · Outdoor/);
});
test('canonical World Tennis profile badges work and native opponents cannot be replaced by a name homonym',()=>{
 const c=view();vm.runInContext(slice('function playerCircuitLinksHtml(','const playerAdditionsInFlight ='),c);
 assert.match(c.playerCircuitLinksHtml([{circuit:'itf',url:'https://www.world.tennis/en/players/evan-palumbo/800602934/lux/jt/s/'}]),/href="https:\/\/www.world.tennis/);
 assert.doesNotMatch(c.playerCircuitLinksHtml([{circuit:'itf',url:'https://not-official.invalid/en/players/same/800602934/lux/'}]),/href=/);
 c.courtWatchPlayerByName=()=>({id:'homonym',name:'Same Name'});
 const m=projectOopMatch(parsed(['09:00'])[0],{id:'p',name:'Owner'},'800602934');const html=c.participantLinkHtml(m,'opponent','Same Name',0,'Same Name');assert.match(html,/data-open-current-opponent="800855630"/);assert.doesNotMatch(html,/data-open-player="homonym"/);
 m.opponentItfProfileIds=[];assert.match(c.participantLinkHtml(m,'opponent','Same Name',0,'Same Name'),/data-open-current-opponent="800855630"/);
});
test('match labels hide absent ITF rankings while opponent header keeps its explicit state; seeds stay in Agenda',()=>{const c=view();vm.runInContext(slice('function playerLabelHtml(','function playerTeamHtml('),c);assert.equal(vm.runInContext('teRankHtml({status:"unranked",ranking:null})',c),'');assert.equal(vm.runInContext('itfRankingText({status:"unranked",ranking:null})',c),'No ranking ITF');assert.doesNotMatch(c.playerLabelHtml('Fixture','',{status:'unranked'},'2',true),/No ranking|participantDesignation/);const m=projectOopMatch(parsed(['09:00'])[0],{id:'p',name:'Evan Fixture'},'800602934');assert.match(c.agendaPlayerTeamLinksHtml(m),/>2<\/span>/);});
test('official textual rounds become R1/R2 and ITF uses the existing green token',()=>{const c=view();vm.runInContext(slice('function agendaRoundCode(','function agendaDrawCodeHtml('),c);assert.equal(c.agendaRoundCode({round:'First Round',circuit:'itf'}),'R1');assert.equal(c.agendaRoundCode({round:'Second Round',circuit:'itf'}),'R2');const css=readFileSync(new URL('../../v3.css',import.meta.url),'utf8');assert.match(css,/\.agendaTournamentBadges \.type\.itf\s*\{[^}]*background:\s*var\(--green\)[^}]*color:\s*#fff/);});

import {repairAcquiredSchedules} from './itf-oop-schedule-repair.mjs';
import {OopPublisher} from './itf-oop-store.mjs';
for(const mode of ['live','history'])test('repair '+mode+' preserves blocked days and restores court clocks once',async()=>{
 const data=new Map(),store={get:async k=>structuredClone(data.get(k)??null),put:async(k,v)=>data.set(k,structuredClone(v))};
 const schedules=['09:00','Followed By'],matches=parsed(schedules);
 assert.equal(matches[1].scheduleRevision,2);
 for(const m of matches){delete m.scheduleRevision;delete m.scheduleAnchorTime;}
 const pub=new OopPublisher(store,mode,{version:1,competitions:{}},{defer:true});
 await pub.publish({competitionId:tournament.competitionId,days:[{id:'2606214'}],matches});await pub.checkpoint();
 const blocked=await repairAcquiredSchedules({mode,store,get:async()=>{throw Error('blocked')}});
 assert.equal(blocked.gaps,1);
 let reads=0;
 const get=async url=>{reads++;return url.includes('PlayDays')?[{orderOfPlayDayId:2606214,playDateString:'2026-12-16'}]:raw(schedules)};
 const fixed=await repairAcquiredSchedules({mode,store,get,retryGaps:true});
 assert.equal(fixed.repairComplete,true,JSON.stringify(fixed));
 assert.equal(reads,2);
 assert.ok([...data.values()].some(d=>Object.values(d.players||{}).flat().some(m=>m.courtMatchNumber===2&&m.scheduleAnchorTime==='09:00')));
 await repairAcquiredSchedules({mode,store,get});assert.equal(reads,2);
});
