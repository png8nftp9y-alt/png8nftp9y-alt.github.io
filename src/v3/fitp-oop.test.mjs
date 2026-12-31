import test from 'node:test';
import assert from 'node:assert/strict';
import {scope,parse,project,drawRows,excludedOopPdf} from './fitp-oop.mjs';
import {agendaLocalMinutes} from './agenda-time.mjs';
const t={competitionId:'A',startDate:'2026-12-10',endDate:'2026-12-15'},players=[{id:'p',name:'Mario Rossi'}];
test('Rome bounds',()=>{for(const n of [6,7,8,10,15,17,18]){const d='2026-12-'+String(n).padStart(2,'0');assert.equal(scope(t,d),n>=8&&n<=17);assert.equal(scope({...t,name:"Torneo del Brallo"},d),n>=8&&n<=17)}});
const pair=(a,b,id,score='')=>({Nome1:a,Nome2:b,IdPartita:id,Risultato:score,PrimoTeamVincitore:!!score});
const games=xs=>drawRows({categoryCode:'SM14',phaseId:'P',tournamentId:1},{results:[{partite:xs}]});
const slots=b=>parse([{header:'Orario di lunedì 01 settembre 2025',cells:[['Inizio ore: 09:00','AA BB','vs','CC DD'],['A seguire','ROSSI MARIO','vs',b]].map(([l,a,v,b])=>({court:'Campo 1',lines:[l,'Singolare Maschile Under 14',a,v,b]}))}],'');
test('anchors include unobserved matches',()=>{const m=slots('Q')[1];assert.equal(m.relativeMatchNumber,2);assert.equal(agendaLocalMinutes(m),630);assert.equal(m.date,'2025-09-01')});
test('confirmed Q, ambiguity, seed and official result',()=>{
const x=pair('[2] Mario Rossi','Q Luca Verdi',12,'64 63'),rows=project(t,players,slots('Q'),games([x]));
assert.equal(rows[0].opponent,'Luca Verdi');assert.equal(rows[0].playerSeed,2);assert.equal(rows[0].score,'6-4 6-3');assert.equal(rows[0].won,true);
assert.ok(project(t,players,slots('Q'),games([pair('Mario Rossi','Q B C',1),pair('Mario Rossi','Q C D',2)]))[0].opponentPending)});
test('previous winner must appear in both games',()=>{
const s=slots('Luca Verdi o Andrea Blu'),a=pair('Mario Rossi','Luca Verdi',3),b=pair('Luca Verdi','Andrea Blu',4,'61 62');
assert.ok(project(t,players,s,games([a]))[0].opponentPending);
assert.equal(project(t,players,s,games([a,b]))[0].opponent,'Luca Verdi');
assert.ok(project(t,players,s,games([a,{...b,PrimoTeamVincitore:false,SecondoTeamVincitore:true}]))[0].opponentPending)});

