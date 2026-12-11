import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
const source=await fs.readFile(new URL('../../v3.js',import.meta.url),'utf8');
function ui(){
 const c={esc:v=>String(v??''),readablePerson:v=>String(v||''),nationalityHtml:v=>`<flag>${v||''}</flag>`,knownNationality:(_n,v)=>v,circuit:m=>m.circuit||'tennis-europe',teRankHtml:v=>v?`<rank>${v}</rank>`:'',state:{data:{players:[]}},monitoredNationality:()=>'',courtWatchPlayerByName:()=>null,participantLinkHtml:(_m,_r,_n,_i,html)=>html,displayPlayerClub:v=>v,opponentHistoryRanking:p=>p.ranking,readableText:v=>v};vm.createContext(c);
 for(const [a,b] of [['const normalizedDesignation =','const circuit ='],['function pendingOpponentHtml(', 'function courtWatchPlayerByName('],['function opponentHtml(', 'function agendaResultHtml('],['function playerLabelHtml(', 'function playerTeamHtml('],['function agendaPlayerTeamLinksHtml(', 'function agendaTeamNames('],['function opponentHistoryPersonHtml(', 'function opponentHistoryResultText('],['function agendaPlayerTeamHtml(', 'function agendaPlayerTeamLinksHtml('],['function matchHistoryRowHtml(', 'function matchHistorySectionsHtml(']])vm.runInContext(source.slice(source.indexOf(a),source.indexOf(b)),c);
 return c;
}
test('Agenda shows seed plus entry for observed player, partner and both doubles opponents without ranking',()=>{
 const c=ui(),m={playerId:'p',playerName:'Mario Rossi',playerSeed:4,playerEntryType:'Q',playerDesignation:'Q',playerTeRanking:100,partner:'Andrea Verdi',partnerSeeds:[2],partnerEntryTypes:['WC'],partnerTeRankings:[200],opponentOptions:['Luigi Bianchi','Marco Neri'],opponentSeeds:[1,null],opponentEntryTypes:['LL','WC'],opponentTeRankings:[300,400]};
 const own=c.agendaPlayerTeamLinksHtml(m),op=c.opponentHtml(m,{op:'Luigi Bianchi / Marco Neri'},true);
 assert.match(own,/>4<.*>Q</);assert.match(own,/>2<.*>WC</);assert.match(op,/>1<.*>LL</);assert.match(op,/>WC</);assert(!own.includes('<rank>'));assert(!op.includes('<rank>'));assert.equal((own.match(/>Q</g)||[]).length,1);
});
test('qualifying seed stays on its row and is absent on main Q row',()=>{
 const c=ui();const q=c.agendaPlayerTeamLinksHtml({playerName:'Mario Rossi',playerSeed:3}),main=c.agendaPlayerTeamLinksHtml({playerName:'Mario Rossi',playerEntryType:'Q'});
 assert.match(q,/>3</);assert(!main.includes('>3<'));assert.match(main,/>Q</);
});
test('legacy inline compound annotations remain labels in Agenda and disappear in ranking-only pages',()=>{
 const c=ui(),m={playerName:'Mario Rossi [4, Q]',playerTeRanking:99};assert.match(c.agendaPlayerTeamLinksHtml(m),/>4<.*>Q</);
 const personal=c.playerLabelHtml(m.playerName,'ITA',99,'WC');assert(!personal.includes('participantDesignation'));assert(!personal.includes('[4'));assert.match(personal,/<rank>99<\/rank>/);
 const history=c.opponentHistoryPersonHtml({name:'Mario Rossi [4] [Q]',designation:'WC',ranking:99});assert(!history.includes('participantDesignation'));assert(!history.includes('[Q]'));assert.match(history,/99/);
});
test('profile opponents keep ranking without entry or seed labels; unknown Agenda label remains absent',()=>{
 const c=ui(),m={opponentOptions:['Mario Rossi [Q]'],opponentTeRankings:[77],opponentDesignations:['WC'],opponentSeeds:[2]};const html=c.opponentHtml(m,{op:'Mario Rossi'});assert.match(html,/<rank>77<\/rank>/);assert(!html.includes('participantDesignation'));
 assert(!c.agendaPlayerTeamLinksHtml({playerName:'No Label',playerTeRanking:888}).includes('<rank>'));
});
test('possible opponent labels render only in Agenda',()=>{
 const c=ui(),m={possibleOpponents:['Mario Rossi','Luigi Bianchi'],possibleOpponentSeeds:[1,2],possibleOpponentEntryTypes:['Q','LL']};assert.match(c.pendingOpponentHtml(m,true),/>1<.*>Q<.*>2<.*>LL</);assert(!c.pendingOpponentHtml(m).includes('participantDesignation'));
});
test('real candidate generation retains seed and entry separately for all doubles participants',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'te-agenda-labels-')),cwd=path.join(root,'cloudflare/app-api');
 try{
  await fs.mkdir(path.join(root,'dist/v3'),{recursive:true});await fs.mkdir(path.join(cwd,'seed-tennis-europe-oop'),{recursive:true});
  const players=[{id:'1',name:'Mario Rossi',seed:4,entryType:'Q',designation:'Q'},{id:'2',name:'Andrea Verdi',seed:4,entryType:'WC',designation:'WC'},{id:'3',name:'Luigi Bianchi',seed:2,entryType:'LL',designation:'LL'},{id:'4',name:'Marco Neri',seed:2,entryType:'',designation:'2'}];
  const m={id:'match',competitionId:'T',date:'20261210',event:'BD14 - Boys Doubles 14 Main Draw',round:'Final',status:'scheduled',players,teams:[['1','2'],['3','4']],court:'Court 1',courtMatchNumber:1};
  const files={'dist/v3/tennis_europe_oop_historical.json':{tournaments:[],matches:[]},'dist/v3/tennis_europe_oop_live.json':{tournaments:[{competitionId:'T',tournamentName:'Test'}],matches:Array.from({length:149},(_,i)=>({...m,id:'match-'+i,courtMatchNumber:i+1}))},'dist/v3/manual_matches.json':{matches:[]},'players.json':{players:[{id:'owner',name:'Mario Rossi',circuits:['tennis-europe']}]}};
  for(const [name,value] of Object.entries(files))await fs.writeFile(path.join(root,name),JSON.stringify(value));
  execFileSync(process.execPath,[new URL('../../cloudflare/app-api/scripts/generate-tennis-europe-app-candidates.mjs',import.meta.url).pathname],{cwd,stdio:'pipe'});
  const sql=await fs.readFile(path.join(cwd,'seed-tennis-europe-oop/04-app-match-candidates.sql'),'utf8');
  for(const fragment of ['"playerSeed":4','"playerEntryType":"Q"','"partnerSeeds":[4]','"partnerEntryTypes":["WC"]','"opponentSeeds":[2,2]','"opponentEntryTypes":["LL",""]'])assert(sql.includes(fragment),fragment);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

import {hydrateAgendaDesignationArchive} from './tennis-europe-agenda-designation-archive.mjs';
import {acquireTournamentDesignations} from './tennis-europe-designation-archive.mjs';
import {reconcileDesignations} from './tennis-europe-designation-reconciliation.mjs';
import {network,tournament} from './tennis-europe-designation-fixture.mjs';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
async function historicalFixture(){
 const s=await acquireTournamentDesignations(tournament,network().get,'2026-12-10');s.reconciliation=reconcileDesignations(s);
 const prefix='tennis-europe/oop-designations/v2',body=gzipSync(JSON.stringify(s)),sha256=createHash('sha256').update(body).digest('hex'),key=`${prefix}/objects/${tournament.competitionId}/${sha256}.json.gz`,record={status:'captured',sourcePolicy:'oop_only',key,sha256,reconciliation:{status:'verified'}};
 const files=new Map([[key,body]]);for(let i=0;i<16;i++)files.set(`${prefix}/shards/${i}.json`,Buffer.from(JSON.stringify({tournaments:i===0?{[tournament.competitionId]:record}:{}})));
 const matches=s.pages.map(p=>{const c=p.cards[0];return {id:p.date,competitionId:tournament.competitionId,date:p.date.replace(/(\d{4})(\d{2})(\d{2})/,'$1-$2-$3'),event:c.event,round:c.round,drawUrl:`https://te.tournamentsoftware.com/tournament/${tournament.competitionId}/draw/${c.drawId}`,players:c.players.map(p=>({id:p.id,name:p.name,seed:99,entryType:'WC'}))};});
 const reads=[];return{historical:{tournaments:[tournament],matches},live:{matches:[]},registry:{players:[{name:'Mario Rossi',circuits:['tennis-europe']}]},files,key,reads,read:async key=>{reads.push(key);return files.get(key)||null;},write:async(key,body)=>{files.set(key,body);}};
}
test('historical acquired labels reach Agenda with exact draw scopes and compact cache reuse',async()=>{
 const f=await historicalFixture();const report=await hydrateAgendaDesignationArchive(f);assert.equal(report.matchedMatches,3);assert.equal(report.unmatchedMatches,0);
 assert.deepEqual(f.historical.matches.map(m=>[m.players[0].seed,m.players[0].entryType]),[[3,''],[null,'Q'],[2,'']]);
 assert.equal(f.reads.filter(k=>k===f.key).length,1);await hydrateAgendaDesignationArchive(f);assert.equal(f.reads.filter(k=>k===f.key).length,1);
});
test('historical label archive never overrides newer live matches and corrupt evidence blocks import',async()=>{
 const f=await historicalFixture();f.live.matches=[...f.historical.matches];assert.equal((await hydrateAgendaDesignationArchive(f)).matches,0);assert.equal(f.reads.length,0);
 const bad=await historicalFixture();bad.files.set(bad.key,Buffer.from('corrupt'));await assert.rejects(hydrateAgendaDesignationArchive(bad),/object_corrupt/);assert.equal(bad.historical.matches[0].players[0].seed,99);
});

test('tournament restores opponent-only rows and prior ranking while personal rows hide only labels',()=>{
 const c=ui();Object.assign(c,{matchMeta:m=>({op:m.opponent}),matchResultText:()=>'',fullMatchRoundLabel:m=>m.round,matchAnalysisButton:()=>'',displayDate:d=>d});
 const m={id:'fixture',playerId:'sesti',playerName:'Sesti',playerSeed:4,playerEntryType:'Q',playerTeRanking:100,opponent:'Opponent',opponentSeeds:[2],opponentEntryTypes:['WC'],opponentTeRankings:[200],round:'Round of 16',date:'2026-10-10'};
 const tournament=c.matchHistoryRowHtml(m,[],true),profile=c.matchHistoryRowHtml(m,[]);
 assert(!tournament.includes('Sesti'));assert.match(tournament,/>WC</);assert.match(tournament,/<rank>200<\/rank>/);
 assert(!profile.includes('participantDesignation'));assert.match(profile,/<rank>200<\/rank>/);
 assert(source.includes('const matchRows = matchHistorySectionsHtml(rows, true)'));
 assert(source.includes('if (futureEurope) loadFutureTournamentEuropeRankings'));
});
test('native nested OOP participants reach Agenda after serialization, without losing either label or a ranking',()=>{
 const c=ui(),m={playerName:'Mario Rossi',playerTeRanking:99,partner:'Andrea Verdi',partnerTeRankings:[88],opponentOptions:['Luigi Bianchi','Marco Neri'],opponentTeRankings:[77,66],players:[{id:'p',name:'Mario Rossi',seed:4,entryType:'Q'},{id:'a',name:'Andrea Verdi',seed:4,entryType:'Q'},{id:'b',name:'Luigi Bianchi',seed:2,entryType:'WC'},{id:'c',name:'Marco Neri',seed:2,entryType:'LL'}]};
 const row=JSON.parse(JSON.stringify(m)),own=c.agendaPlayerTeamLinksHtml(row),op=c.opponentHtml(row,{op:'Luigi Bianchi / Marco Neri'},true);
 assert.match(own,/>4<.*>Q<.*>4<.*>Q</);assert.match(op,/>2<.*>WC<.*>2<.*>LL</);assert(!own.includes('<rank>'));assert(!op.includes('<rank>'));
 assert.match(c.opponentHtml(row,{op:'Luigi Bianchi / Marco Neri'}),/<rank>77<\/rank>.*<rank>66<\/rank>/);
});

import {historyFromSources} from '../../cloudflare/app-api/lib/personal-tennis-europe-history.mjs';
test('archived OOP annotations survive JSON, native historical API projection and actual Agenda renderer',async()=>{
 const f=await historicalFixture();await hydrateAgendaDesignationArchive(f);const c=ui();
 for(const source of JSON.parse(JSON.stringify(f.historical.matches))){
  const people=source.players.map((p,i)=>({match_id:source.id,participant_key:p.id,source_player_id:p.id,display_name:p.name,normalized_name:p.name.toLowerCase(),team_index:i<source.players.length/2?0:1,nationality:'ITA',payload:JSON.stringify(p)}));
  const self=people[0],history=historyFromSources({id:'owner',name:self.display_name},'tennis-europe',self.source_player_id,new Set(),[{match_id:source.id,tournament_id:'T',played_date:source.date,match_payload:JSON.stringify(source),tournament_payload:'{}',history_participants:JSON.stringify(people)}]);
  const m=history.matches[0],html=c.agendaPlayerTeamLinksHtml(m);
  for(const value of [source.players[0].seed,source.players[0].entryType].filter(Boolean))assert(html.includes('>'+value+'<'));
  if(source.players[0].entryType==='Q')assert(!html.includes('>3<'));
 }
});
