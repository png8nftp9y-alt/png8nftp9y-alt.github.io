import {confirmedItfEntry} from './itf-confirmed-history.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fitpSubscriptionDates,mergeFitpSubscriptionDates,fitpSubscriptionRegistrations,mergeFitpSubscriptionRegistrations} from './fitp-subscription-dates.mjs';
const root=new URL('../../',import.meta.url),ui=readFileSync(new URL('v3.js',root),'utf8');

test('PUC timestamps retain their source day, deduplicate and reject invalid/missing dates',()=>{
 assert.deepEqual(fitpSubscriptionDates({subscriptionDates:['2026-09-16T08:33:22.397','2026-09-16T23:30:00-03:00','2026-09-17'],SubscriptionDate:'18/09/2026 10:00'}),['2026-09-16','2026-09-17','2026-09-18']);
 assert.deepEqual(fitpSubscriptionDates({subscriptionDate:'2026-02-31',SubscriptionDate:'1900-01-01',startDate:'2026-10-16',lastSeen:'2026-10-01'}),[]);
 assert.deepEqual(mergeFitpSubscriptionDates({subscriptionDates:['2026-09-16']},{subscriptionDate:'2026-09-17T10:00:00'}),['2026-09-16','2026-09-17']);
});

test('calendar entry and player tournament retain FITP registration dates without adding them to other circuits',()=>{
 const source=readFileSync(new URL('src/v3/entries-engine.mjs',root),'utf8'),context={confirmedItfEntry,fitpSubscriptionDates,fitpSubscriptionRegistrations,slug:v=>v,NOW:'2026-10-14'};
 vm.createContext(context);vm.runInContext(source.slice(source.indexOf('function entry(row)'),source.indexOf('function ageHours(')),context);
 const entry=context.entry({circuit:'fitp',playerId:'one',competitionId:'T',subscriptionDates:['2026-09-16T08:33:22.397']});
 assert.deepEqual(Array.from(entry.subscriptionDates),['2026-09-16']);
 assert.deepEqual(Array.from(context.toTournament(entry).subscriptionDates),['2026-09-16']);
 assert.equal(context.entry({circuit:'itf',subscriptionDates:['2026-09-16']}).subscriptionDates,undefined);
});

test('native opponent-entry profiles merge separate singles/doubles registration days',()=>{
 const source=readFileSync(new URL('cloudflare/app-api/scripts/generate-opponent-entry-seed.mjs',root),'utf8');
 const context={profiles:new Map(),clean:v=>String(v||'').trim(),norm:v=>String(v||'').toLowerCase(),mergeFitpSubscriptionDates,mergeFitpSubscriptionRegistrations};vm.createContext(context);
 vm.runInContext(source.slice(source.indexOf('function add('),source.indexOf('for(const snapshot')),context);
 context.add('fitp','123','Test Player',{competitionId:'T',draw:'singles',subscriptionDates:['2026-09-16']});
 context.add('fitp','123','Test Player',{competitionId:'T',draw:'doubles',subscriptionDates:['2026-09-17']});
 const tournaments=context.profiles.get('fitp|123').tournaments;
 assert.equal(tournaments.size,1);assert.deepEqual(Array.from(tournaments.get('T').subscriptionDates),['2026-09-16','2026-09-17']);
});