import {fitpOopRows,fitpOpponent} from '../../cloudflare/app-api/lib/fitp-oop-reader.mjs';
import {bindProfiles} from './fitp-oop.mjs';
import vm from 'node:vm';
import fs from 'node:fs';
test('FITP warm snapshot, scope, opponent perspective and same native match',async()=>{
 const gs=games([pair('Mario Rossi','Luca Verdi',12,'64 63')]);
 bindProfiles({Tournaments:[{Participants:[{Name:'Luca',Surname:'Verdi',MembershipCard:'000456'}]}]},gs,[{name:'Mario Rossi',membershipCard:'000123'}]);
 const rows=project(t,players,slots('Luca Verdi'),gs);
 let calls=0;const archive={async get(){calls++;return {json:async()=>({A:rows})}}};
 const [m]=await fitpOopRows(archive,players,[]);assert.equal(m.won,true);
 assert.equal((await fitpOopRows(archive,[{id:'unknown'}],[])).length,0);
 const [other]=await fitpOpponent(archive,'000456',[]);
 assert.equal(other.matches[0].won,false);assert.equal(other.matches[0].opponents[0].name,'Mario Rossi');
 assert.equal((await fitpOpponent(archive,'000456',[other]))[0].matches.length,1);
 assert.equal(calls,1);
 const empty={async get(){calls++;return null}};await fitpOopRows(empty,players,[]);await fitpOopRows(empty,players,[]);assert.equal(calls,2);
});
test('FITP avatar, active tournament and opponent use the shared elimination rules',()=>{
 const js=fs.readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
 const event={...t,circuit:'fitp',playerId:'p',entryStatus:'iscritto',playerName:'X'};
 const ctx=vm.createContext({circuit:x=>x.circuit,tournamentCancelled:()=>false,state:{data:{tournaments:[event],matches:[]}}});
 for(const name of ['agendaKey','participationEvidence','playerTournamentInProgress','activeTournamentPlayers','weeklyActiveTournament','opponentTournamentInProgress']){
 const a=js.indexOf('function '+name+'(');vm.runInContext(js.slice(a,js.indexOf('\n}',a)+2),ctx);}
 const loss={...event,source:'fitp_oop',matchType:'singles',event:'SM14',date:'2026-12-11',outcomeConfirmed:true,status:'completed',won:false};
 for(const [matches,active] of [[[loss],false],[[{...loss,won:true,round:'Semi final'}],true],[[loss,{...loss,matchType:'doubles',event:'DM14',won:true,round:'Semi final'}],true],[[{...loss,outcomeConfirmed:false}],true],[[{...loss,round:'Finale',won:true}],false]]){
 ctx.state.data.matches=matches;const today='2026-12-12';
 assert.equal(ctx.activeTournamentPlayers(today).has('p'),active);assert.equal(!!ctx.weeklyActiveTournament({people:[event]},today),active);
 assert.equal(ctx.opponentTournamentInProgress({...event,matches},today),active);
 }
});
import {liveCatalog,mergeSlot} from './fitp-oop.mjs';
import {execFileSync} from 'node:child_process';
test('catalog includes tournaments without entries, deduplicates native IDs',()=>{
 const a={...t,competitionId:'00000000-0000-0000-0000-000000000001'};
 assert.equal(liveCatalog([a,a,{...a,competitionId:a.competitionId.replace(/1$/,'2')}],'2026-12-10').length,2);
});
test('conflicting slots isolated, results survive',()=>{
 const list=new Map(),bad=new Set(),s=slots('Q')[1];
 for(const item of [s,{...s,b:'Other'},s,slots('Q')[0]])mergeSlot(list,bad,item);
 assert.equal(list.size,1);assert.equal(bad.size,1);
 assert.equal(project(t,players,[...list.values()],games([pair('Mario Rossi','Other',2,'61 62')]))[0].won,true);
});
test('inline vs and partial PDF keep valid cells',()=>{
 const xml='<doc><page>'+['Campo 1','09:00','Mario Rossi vs. X Y','vs'].flatMap((line,y)=>line.split(' ').map((w,x)=>`<word xMin="${10*x}" xMax="${10*x+6}" yMin="${10*y}" yMax="${10*y+6}">${w}</word>`)).join('')+'</page></doc>';
 const pages=JSON.parse(execFileSync('python3',['src/v3/fitp-pdf.py'],{input:xml}));
 assert.equal(pages[0].missed,1);
 const [slot]=parse(pages,'2026-12-28');assert.equal(slot.a,'Mario Rossi');assert.equal(slot.b,'X Y');
});
import {automationControlPage} from '../../cloudflare/app-api/lib/admin-automation-control.mjs';
import {operationalWorkflowRows} from '../../cloudflare/app-api/lib/admin-operational-workflows.mjs';
test('FITP OOP switch binds to the live workflow in both states',async()=>{
 const rows=operationalWorkflowRows({items:[]}).filter(x=>x.workflow==='courtwatch-fitp-oop-live.yml');
 assert.equal(rows.length,1);
 const table='<h2>Workflow e watchdog</h2><table><th>Riferimento</th><tbody><tr><td><b>'+rows[0].label+'</b></td></tr></tbody></table>';
 for(const [state,action] of [['active','pause'],['disabled_manually','resume']]){
 const page=await automationControlPage(table,'diagnostica',{AUTOMATION_CONTROL:{list:async()=>[{id:123,name:'FITP OOP',state,path:'.github/workflows/'+rows[0].workflow}]}});
 assert.ok(page.includes('name="workflowId" value="123"')&&page.includes('name="action" value="'+action+'"'));
 }
});
test('named court beside numbered court and continuation across pages',()=>{
 const word=(x,y,t)=>`<word xMin="${x-1}" xMax="${x+1}" yMin="${y-1}" yMax="${y+1}">${t}</word>`;
 const page=xs=>'<page width="300">'+xs.map(x=>word(...x)).join('')+'</page>';
 const xml='<doc>'+page([[85,5,'Campo'],[115,5,'6'],[200,5,'CABIATE'],[100,20,'19:00'],[200,20,'A'],[211,20,'seguire'],[100,30,'Alpha'],[200,30,'Beta']])+page([[100,4,'vs'],[200,4,'vs'],[100,14,'Gamma'],[200,14,'Delta'],[200,24,'Zeta']])+'</doc>';
 const pages=JSON.parse(execFileSync('python3',['src/v3/fitp-pdf.py'],{input:xml}));
 const slots=parse(pages,'2026-12-28');
 assert.equal(pages[0].missed,0);
 assert.deepEqual(slots.map(m=>[m.court,m.a,m.b,m.followedBy]),[['Campo 6','Alpha','Gamma',false],['CABIATE','Beta','Delta Zeta',true]]);
});
import {activeFiles,reuseClosed,fullPass} from './fitp-oop.mjs';
test('only today and future PDFs, plus unknown names',()=>{
 assert.deepEqual(activeFiles(['20261227.pdf','20261228.pdf','20261229.pdf','20261228.pdf','undated.pdf'],'2026-12-28'),['undated.pdf','20261228.pdf','20261229.pdf']);
});
test('closed phase recheck after six hours and immediate reopen',()=>{
 assert.equal(reuseClosed({HasWinner:true},5,6),true);
 assert.equal(reuseClosed({HasWinner:true},5,21600005),false);
 assert.equal(reuseClosed({HasWinner:false},5,6),false);
});
test('all 112 first, one tail retry, counts are unique',async()=>{
 const catalog=Array.from({length:112},(_,competitionId)=>({competitionId})),first=new Set();
 const stats=await fullPass(catalog,8,async(t,i,retry)=>{
 if(retry)assert.equal(first.size,112);else first.add(t.competitionId);
 return t.competitionId>1||retry&&t.competitionId===1;
 },()=>false);
 assert.deepEqual([stats.done,stats.retried,stats.errors,stats.deferred],[111,2,1,0]);
 const stopped=await fullPass(catalog,8,async()=>true,()=>true);
 assert.equal(stopped.deferred,112);assert.equal(stopped.done,0);
});
import {fitpGate} from './fitp-oop.mjs';
test('no synchronized restart, isolated empty result slows down, repeated failures stop',async()=>{
 let time=0;const g=fitpGate({now:()=>time,wait:async ms=>{time+=ms},halt:()=>false});
 await Promise.all(Array.from({length:8},()=>g.before()));assert.equal(time,3500);
 g.record(204,false);await g.before();assert.equal(time,4500);
 g.record(200,true);for(let n=0;n<4;n++)g.record(200,false);
 assert.equal(g.reason(),'');g.record(200,false);
 await assert.rejects(g.before(),/paused/);
 for(const status of [403,429]){
  const h=fitpGate({halt:()=>false});h.record(status,false);await assert.rejects(h.before(),/paused/);
 }
});
import {splitLive,acceptsSlot,updateSchedule} from './fitp-oop.mjs';
test('each tournament assigned once, filter draws and emit only OOP matches',()=>{
 const list=Array.from({length:110},(_,i)=>({competitionId:String(i)}));
 const groups=splitLive(list,{},8);assert.equal(new Set(groups.flat()).size,110);assert.equal(groups.flat().length,110);
 const s=slots('Marco Verde')[1];assert.equal(acceptsSlot('SM14',s),true);assert.equal(acceptsSlot('SF14',s),false);
 const gs=games([pair('Mario Rossi','Marco Verde',1,'61 62'),pair('Mario Rossi','Altra Persona',2,'62 62')]);
 const rows=project(t,players,[s],gs,true);assert.equal(rows.length,1);assert.equal(rows[0].won,true);assert.equal(rows[0].date,s.date);
 assert.deepEqual(updateSchedule([s],[],'2025-09-02'),[s]);
});
import {fitpScore,cleanFitpRows} from '../../cloudflare/app-api/lib/fitp-live-normalize.mjs';
test('match tiebreak and walkovers across snapshots',()=>{
 assert.equal(fitpScore('36 61 108'),'3-6 6-1 10-8');
 for(const s of ['n.d','N.D.','n. d.'])assert.equal(fitpScore(s),'W/O');
 const [row]=cleanFitpRows([{source:'fitp_oop',result:'3-6 6-1 108'}]);
 assert.equal(row.retirementChecked,true);assert.equal(row.score,'3-6 6-1 10-8');
});
test('alternatives, native identity and distinct group records',()=>{
 const p={...players[0],membershipCard:'001111'};
 const list=[p,p,{...p,id:'other'}];
 const pending=project(t,list,slots('Luca Verdi o Andrea Blu'),[],true);
 assert.equal(pending.length,2);assert.deepEqual(pending[0].opponentOptions,['Luca Verdi','Andrea Blu']);
 const rows=project(t,list,slots('Luca Verdi o Andrea Blu'),games([pair('Mario Rossi','Luca Verdi',3),pair('Luca Verdi','Andrea Blu',4,'61 62')]),true);
 const clean=cleanFitpRows([...pending,...rows,{...pending[0],court:'Campo 5',time:'19:30'}]);
 assert.equal(clean.length,3);assert.equal(clean.filter(x=>x.opponent==='Luca Verdi').length,2);
});
test('named courts with identical labels stay separate',()=>{
 const word=(x,y,t)=>`<word xMin="${x}" xMax="${x+2}" yMin="${y}" yMax="${y+2}">${t}</word>`;
 const xml='<doc><page>'+word(1,1,'No.')+[100,220].map(x=>['OSIO','09:00','AA','vs','BB'].map((s,i)=>word(x,i*10+1,s)).join('')).join('')+'</page></doc>';
 const [page]=JSON.parse(execFileSync('python3',['src/v3/fitp-pdf.py'],{input:xml}));
 assert.equal(new Set(page.cells.map(c=>c.court)).size,2);
});
test('retain FITP court suffixes, multiline rest and explicit TBA',()=>{
 const word=(x,y,t)=>`<word xMin="${x}" xMax="${x+2}" yMin="${y}" yMax="${y+2}">${t}</word>`;
 const xml='<doc><page>'+word(1,1,'No.')+[100,250].map((x,i)=>[i?'Campo 1 Resina':'Campo 1',i?'Orario e campo da definire':'Dopo debito riposo non',i?'':'prima delle 12:00','Singolare Maschile Under 14','AA','vs','BB'].map((s,j)=>s?s.split(' ').map((v,k)=>word(x-10+k*6,j*12+1,v)).join(''):'').join('')).join('')+'</page></doc>';
 const rows=parse(JSON.parse(execFileSync('python3',['src/v3/fitp-pdf.py'],{input:xml})),'20261228');
 assert.deepEqual(rows.map(r=>r.court),['Campo 1','Campo 1 Resina']);
 assert.deepEqual([rows[0].afterRest,rows[0].notBefore,rows[0].time],[true,true,'12:00']);
 assert.ok(rows[1].courtPending&&rows[1].schedulePending&&!rows[1].clockMissing);
});
test('FITP separates venues and flags unknown footer pairings',()=>{
 const word=(x,y,t)=>'<word xMin="'+x+'" xMax="'+(x+2)+'" yMin="'+y+'" yMax="'+(y+2)+'">'+t+'</word>';
 const page=(venue,ref)=>'<page>'+word(100,1,venue)+word(100,12,'Orario di lunedi')+word(1,24,'No.')+['Campo 1','09:00','ROSSI','vs','BIANCHI'].map((t,i)=>word(100,24+i*12,t)).join('')+word(50,90,ref)+word(300,90,'Direttore')+word(340,90,'di')+word(360,90,'gara')+'</page>';
 const input='<doc>'+page('Appia','ROSSI vs BIANCHI')+page('Garden','NERI vs VERDI')+'</doc>';
 const pages=JSON.parse(execFileSync('python3',['src/v3/fitp-pdf.py'],{input}));
 assert.deepEqual(pages.map(p=>p.missed),[0,1]);
 assert.deepEqual(parse(pages,'20261228').map(r=>r.court),['Campo 1 · Appia','Campo 1 · Garden']);
});
test('FITP absent flag supplies W/O even when the score is empty',()=>{
 const g=games([{...pair('Mario Rossi','Luca Verdi',12),IsAssente2:true,PrimoTeamVincitore:true}])[0];
 assert.equal(g.score,'W/O');assert.equal(g.win,0);
 assert.equal(games([pair('Mario Rossi','Luca Verdi',13)])[0].score,'');
});
test('daily FITP heading takes precedence over tournament end and filename',()=>{
 const cell={court:'Campo 1',lines:['Inizio ore: 12:00','AA BB','vs','CC DD']};
 const title='Christmas Edition dal 22/12/26 al 07/01/2027 ';
 const read=(header,file)=>parse([{header:title+header,cells:[cell]}],file)[0].date;
 assert.equal(read('Orario di lunedì 28 dicembre 2026','20261228.pdf'),'2026-12-28');
 assert.equal(read('Orario di martedì 29 dicembre 2026','20261228.pdf'),'2026-12-29');
 assert.equal(read('Orario di 29/12/2026','20261229.pdf'),'2026-12-29');
});
test('FITP final counts down from actual draw depth and carries Q, seed and rank only in that draw',()=>{
 const first={...pair('Mario Rossi','A B',1),Turno:1,PostoRiservato1:true,TestaDiSerie1:4,Categoria1:'3.2'};
 const rows=drawRows({categoryCode:'SM14',shortPhase:'FINALE'},{results:[{partite:[first,...[2,3,4,5,6].map(i=>({...pair('X Y','Mario Rossi',i),Turno:i}))]},{partite:[{...pair('X Y','Mario Rossi',9),Turno:1}]}]});
 assert.deepEqual(rows.slice(0,6).map(r=>r.roundLabel),['1° turno','2° turno','1/8','QF','SF','F']);
 const p=rows[1].teams[1][0];assert.deepEqual([p.entry,p.seed,p.fitpRanking],['Q',4,'3.2']);
 assert.equal(rows[6].teams[1][0].entry,'');
});
test('FITP retains intermediate draw when a qualifier is still missing',()=>{
 const g=drawRows({categoryCode:'SM14',shortPhase:'INTERMEDIO'},{results:[{partite:[{...pair('Mario Rossi','',12),Turno:1,PostoRiservato2:true}]}]});
 const [row]=project(t,players,slots('Q'),g,true);
 assert.equal(row.roundLabel,'Tabellone intermedio');assert.equal(row.opponentEntryTypes[0],'Q');assert.equal(row.opponentPending,true);
});
test('FITP opponent screen keeps live matches and their category',()=>{
 const js=fs.readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
 const ctx=vm.createContext({circuit:m=>m.circuit,iso:()=> '2026-12-28',withoutPucItfReferences:x=>x,opponentTournamentWindow:x=>x});
 vm.runInContext(js.slice(js.indexOf('function opponentHistoryProjection('),js.indexOf('function opponentTournamentInProgress(')),ctx);
 const r=ctx.opponentHistoryProjection({tournaments:[{circuit:'fitp',matches:[{source:'fitp_oop',roundLabel:'QF'}]}]});
 assert.equal(r.tournaments[0].matches[0].roundLabel,'QF');
});
import {singlesCategories} from './fitp-oop.mjs';
test('FITP singles filters include four players without metadata and ignore mixed events',()=>{
 const owners=Array.from({length:16},(_,i)=>({id:'player'+i,membershipCard:String(100000+i),sex:i<12?(i%2?'M':'F'):''}));
 const event=(Gender,list,kind='Singolare')=>({Gender,TournamentDescription:kind+' Under 14',Participants:list.map(p=>({MembershipCard:p.membershipCard}))});
 const Tournaments=[event('M',owners.filter((_,i)=>i%2)),event('F',owners.filter((_,i)=>!(i%2))),event('M',owners,'Doppio')];
 const info=singlesCategories({Tournaments},owners);
 assert.equal(owners.filter(p=>p.sex||info[p.id]).length,16);
 assert.equal(info.player12,'F');assert.equal(info.player13,'M');
 assert.equal(singlesCategories({Tournaments:[...Tournaments,event('M',[owners[12]])]},owners).player12,undefined);
});
test('retirement comes from the official flag, not an incomplete score',()=>{
 const [first,second]=games([{...pair('A','B',1,'76 10'),IsRitirato2:true},pair('C','D',2,'36 61 108')]);
 assert.equal(first.retired,true);assert.equal(second.retired,false);
});
import {fitpSinglesCategories} from '../../cloudflare/app-api/lib/fitp-oop-reader.mjs';
test('FITP singles cache shares reads including absent documents, retries errors',async()=>{
 let reads=0;
 const bucket={async get(){reads++;return null}};
 await Promise.all([fitpSinglesCategories(bucket),fitpSinglesCategories(bucket)]);
 await fitpSinglesCategories(bucket);assert.equal(reads,1);
 let n=0;
 const other={async get(){if(!n++)throw Error('offline');return {json:async()=>({a:'F'})}}};
 await assert.rejects(fitpSinglesCategories(other));
 assert.equal((await fitpSinglesCategories(other)).a,'F');
 await fitpSinglesCategories(other);assert.equal(n,2);
});
test('FITP does not read a surname ending in prima as a clock',()=>{
 const [m]=parse([{header:'Orario di giovedì 31 dicembre 2026',cells:[{court:'Campo 5',lines:['Inizio ore: 13:00','Singolare Femminile Open','A B o LANCIAPRIMA ANNA','vs','C D o E F']}]}],'20261231.pdf');
 assert.equal(m.a,'A B o LANCIAPRIMA ANNA');assert.equal(m.time,'13:00');
});

