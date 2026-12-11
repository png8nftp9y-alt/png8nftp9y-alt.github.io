import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
const t={playerId:'p1',competitionId:'cup',circuit:'tennis-europe',startDate:'2026-12-07',endDate:'2026-12-13',drawConfirmed:true};
const m=(extra={})=>({playerId:'p1',competitionId:'cup',circuit:'tennis-europe',event:'GS14 Main Draw',round:'Round of 32',date:'2026-12-07',status:'completed',outcomeConfirmed:true,won:false,...extra});
function context(){const ctx={iso:()=> '2026-12-07',circuit:t=>t.circuit,tournamentCancelled:t=>!!t.cancelled,state:{data:{tournaments:[],matches:[]}}};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('// Shared presentation state:'),source.indexOf('function renderPlayers()')),ctx);return ctx;}
test('all three circuits: confirmed presence without outcomes follows inclusive tournament dates; acceptance alone never lights',()=>{const c=context();for(const circuit of ['fitp','itf','tennis-europe']){const row={...t,circuit};assert.equal(c.playerTournamentInProgress(row,[],'2026-12-07'),true);assert.equal(c.playerTournamentInProgress(row,[],'2026-12-13'),true);assert.equal(c.playerTournamentInProgress(row,[],'2026-12-14'),false);assert.equal(c.playerTournamentInProgress(row,[],'2026-12-06'),false);assert.equal(c.playerTournamentInProgress({...row,drawConfirmed:false,acceptanceCode:'MD'},[],'2026-12-08'),false);}assert.equal(c.playerTournamentInProgress({...t,circuit:'fitp',drawConfirmed:false,entryStatus:'entry_confirmed_by_cached_official_puc_detail'},[],'2026-12-08'),true);});
test('Monday singles loss goes off, subsequently verified doubles relights, doubles loss switches off again',()=>{const c=context(),single=m(),double=m({event:'GD14 Main Draw',matchType:'doubles',date:'2026-12-10',status:'scheduled',outcomeConfirmed:false,won:undefined});assert.equal(c.playerTournamentInProgress(t,[single],'2026-12-07'),false);assert.equal(c.playerTournamentInProgress(t,[single,double],'2026-12-10'),true);assert.equal(c.playerTournamentInProgress(t,[single,double],'2026-12-07'),true);assert.equal(c.playerTournamentInProgress(t,[single,{...double,status:'completed',outcomeConfirmed:true,won:false}],'2026-12-10'),false);});
test('unverified disciplines do not block elimination; uncertain outcomes, groups, future results and unknown dates cannot certify it',()=>{const c=context();assert.equal(c.playerTournamentInProgress({...t,draws:['Singles','Doubles']},[m()],'2026-12-08'),false);for(const patch of [{outcomeConfirmed:false},{won:undefined},{date:''},{date:'2026-12-10'},{round:'Group A'},{round:''},{status:'scheduled'}])assert.equal(c.playerTournamentInProgress(t,[m(patch)],'2026-12-08'),true);assert.equal(c.playerTournamentInProgress(t,[m({won:true,round:'Final'})],'2026-12-08'),false);assert.equal(c.playerTournamentInProgress(t,[m({won:true,round:'Final',event:'GS14 Qualifying'})],'2026-12-08'),true);assert.equal(c.playerTournamentInProgress(t,[m({event:'GS14 Qualifying'})],'2026-12-08'),false);});
test('identity/circuit isolation, cancelled entries and independent tournaments',()=>{const c=context();assert.equal(c.playerTournamentInProgress(t,[m({playerId:'someone'})],'2026-12-08'),true);assert.equal(c.playerTournamentInProgress(t,[m({circuit:'itf'})],'2026-12-08'),true);assert.equal(c.playerTournamentInProgress({...t,cancelled:true},[],'2026-12-08'),false);c.state.data={tournaments:[t,{...t,competitionId:'other'}],matches:[m()]};assert.equal(c.activeTournamentPlayers('2026-12-08').has('p1'),true);c.state.data.tournaments=[t];assert.equal(c.activeTournamentPlayers('2026-12-08').has('p1'),false);});
test('weekly participant filtering uses exact same activity rule without mutating history; future events stay off',()=>{const c=context(),p2={...t,playerId:'p2',playerName:'Secondo'},p1={...t,playerName:'Primo'},group={...t,people:[p1,p2],players:['Primo','Secondo'],playerIds:['p1','p2']};c.state.data.matches=[m()];const x=c.weeklyActiveTournament(group,'2026-12-08');assert.deepEqual(Array.from(x.playerIds),['p2']);assert.equal(group.people.length,2);c.state.data.matches.push(m({playerId:'p2'}));assert.equal(c.weeklyActiveTournament(group,'2026-12-08'),null);assert.equal(c.weeklyActiveTournament(group,'2026-12-06'),null);c.state.data.matches.push(m({event:'GD14',date:'2026-12-10',status:'scheduled',outcomeConfirmed:false}));assert.deepEqual(Array.from(c.weeklyActiveTournament(group,'2026-12-10').playerIds),['p1']);});
test('real player-list renderer lights only active players and keeps both profile links',()=>{const c=context(),nodes=new Map();c.state.data={players:[{id:'p1',name:'Anna'},{id:'p2',name:'Berta'}],tournaments:[t,{...t,playerId:'p2'}],matches:[m()]};Object.assign(c,{$:id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id)},active:()=>true,readablePerson:v=>v,esc:v=>String(v||''),displayPlayerClub:()=>'',playerHasFitpMembership:()=>false,foreignPlayerCountryLabel:()=>'',initials:()=> 'AA',playerRemovalMode:false,document:{querySelectorAll:()=>[]}});const a=source.indexOf('function renderPlayers()'),b=source.indexOf('\nfunction ',a+10);vm.runInContext(source.slice(a,b),c);c.renderPlayers();const html=nodes.get('playersList').innerHTML;assert.match(html,/data-profile="p1"><div class="avatar">/);assert.match(html,/data-profile="p2"><div class="avatar avatarCompeting"/);});
test('mixed doubles remains independent and same-day main-draw loss supersedes qualifying win',()=>{const c=context();assert.equal(c.playerTournamentInProgress(t,[m({event:'GD14'}),m({event:'XD14',status:'scheduled',outcomeConfirmed:false})],'2026-12-08'),true);assert.equal(c.playerTournamentInProgress(t,[m({event:'GS14 Qualifying',round:'Final',won:true}),m()],'2026-12-08'),false);});
test('participant-specific doubles draw confirmation keeps avatar on before the first doubles match exists',()=>{const c=context();assert.equal(c.playerTournamentInProgress({...t,event:'GD14 Main Draw'},[m()],'2026-12-08'),true);assert.equal(c.playerTournamentInProgress({...t,event:'GS14 Main Draw'},[m()],'2026-12-08'),false);});