function render(circuit,registrations,today=circuit==='fitp'?'2026-10-15':'2026-10-27',matches=[],extra=[]){
 const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,innerHTML:'',classList:{add(){},remove(){}},querySelectorAll:()=>[]});return nodes.get(id)};
 const tournament={id:'T',circuit,name:'Test Tournament',startDate:'2026-10-16',endDate:'2026-10-18',playerIds:['one','two'],people:[{playerId:'one',playerName:'First Player',subscriptionDates:['2026-09-16']},{playerId:'two',playerName:'Second Player',subscriptionDates:['2026-09-17','2026-09-18']}]};
 tournament.people.push(...extra);tournament.playerIds=tournament.people.map(p=>p.playerId);
 if(registrations)tournament.people[0].subscriptionRegistrations=registrations;
 const drawLoads=[],internationalDrawLoads=[];
 const context={updateMatchContent:(container,markup)=>{container.innerHTML=markup;return true},loadInternationalTournamentDrawLinks:t=>internationalDrawLoads.push(t),iso:d=>d.toISOString().slice(0,10),Date:class extends Date{constructor(...args){super(...(args.length?args:[today+'T12:00:00Z']))}},loadInlineFitpDrawLinks:t=>drawLoads.push(t),$:node,groups:()=>[tournament],tournamentKey:t=>t.id,tournamentPageKey:'T',openTournamentPlayerKeys:new Set(),saveUiState(){},circuit:t=>t.circuit,Map,Set,state:{data:{matches,players:[]}},readablePerson:v=>v,readableText:v=>v,esc:v=>String(v||''),participantDesignation:()=>'',participantDesignationHtml:()=>'',nationalityHtml:()=>'',monitoredNationality:()=>'',teRankHtml:()=>'',matchHistorySectionsHtml:rows=>rows.map(m=>m.id).join(' '),tournamentOfficialUrl:()=>'',tournamentAcceptanceUrl:()=>'',tournamentPlace:()=>'',tournamentMapsUrl:()=>'',tournamentDrawLinks:()=>'',tournamentSurfaceLabel:()=>'',bindParticipantNavigation(){},displayDate:v=>String(v||'').split('-').reverse().join('-')};
 vm.createContext(context);vm.runInContext(ui.slice(ui.indexOf('function eventDateLabel('),ui.indexOf('async function removeCalendarEventFromPage(')),context);vm.runInContext(ui.slice(ui.indexOf('function fitpTournamentSubscriptionHtml('),ui.indexOf('const renderProfileWithoutStats')),context);context.renderTournament('T');assert.equal(drawLoads.length,circuit==='fitp'?1:0);assert.equal(internationalDrawLoads.length,circuit==='tennis-europe'?1:0);if(internationalDrawLoads.length)assert.equal(internationalDrawLoads[0],tournament);if(drawLoads.length)assert.equal(drawLoads[0],tournament);return node('profileContent').innerHTML;
}
test('real tournament renderer shows each FITP player date, retains multiple dates and leaves ITF/Europe unchanged',()=>{
 const html=render('fitp');assert.match(html,/First Player[\s\S]*<\/button><span>Iscritto · <span class="fitpSubscriptionDate">[\s\S]*16-09-2026/);assert.match(html,/Second Player[\s\S]*<\/button><span>Iscritto · <span class="fitpSubscriptionDate">[\s\S]*17-09-2026[\s\S]*18-09-2026/);
 for(const circuit of ['itf','tennis-europe'])assert.ok(!render(circuit).includes('fitpSubscriptionDate'));
});
test('missing registration date is stated explicitly, never replaced by tournament/observation dates',()=>{
 const context={circuit:t=>t.circuit,esc:v=>v,displayDate:v=>v};vm.createContext(context);vm.runInContext(ui.slice(ui.indexOf('function fitpTournamentSubscriptionHtml('),ui.indexOf('function renderTournament(')),context);
 assert.match(context.fitpTournamentSubscriptionHtml({circuit:'fitp',startDate:'2026-10-16',lastSeen:'2026-10-14'}),/Data iscrizione non disponibile/);
});