import {clubProvince} from '../../cloudflare/app-api/lib/club-provinces.mjs';
test('Q is the only observed player, existing schedule and unobserved Rossi',()=>{
 const g=games([{...pair('Mario Rossi','Andrea Della Carità',1),PostoRiservato2:true}]);
 const rows=project(t,[{id:'q',name:'Andrea Della Carità'}],slots('Q'),g,true);
 assert.equal(rows.length,1);
 assert.deepEqual([rows[0].playerId,rows[0].opponent,rows[0].playerEntryType,rows[0].courtMatchNumber],['q','Mario Rossi','Q',2]);
});
const uiSource=fs.readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
function uiSlice(start,end){return uiSource.slice(uiSource.indexOf(start),uiSource.indexOf(end,uiSource.indexOf(start)+1))}
test('FITP pending Mainetti, category and uppercase rounds',()=>{
 const c={};vm.createContext(c);vm.runInContext(uiSlice('function agendaGenderClass(','function agendaGenderLabel(')+uiSlice('function fitpObservedCategoryKey(','function fitpObservedDrawRows('),c);
 const row={source:'fitp_oop',event:'Singolare Femminile Under 14',roundLabel:'Tabellone iniziale'};
 assert.equal(c.agendaEventCode(row),'SF14');assert.equal(c.agendaGenderClass(row),'girls');
 assert.equal(c.agendaRoundCode(row),'TAB. INIZIALE');assert.equal(c.agendaRoundCode({...row,roundLabel:'1° turno'}),'1° TURNO');
});
test('opponent club municipality, province and year categories',()=>{
 const c={displayPlayerClub:s=>s};vm.createContext(c);vm.runInContext(uiSlice('function opponentFitpClubText(','function opponentEuropeRankingText('),c);
 const m={club:'TC Brianza',clubCity:'Monza',clubRegion:'Lombardia',clubProvince:clubProvince('Monza','Lombardia')};
 assert.equal(c.opponentFitpClubText(m),'TC Brianza (Monza, MB, LOMBARDIA)');
 assert.equal(c.opponentFitpClubText({...m,club:'TC Monza'}),'TC Monza (MB, LOMBARDIA)');
 assert.deepEqual([2016,2014,2012,2010,2008,2007,1991,1986,null].map(birthYear=>c.opponentAgeLabel({birthYear},2026)),['U10','U12','U14','U16','U18','O18','O35','O40','']);
});
test('Altri uses consistent singles evidence, ignores mixed doubles and restores eligible selection',()=>{
 const data={matches:['SF14','BS16','GS18','DX14','SM14','SF14'].map((event,i)=>({event,playerId:[1,2,3,4,5,5][i]})),players:[1,2,3,4,5].map(id=>({id}))};
 const c={PLAYER_DEMOGRAPHICS:{},state:{data,month:new Date(),sexFilter:'F',categoryFilters:new Set()}};
 vm.createContext(c);vm.runInContext(uiSlice('function playerDemographics(','function renderFilters('),c);
 assert.deepEqual(Array.from(c.calendarEligiblePlayers(),p=>p.id),[1,3]);c.state.sexFilter='M';
 assert.deepEqual(Array.from(c.calendarEligiblePlayers(),p=>p.id),[2]);
});
test('opponent age prioritizes birth, official category, then current season evidence',()=>{
 const c={};vm.createContext(c);vm.runInContext(uiSlice('function opponentAgeLabel(','function opponentEuropeRankingText('),c);
 const matches=['SF16','Girls Singles Under 14','GS12'].map(event=>({event,date:'2026-03-01',status:'completed'}));
 const data={tournaments:[{matches}]},age=()=>c.opponentSeasonAge(data,'2026-12-29');
 assert.equal(age(),'U12*');matches.pop();assert.equal(age(),'U14*');
 matches.push({event:'SF10',date:'2025-12-01',won:true},{event:'SF10',date:'2026-12-30',won:true},{event:'SF10',date:'2026-12-29',walkover:true,won:true});
 assert.equal(age(),'U14*');data.fitpMetadata={ageCategory:'Under 12'};assert.equal(age(),'U12');
 data.profile={birthYear:2016};assert.equal(age(),'U10');
 assert.equal(c.opponentSeasonAge({},'2026-12-29'),'');
});
test('estimated category is displayed without an asterisk',()=>{
 const c={profileRanking:{innerHTML:'3.2 FITP'},esc:x=>x,data:{},opponentSeasonAge:()=> 'U14*'};
 vm.runInNewContext(uiSlice('  if(profileRanking){\n    const age=opponentSeasonAge(data);','  const nationality = $("opponentProfileCurrentNationality");'),c);
 assert.match(c.profileRanking.innerHTML,/>U14<\/span>3.2 FITP/);
 assert.ok(!c.profileRanking.innerHTML.includes('*'));
});
test('age uses personal entries before the tournament window and resets in January',()=>{
 const c={};vm.createContext(c);vm.runInContext(uiSlice('function opponentAgeLabel(','function opponentEuropeRankingText('),c);
 const data={ageEntries:[{startDate:'2027-01-20',event:'Singolare Maschile Under 12'},{startDate:'2027-01-03',event:'BS14'}],ageMatches:[{date:'2026-12-29',event:'SM10',won:true}]};
 assert.equal(c.opponentSeasonAge(data,'2026-12-29'),'U10*');
 assert.equal(c.opponentSeasonAge(data,'2027-01-01'),'U12*');
 data.ageMatches.push({date:'2027-01-02',event:'SM14',won:true});
 data.ageEntries.push({startDate:'2027-02-01',event:'Under 10/12'});
 assert.equal(c.opponentSeasonAge(data,'2027-01-03'),'U12*');
 data.ageEntries.push({startDate:'2027-02-01',event:'SM10'});
 assert.equal(c.opponentSeasonAge(data,'2027-01-03'),'U10*');
});