test('yellow activity styling belongs only to home player tiles and has no halo',()=>{
 const css=readFileSync(new URL('../../v3.css',import.meta.url),'utf8');
 assert.match(css,/#playersList \.avatar\.avatarCompeting\{box-shadow:none!important;background:#ffe98a!important/);
 assert.ok(source.includes('<div class="avatar big">${initials(p.name)}</div>'));
 assert.doesNotMatch(source,/avatar big\$\{activeTournamentPlayers/);
});

test('all personal FITP registrations use the same activity and weekly rule regardless of player or group',()=>{
 const c=context();
 for(const playerId of ['arbitrary-added-player','main-player','other-player']){
  const row={...t,playerId,circuit:'fitp',drawConfirmed:false,entryStatus:'iscritto',status:'detected'};
  assert.equal(c.playerTournamentInProgress(row,[],'2026-12-08'),true);
  assert.equal(c.playerTournamentInProgress({...row,entryStatus:' ISCRITTO '},[],'2026-12-08'),true);
  assert.equal(c.playerTournamentInProgress(row,[],'2026-12-06'),false);
  assert.equal(c.playerTournamentInProgress(row,[],'2026-12-14'),false);
  assert.equal(c.playerTournamentInProgress({...row,status:'withdrawn'},[],'2026-12-08'),false);
  assert.equal(c.playerTournamentInProgress({...row,cancelled:true},[],'2026-12-08'),false);
  const loss=m({playerId,circuit:'fitp'});
  assert.equal(c.playerTournamentInProgress(row,[loss],'2026-12-08'),false);
  assert.equal(c.playerTournamentInProgress(row,[{...loss,outcomeConfirmed:false}],'2026-12-08'),true);
  const doubles=m({playerId,circuit:'fitp',event:'Doubles',matchType:'doubles',date:'2026-12-10',status:'scheduled',outcomeConfirmed:false});
  assert.equal(c.playerTournamentInProgress(row,[loss,doubles],'2026-12-08'),true);
  c.state.data.matches=[];
  assert.deepEqual(Array.from(c.weeklyActiveTournament({people:[row]},'2026-12-08').playerIds),[playerId]);
  c.state.data.matches=[loss];assert.equal(c.weeklyActiveTournament({people:[row]},'2026-12-08'),null);
 }
 assert.equal(c.playerTournamentInProgress({...t,drawConfirmed:false,entryStatus:'iscritto',circuit:'tennis-europe'},[],'2026-12-08'),false);
 assert.equal(c.playerTournamentInProgress({...t,drawConfirmed:false,entryStatus:'iscritto',circuit:'itf'},[],'2026-12-08'),false);
});

test('ITF and Europe acquired admitted entries light without results; alternate, withdrawn, future and unknown acceptance do not',()=>{
 const c=context();for(const circuit of ['itf','tennis-europe']){
  for(const entryStatus of ['iscritto','confirmed_on_acceptance_list','confirmed_on_official_acceptance_list']){
   for(const acceptanceCode of ['MD','Q','WC','LL']){
    const row={...t,circuit,drawConfirmed:false,entryStatus,acceptanceCode};
    assert.equal(c.playerTournamentInProgress(row,[],'2026-12-08'),true);
    assert.equal(c.playerTournamentInProgress(row,[],'2026-12-06'),false);
    assert.equal(c.playerTournamentInProgress(row,[],'2026-12-14'),false);
    const loss=m({circuit});assert.equal(c.playerTournamentInProgress(row,[loss],'2026-12-08'),false);
    assert.equal(c.playerTournamentInProgress(row,[{...loss,outcomeConfirmed:false}],'2026-12-08'),true);
    assert.equal(c.playerTournamentInProgress(row,[loss,m({circuit,event:'GD14',date:'2026-12-10',status:'scheduled',outcomeConfirmed:false})],'2026-12-08'),true);
    c.state.data.matches=[];assert.equal(c.weeklyActiveTournament({people:[row]},'2026-12-08').people.length,1);
    c.state.data.matches=[loss];assert.equal(c.weeklyActiveTournament({people:[row]},'2026-12-08'),null);
   }
   for(const acceptanceCode of ['A','W',''])assert.equal(c.playerTournamentInProgress({...t,circuit,drawConfirmed:false,entryStatus,acceptanceCode},[],'2026-12-08'),false);
  }
 }
});

test('two-week participation lasts to the actual end across all circuits, with verified elimination prevailing',()=>{
 const c=context();for(const circuit of ['fitp','itf','tennis-europe']){
  const row={...t,circuit,startDate:'2026-12-07',endDate:'2026-12-20'};
  for(const day of ['2026-12-07','2026-12-13','2026-12-14','2026-12-20']){
   c.state.data.matches=[];assert.equal(c.weeklyActiveTournament({people:[row]},day).people.length,1);
  }
  assert.equal(c.weeklyActiveTournament({people:[row]},'2026-12-21'),null);
  c.state.data.matches=[m({circuit,date:'2026-12-14'})];assert.equal(c.weeklyActiveTournament({people:[row]},'2026-12-14'),null);
  c.state.data.matches.push(m({circuit,event:'GD14',date:'2026-12-17',status:'scheduled',outcomeConfirmed:false}));assert.equal(c.weeklyActiveTournament({people:[row]},'2026-12-15').people.length,1);
 }
});