test('category/date pairs preserve singles and doubles without inventing associations',()=>{
 const singles={draw:'Singolare Under 14 Maschile',subscriptionDate:'2026-09-16T08:30:00'};
 const doubles={draw:'Doppio Under 14 Maschile',subscriptionDate:'2026-09-18T11:30:00'};
 const pairs=mergeFitpSubscriptionRegistrations(singles,doubles);
 assert.deepEqual(pairs,[{category:doubles.draw,subscriptionDate:'2026-09-18'},{category:singles.draw,subscriptionDate:'2026-09-16'}]);
 assert.deepEqual(fitpSubscriptionRegistrations({draws:[singles.draw,doubles.draw],subscriptionDates:['2026-09-16','2026-09-18']}),[]);
 assert.deepEqual(fitpSubscriptionRegistrations({subscriptionRegistrations:[...pairs,...pairs]}),pairs);
 const source=readFileSync(new URL('src/v3/entries-engine.mjs',root),'utf8'),context={fitpSubscriptionDates,fitpSubscriptionRegistrations,slug:v=>v,NOW:'2026-10-14'};
 vm.createContext(context);vm.runInContext(source.slice(source.indexOf('function entry(row)'),source.indexOf('function ageHours(')),context);
 const row=context.entry({circuit:'fitp',playerId:'one',competitionId:'T',subscriptionRegistrations:pairs});
 assert.deepEqual(JSON.parse(JSON.stringify(context.toTournament(row).subscriptionRegistrations)),pairs);
 const generator=readFileSync(new URL('cloudflare/app-api/scripts/generate-opponent-entry-seed.mjs',root),'utf8');
 const seed={profiles:new Map(),clean:v=>String(v||'').trim(),norm:v=>String(v||'').toLowerCase(),mergeFitpSubscriptionDates,mergeFitpSubscriptionRegistrations};vm.createContext(seed);
 vm.runInContext(generator.slice(generator.indexOf('function add('),generator.indexOf('for(const snapshot')),seed);
 seed.add('fitp','123','Test Player',{competitionId:'T',subscriptionRegistrations:fitpSubscriptionRegistrations(singles)});
 seed.add('fitp','123','Test Player',{competitionId:'T',subscriptionRegistrations:fitpSubscriptionRegistrations(doubles)});
 assert.deepEqual(seed.profiles.get('fitp|123').tournaments.get('T').subscriptionRegistrations,pairs);
});
test('tournament status renders each category beside its own date, including missing dates',()=>{
 const html=render('fitp',[{category:'Singolare Under 14 Maschile',subscriptionDate:'2026-09-16'},{category:'Doppio Under 14 Maschile',subscriptionDate:'2026-09-18'},{category:'Doppio Misto',subscriptionDate:''}]);
 assert.match(html,/Iscritto · <span class="fitpSubscriptionDate">Singolare Under 14 Maschile · <time datetime="2026-09-16">16-09-2026<\/time>; Doppio Under 14 Maschile · <time datetime="2026-09-18">18-09-2026<\/time>; Doppio Misto · Data iscrizione non disponibile/);
});

test('FITP start day and later show outcomes only, including walkovers',()=>{
 const row={circuit:'fitp',playerId:'one',tournamentName:'Test Tournament'};
 for(const date of ['2026-10-16','2026-10-27']){
   const html=render('fitp',null,date,[{...row,id:'played-row',score:'6-2 6-1'},{...row,id:'wo-row',walkover:true},{...row,id:'pending-row',status:'scheduled'}]);
   assert.match(html,/played-row/);assert.match(html,/wo-row/);
   assert.match(html,/Second Player/);
   assert.doesNotMatch(html,/pending-row|fitpSubscriptionDate|Iscritto/);
 }
});

test('FITP retains eight entrants when only four have results',()=>{
 const extra=Array.from({length:6},(_,i)=>({playerId:'p'+i,playerName:'Entrant '+i}));
 const matches=extra.map((p,i)=>({...p,id:'game-'+i,circuit:'fitp',tournamentName:'Test Tournament',status:i<4?'completed':'scheduled'}));
 const html=render('fitp',null,'2026-10-17',matches,extra);
 assert.equal((html.match(/data-tournament-player=/g)||[]).length,8);
 assert.equal((html.match(/0 partite/g)||[]).length,4);
 assert.equal((html.match(/game-[0-3]/g)||[]).length,4);
 assert.doesNotMatch(html,/fitpSubscriptionDate|Iscritto|game-[45]/);
});