import {phaseComplete} from './fitp-oop.mjs';
test('FITP provisional singles require matching feeder positions, disappear after loss and resolve on win',()=>{
 const s={...slots('Q')[1],a:'Mario Rossi o q',b:'q o Luca Verdi'};
 const prev={...pair('Mario Rossi','',1),Turno:1,Posizione:15,PostoRiservato2:true};
 const second={...pair('','Luca Verdi',2),Turno:1,Posizione:16,PostoRiservato1:true};
 const next={...pair('','',3),Turno:2,Posizione:8};
 const list=()=>drawRows({categoryCode:'SM14',phaseId:'x',tournamentId:1,phase:'Tabellone intermedio'},{results:[{partite:[prev,second,next]}]});
 const run=()=>project(t,players,[s],list(),true);
 assert.equal(run().length,1);assert.equal(run()[0].conditionalFitp,true);assert.equal(run()[0].roundLabel,'Tabellone intermedio');
 assert.deepEqual(run()[0].opponentOptions,['Q','Luca Verdi']);
 next.Posizione=6;assert.equal(run().length,0);next.Posizione=8;
 prev.Nome2='Paolo Blu';next.Nome1='Paolo Blu';assert.equal(run().length,0);
 next.Nome1='Mario Rossi';next.Nome2='Luca Verdi';
 assert.equal(run().length,1);assert.equal(run()[0].opponent,'Luca Verdi');assert.equal(run()[0].conditionalFitp,undefined);
});
test('FITP fixed side gets round before opponent winner is known',()=>{
 const a={...pair('A B','B C',4),Turno:1,Posizione:35};
 const b={...pair('','Mario Rossi',5),Turno:2,Posizione:18};
 const g=drawRows({categoryCode:'SM14',tournamentId:1,phaseId:'x',phase:'Tabellone finale'},{results:[{partite:[a,b,{...pair('','',6),Turno:7}]}]});
 const [m]=project(t,players,slots('A B o B C'),g,true);
 assert.equal(m.roundLabel,'2° turno');assert.ok(!m.conditionalFitp);
});
test('FITP doubles still open after first score, single draw labels and full final',()=>{
 const g=drawRows({categoryCode:'DF',phase:'Tabellone Unico'},{results:[{partite:[{...pair('A B','C D',1,'64 64'),Turno:1},{...pair('A B','E F',2),Turno:2}]}]});
 assert.equal(g[0].roundLabel,'SF');assert.equal(phaseComplete(g),false);
 g[1].score='6-3 6-2';g[1].win=1;assert.equal(phaseComplete(g),true);
});
test('ITF native singles codes and positive rankings supply missing sex',()=>{
 const c={PLAYER_DEMOGRAPHICS:{},state:{data:{matches:[{playerId:'x',event:'B-S-M-KO'},{playerId:'y',matchId:'abc_G-S-Q-KO_2'}]}}};
 vm.createContext(c);vm.runInContext(uiSlice('function playerDemographics(','function renderFilters('),c);
 assert.equal(c.playerDemographics({id:'x'}).sex,'M');assert.equal(c.playerDemographics({id:'y'}).sex,'F');
 assert.equal(c.playerDemographics({itfJuniorRanking:{category:'B',ranking:8}}).sex,'M');
 assert.equal(c.playerDemographics({itfJuniorRanking:{category:'B',ranking:null}}).sex,'');
});
test('FITP opponent age retains the lowest personal entry even when original match is excluded',async()=>{
 const gs=games([pair('Mario Rossi','Luca Verdi',12)]);
 const entrant={Name:'Luca',Surname:'Verdi',MembershipCard:'000456'};
 bindProfiles({Tournaments:[16,14].map(age=>({Participants:[entrant],TournamentDescription:'Singolare Maschile Under '+age}))},gs,players);
 const rows=project(t,players,slots('Luca Verdi'),gs,true);
 const evidence=[],archive={async get(){return {json:async()=>({A:rows})}}};
 assert.deepEqual(await fitpOpponent(archive,'000456',[],rows[0].id,evidence),[]);
 assert.deepEqual(evidence,[{event:'U14',startDate:t.startDate}]);
});
test('FITP-only opponent suppresses the Europe absence message while retaining the FITP ranking',()=>{
 const c={profileRanking:{},data:{fitpMetadata:{ranking:'3.2'},circuitProfiles:[{circuit:'fitp'}]},tournaments:[],profile:{europeRankingStatus:'unranked'},opponentFitpRankingText:m=>m.ranking+' FITP'};
 vm.createContext(c);vm.runInContext(uiSlice('function opponentEuropeRankingText(','function opponentTournamentAcceptanceLabel(')+uiSlice('    const teLinked=','    profileRanking.hidden ='),c);
 assert.equal(c.profileRanking.textContent,'3.2 FITP');
});
test('FITP three alternatives trace two rounds, bind the qualifier and prune each eliminated player',()=>{
 const s={...slots('Q')[1],a:'Lin A',b:'Monti B o Mainetti C o q'};
 const first={...pair('Mainetti C','Pozzi D',701),Turno:1,Posizione:32,PostoRiservato2:true};
 const second={...pair('Monti B','',702),Turno:2,Posizione:16};
 const last={...pair('Lin A','',703),Turno:3,Posizione:8};
 const all=['Lin A','Mainetti C','Monti B','Pozzi D'].map(name=>({name,id:name}));
 const run=()=>project(t,all,[s],drawRows({categoryCode:'SM14',phaseId:'phase',tournamentId:10,phase:'Tabellone intermedio'},{results:[{partite:[first,second,last]}]}),true);
 const find=name=>run().find(m=>m.playerId===name);
 assert.equal(run().length,4);assert.match(find('Mainetti C').condition,/2 turni/);
 assert.equal(find('Mainetti C').fitpDrawMatch,'phase|703');
 assert.deepEqual(find('Lin A').opponentOptions,['Monti B','Mainetti C','Pozzi D']);
 first.PrimoTeamVincitore=true;first.Risultato='60 60';second.Nome2='Mainetti C';
 assert.equal(find('Pozzi D'),undefined);assert.match(find('Mainetti C').condition,/turno precedente/);
 second.SecondoTeamVincitore=true;second.Risultato='62 63';last.Nome2='Mainetti C';
 assert.equal(run().length,2);assert.equal(find('Monti B'),undefined);
 assert.equal(find('Mainetti C').opponent,'Lin A');assert.equal(find('Mainetti C').conditionalFitp,undefined);
 last.Nome2='Monti B';second.SecondoTeamVincitore=false;second.PrimoTeamVincitore=true;
 assert.equal(find('Mainetti C'),undefined);
});

test('only the exact Ancona holiday PDF version is excluded; replacement and other source documents remain active',()=>{
 const id='AE3025E8-4AB2-4E1C-81E3-5E4AA048EFAC',file='orariodigioco_20270101.pdf',hash='0dd3eae1b675fcbf14d1fd5f1cfaf2b475e225790cd6f6734cd611c6d72ab2d4';
 assert.deepEqual(excludedOopPdf(id,file,hash),{date:'2027-01-01',reason:'official_no_play_holiday'});
 assert.deepEqual(excludedOopPdf(id.toLowerCase(),file,hash),{date:'2027-01-01',reason:'official_no_play_holiday'});
 for(const args of [[id,file,'1'.repeat(64)],['OTHER',file,hash],[id,'orariodigioco_20261231.pdf',hash],[id,'orariodigioco_20270102.pdf',hash],[id,'replacement_20270101.pdf',hash],[id,file,undefined]])assert.equal(excludedOopPdf(...args),null);
 const source=fs.readFileSync(new URL('../../cloudflare/app-api/scripts/fitp-oop.mjs',import.meta.url),'utf8');
 const check=source.indexOf('const excluded=excludedOopPdf(id,file,hash);');assert(check>source.indexOf('hash=hashOf(bytes)'));assert(check<source.indexOf('const pages=decode(bytes)'));
 assert.match(source,/if\(!parsed.length\)throw Error\('PDF senza incontri riconosciuti'\)/);
});

test('both verified Tolentino no-play notices are exact exclusions, never a tournament-wide or empty-PDF exemption',()=>{
 const file='orariodigioco_20270101.pdf',rows=[
  ['718EF2DE-C633-474C-B60C-4108D13A1061','278aa3ac253a6ed605a2187609491c9863964536a05f7213a968fd07d59ea939'],
  ['45C4B175-59AF-49AF-8B6E-539D1B1E3EB6','56a7131b084a05f020ceae1d08b370d6b514cb3a3f4fd32de107e9ed1912ea44']
 ];
 for(const [id,hash] of rows){
  assert.deepEqual(excludedOopPdf(id,file,hash),{date:'2027-01-01',reason:'official_no_play_holiday'});
  assert(excludedOopPdf(id.toLowerCase(),file,hash));
  for(const args of [[id,file,'0'.repeat(64)],[id,file,undefined],[id,'orariodigioco_20261231.pdf',hash],[id,'orariodigioco_20270102.pdf',hash],[id,'another_20270101.pdf',hash],['OTHER',file,hash]])assert.equal(excludedOopPdf(...args),null);
 }
 assert.equal(excludedOopPdf(rows[0][0],file,rows[1][1]),null);
 assert.equal(excludedOopPdf('UNKNOWN',file,undefined),null);
 assert.deepEqual(activeFiles([file,'orariodigioco_20261231.pdf','orariodigioco_20270102.pdf'],'2026-12-31'),['orariodigioco_20261231.pdf',file,'orariodigioco_20270102.pdf']);
});
