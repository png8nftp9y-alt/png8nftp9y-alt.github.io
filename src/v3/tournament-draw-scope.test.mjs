import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const js=fs.readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
const id='5C795C29-2EB4-40E7-B1EB-F49A08231149',t={circuit:'tennis-europe',competitionId:id,catalogueOnly:true};
const esc=v=>String(v).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
function context(){
 const slot={dataset:{internationalDrawLinks:'tennis-europe|'+id},outerHTML:'',textContent:'',append(){}};
 const ctx={URL,URLSearchParams,Map,Set,Date,AbortSignal,Response,PRIVATE_API:'/app/api',privateApiOptions:x=>x,esc,circuit:t=>t.circuit,readableText:v=>String(v||''),state:{data:{players:[],tournaments:[],matches:[]},selected:new Set()},document:{querySelectorAll:()=>[slot],createElement:()=>({})},navigator:{userAgent:'Macintosh'}};
 vm.createContext(ctx);
 vm.runInContext(js.slice(js.indexOf('const active = (t) =>'),js.indexOf('const overlap =')),ctx);
 vm.runInContext(js.slice(js.indexOf('function agendaGenderClass('),js.indexOf('function agendaRoundCode(')),ctx);
 vm.runInContext(js.slice(js.indexOf('function tournamentOfficialUrl('),js.indexOf('function tournamentAcceptanceUrl(')),ctx);
 vm.runInContext(js.split('// FITP_INLINE_DRAW_LINKS_START')[1].split('// FITP_INLINE_DRAW_LINKS_END')[0],ctx);
 return {ctx,slot};
}
function seed(ctx,draws){ctx.rows=draws;vm.runInContext(`internationalDrawCatalogueCache.set('tennis-europe|${id}',{draws:rows,complete:true,savedAt:Date.now()})`,ctx);}
const draws=[{event:'BS14',drawId:'1',drawUrl:`https://te.tournamentsoftware.com/tournament/${id}/draw/1`},{event:'GD14',drawId:'2',drawUrl:`https://te.tournamentsoftware.com/tournament/${id}/draw/2`}];
test('catalog-only tournament shows every available draw; adding an observed participant switches the same cached tournament to observed draws',()=>{
 const {ctx}=context();seed(ctx,draws);
 let html=ctx.tournamentDrawLinks(t,[]);assert.match(html,/>SM14</);assert.match(html,/>DF14</);
 ctx.state.data.players=[{id:'x'}];ctx.state.data.tournaments=[{...t,playerId:'x',draws:['BS14']}];
 html=ctx.tournamentDrawLinks(t,[]);assert.match(html,/>SM14</);assert.doesNotMatch(html,/>DF14</);
 assert.equal(ctx.state.data.tournaments.length,1);assert.equal(ctx.state.data.matches.length,0);
});
test('calendar selection cannot broaden the draw catalog, and matches alone prove observed participation',()=>{
 const {ctx}=context();seed(ctx,draws);ctx.state.data.players=[{id:'x'}];ctx.state.data.matches=[{...t,playerId:'x',event:'GD14',drawUrl:draws[1].drawUrl}];ctx.state.selected=new Set();
 const html=ctx.tournamentDrawLinks(t,[]);assert.match(html,/>DF14</);assert.doesNotMatch(html,/>SM14</);
});
test('nonparticipating observed players and same-name tournaments in another circuit do not restrict this tournament',()=>{
 const {ctx}=context();seed(ctx,draws);ctx.state.data.players=[{id:'x'}];ctx.state.data.tournaments=[{...t,playerId:'x',circuit:'fitp',draws:['BS14']}];
 assert.match(ctx.tournamentDrawLinks(t,[]),/>DF14</);
});
test('late all-draw response cannot restore hidden categories after player addition',async()=>{
 const {ctx,slot}=context();let finish;ctx.fetch=async()=>new Promise(resolve=>finish=()=>resolve(Response.json({circuit:t.circuit,competitionId:id,complete:true,draws})));
 const pending=ctx.loadInternationalTournamentDrawLinks(t);
 ctx.state.data.players=[{id:'x'}];ctx.state.data.tournaments=[{...t,playerId:'x',draws:['BS14']}];finish();await pending;
 assert.match(slot.outerHTML,/>SM14</);assert.doesNotMatch(slot.outerHTML,/>DF14</);
});
test('removing the last observed participant restores the full public list with no stale personal filter',()=>{
 const {ctx}=context();seed(ctx,draws);ctx.state.data.players=[{id:'x'}];ctx.state.data.tournaments=[{...t,playerId:'x',draws:['BS14']}];assert.doesNotMatch(ctx.tournamentDrawLinks(t,[]),/>DF14</);
 ctx.state.data.players=[];assert.match(ctx.tournamentDrawLinks(t,[]),/>DF14</);
});
test('FITP uses the same live scope and keeps its public catalogue independent of participants',()=>{
 const {ctx}=context();const fitp={...t,circuit:'fitp'},base='https://www.fitp.it/Tornei/Areas/Federtennis/Scripts/Puc/Tabellone_v3?tournamentId=222&phaseId=CFE780A3-8CF2-4684-A51D-B1B3B0EECA0C';
 const rows=[{categoryCode:'SM14',label:'SM14',url:base},{categoryCode:'DF14',label:'DF14',url:base.replace('222','223')}];
 assert.match(ctx.fitpObservedDrawHtml(fitp,rows),/>DF14/);
 ctx.state.data.players=[{id:'x'}];ctx.state.data.tournaments=[{...fitp,playerId:'x',subscriptionRegistrations:[{category:'SM14'}]}];
 const html=ctx.fitpObservedDrawHtml(fitp,rows);assert.match(html,/>SM14/);assert.doesNotMatch(html,/>DF14/);
});
test('catalog route always resolves an existing observed group before cached metadata',async()=>{
 const {ctx}=context();let calls=0,current=[],rendered=[];const node={classList:{add(){}},innerHTML:'',hidden:false};
 ctx.$=()=>node;ctx.location={hash:'#catalog-tournament/tennis-europe/'+id};ctx.groups=selected=>{assert.equal(selected,false);return current;};ctx.tournamentKey=row=>row.circuit+'|'+row.competitionId;ctx.tournamentSearchRequest=async()=>{calls++;return {tournament:t}};ctx.renderTournament=key=>rendered.push({key,observed:current.length});
 vm.runInContext('const catalogueTournamentPages=new Map();const catalogueTournamentRequests=new Map();const catalogueTournamentSummaries=new Map();'+js.slice(js.indexOf('async function renderCatalogueTournament('),js.indexOf('async function renderTournamentSearchPage(')),ctx);
 await ctx.renderCatalogueTournament(t.circuit,id);assert.equal(calls,1);
 current=[{...t,people:[{playerId:'x'}],catalogueOnly:false}];await ctx.renderCatalogueTournament(t.circuit,id);assert.equal(calls,1);assert.equal(rendered[1].observed,1);assert.equal(rendered[0].key,rendered[1].key);
});

test('public catalogue draw fields cannot leak into observed-only scope while participation metadata is incomplete',()=>{
 const {ctx}=context();seed(ctx,draws);ctx.state.data.players=[{id:'x'}];ctx.state.data.tournaments=[{...t,playerId:'x'}];ctx.state.data.matches=[{...t,playerId:'x',event:'BS14'}];
 const html=ctx.tournamentDrawLinks({...t,draws:['BS14','GD14']},[]);assert.match(html,/>SM14</);assert.doesNotMatch(html,/>DF14</);
});

test('no draw status or retry message is rendered while empty, unavailable or loading',async()=>{
 const {ctx,slot}=context();assert.doesNotMatch(ctx.tournamentDrawLinks(t,[]),/Caricamento|Nessun|inventario|aggiornamento|disponibili|Riprova/);
 seed(ctx,[]);assert.doesNotMatch(ctx.tournamentDrawLinks(t,[]),/Caricamento|Nessun|inventario|aggiornamento|disponibili|Riprova/);
 vm.runInContext('internationalDrawCatalogueCache.clear()',ctx);ctx.fetch=async()=>new Response('',{status:503});await ctx.loadInternationalTournamentDrawLinks(t);assert.equal(slot.textContent,'');
 assert.match(fs.readFileSync(new URL('../../v3.css',import.meta.url),'utf8'),/\.tournamentHero \.tournamentDraws\[hidden\]\{display:none!important\}/);
 assert.match(js,/<div class="tournamentDraws"\$\{\/<a\\s/);
});

test('Szentes ITF is identical before and after a late catalogue response',async()=>{
 const {ctx}=context(),sz={circuit:'itf',competitionId:'J-J30-HUN-2026-002',sourceUrl:'https://www.itftennis.com/en/tournament/j30-szentes/hun/2026/j-j30-hun-2026-002/'};
 ctx.state.data.players=[{id:'martina-danesi',name:'Martina Danesi'}];ctx.state.data.tournaments=[{...sz,playerId:'martina-danesi',draws:['Girls Singles Qualifying']}];
 const first=ctx.tournamentDrawLinks(sz,[]);assert.match(first,/>Tabelloni<\/a>/);let calls=0;ctx.fetch=async()=>{calls++;throw Error('must not acquire ITF inventory');};await ctx.loadInternationalTournamentDrawLinks(sz);assert.equal(calls,0);
 vm.runInContext(`internationalDrawCatalogueCache.set('itf|${sz.competitionId}',{draws:[{event:'G-S-M-RR',group:'A'}],complete:true,savedAt:Date.now()})`,ctx);
 assert.equal(ctx.tournamentDrawLinks(sz,[{event:'G-S-M-RR',group:'A'}]),first);
});
test('Europe RR: two observed players in different groups create two precise links, unobserved groups stay hidden',()=>{
 const {ctx}=context();ctx.state.data.players=[{id:'a',name:'First Player'},{id:'b',name:'Second Player'}];ctx.state.data.tournaments=[{...t,playerId:'a',draws:['BS12']},{...t,playerId:'b',draws:['BS12']}];
 const rows=['A','B','C'].map((group,i)=>({event:'BS12 - Group '+group,group,drawId:String(i+1),drawUrl:`https://te.tournamentsoftware.com/tournament/${id}/draw/${i+1}`,participants:[{id:'',name:['First Player','Second Player','Third Player'][i]}]}));seed(ctx,rows);
 const html=ctx.tournamentDrawLinks(t,[]);assert.match(html,/RR Group A/);assert.match(html,/RR Group B/);assert.doesNotMatch(html,/Group C/);assert.equal((html.match(/>SM12 RR Group /g)||[]).length,2);assert.match(html,/draw\/1/);assert.match(html,/draw\/2/);
 // The generic entry must not add an invented main draw alongside acquired groups.
 assert.doesNotMatch(html,/Tabellone principale/);
});
test('full-text Europe category names consolidate RR in unobserved catalogues',()=>{
 const {ctx}=context();seed(ctx,[{event:'Boys Singles 12 - Group A',drawId:'1',drawUrl:`https://te.tournamentsoftware.com/tournament/${id}/draw/1`},{event:'Boys Singles 12 - Group B',drawId:'2',drawUrl:`https://te.tournamentsoftware.com/tournament/${id}/draw/2`}]);
 const html=ctx.tournamentDrawLinks(t,[]);assert.equal((html.match(/<a /g)||[]).length,1);assert.match(html,/>SM12 RR</);assert.doesNotMatch(html,/Group A|Group B|Tabellone principale/);
});
test('observed tournament still loads publication metadata and requests participants',async()=>{
 const {ctx,slot}=context();ctx.state.data.players=[{id:'a',name:'First Player'}];ctx.state.data.tournaments=[{...t,playerId:'a',draws:['BS12']}];let request='';
 ctx.fetch=async url=>{request=url;return Response.json({circuit:t.circuit,competitionId:id,complete:true,draws:[{event:'BS12 - Group A',group:'A',drawId:'1',drawUrl:`https://te.tournamentsoftware.com/tournament/${id}/draw/1`,participants:[{name:'First Player'}]}]});};
 await ctx.loadInternationalTournamentDrawLinks(t);assert.match(request,/withParticipants=1/);assert.match(slot.outerHTML,/RR Group A/);
});
test('native ID mismatch never associates a namesake draw',()=>{
 const {ctx}=context();ctx.state.data.players=[{id:'a',name:'Same Name',profileSync:{tennisEurope:{profileId:'11111111-1111-1111-1111-111111111111'}}}];ctx.state.data.tournaments=[{...t,playerId:'a',draws:[]}];seed(ctx,[{event:'BS12 - Group C',group:'C',drawId:'3',drawUrl:`https://te.tournamentsoftware.com/tournament/${id}/draw/3`,participants:[{id:'22222222-2222-2222-2222-222222222222',name:'Same Name'}]}]);assert.doesNotMatch(ctx.tournamentDrawLinks(t,[]),/<a /);
});
test('every ITF catalogue page has one direct non-print external link without observed players',()=>{
 const {ctx}=context();ctx.state.data.players=[];
 for(const [id,slug] of [['J-J30-HUN-2026-002','j30-szentes/hun'],['J-J30-SUI-2026-006','j30-agno/sui']]){
  const t={circuit:'itf',competitionId:id,catalogueOnly:true,sourceUrl:`https://www.itftennis.com/en/tournament/${slug}/2026/${id.toLowerCase()}/acceptance-list/`};
  const html=ctx.tournamentDrawLinks(t,[]);assert.equal((html.match(/<a /g)||[]).length,1);assert.match(html,/>Tabelloni<\/a>/);assert.doesNotMatch(html,/print|app\/api|acceptance-list/);
 }
});
test('unobserved Rotterdam preserves the 28-draw inventory and renders 14 links with one RR link per category',async()=>{
 const {europeCatalogueDraws}=await import('../../cloudflare/app-api/lib/tournament-draw-catalogue.mjs');const competitionId='E6C27FE1-A487-440E-9C38-AE8717B4FDE5',body=fs.readFileSync(new URL('./fixtures/rotterdam-2026-draw-list.html',import.meta.url),'utf8'),{ctx}=context();
 ctx.rows=europeCatalogueDraws(body,competitionId);vm.runInContext(`internationalDrawCatalogueCache.set('tennis-europe|${competitionId}',{draws:rows,complete:true,savedAt:Date.now()})`,ctx);
 const html=ctx.tournamentDrawLinks({circuit:'tennis-europe',competitionId,catalogueOnly:true,tournamentCategory:'U12 / U14'},[]);const urls=[...html.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(m=>m[1]);assert.equal(ctx.rows.length,28);assert.equal(urls.length,14);assert.equal(new Set(urls).size,13);assert.equal((html.match(/>SQ(?:12|14)<\/a>/g)||[]).length,4);assert.equal((html.match(/>S[MF]12 RR<\/a>/g)||[]).length,2);assert.doesNotMatch(html,/RR Group /);assert.match(html,/>Under 12</);assert.match(html,/>Under 14</);
});
test('Forli: a boys group A cannot expose girls, different-age or doubles group A',()=>{
 const {ctx}=context(),forli={circuit:'tennis-europe',competitionId:'00523E1D-06C9-430A-B8B9-851B401381E3'};
 ctx.state.data.players=[{id:'boy',name:'Observed Boy'}];ctx.state.data.tournaments=[{...forli,playerId:'boy'}];ctx.state.data.matches=[{...forli,playerId:'boy',event:'BS12 - Group A',drawUrl:`https://te.tournamentsoftware.com/tournament/${forli.competitionId}/draw/1`}];
 ctx.rows=['BS12 - Group A','GS12 - Group A','BS14 - Group A','BD12 - Group A'].map((event,i)=>({event,group:'A',drawId:String(i+1),drawUrl:`https://te.tournamentsoftware.com/tournament/${forli.competitionId}/draw/${i+1}`}));vm.runInContext(`internationalDrawCatalogueCache.set('tennis-europe|${forli.competitionId}',{draws:rows,complete:true,participantsLoaded:true,savedAt:Date.now()})`,ctx);
 const html=ctx.tournamentDrawLinks(forli,[]);assert.equal((html.match(/<a /g)||[]).length,1);assert.match(html,/>SM12 RR Group A/);assert.doesNotMatch(html,/>SF12|>SM14|>DM12|draw\/2|draw\/3|draw\/4/);
});
test('Rotterdam: withdrawn/excluded source rows cannot turn a catalogue-only tournament into a two-main-draw observed page',async()=>{
 const {europeCatalogueDraws}=await import('../../cloudflare/app-api/lib/tournament-draw-catalogue.mjs');const competitionId='E6C27FE1-A487-440E-9C38-AE8717B4FDE5',body=fs.readFileSync(new URL('./fixtures/rotterdam-2026-draw-list.html',import.meta.url),'utf8'),{ctx}=context(),rotterdam={circuit:'tennis-europe',competitionId,catalogueOnly:true};
 ctx.state.data.players=[{id:'boy'},{id:'girl'}];ctx.state.data.tournaments=[{...rotterdam,playerId:'boy',status:'withdrawn',draws:['Boys Singles 14 Main Draw']},{...rotterdam,playerId:'girl',status:'excluded',draws:['Girls Singles 14 Main Draw']}];
 ctx.rows=europeCatalogueDraws(body,competitionId);vm.runInContext(`internationalDrawCatalogueCache.set('tennis-europe|${competitionId}',{draws:rows,complete:true,savedAt:Date.now()})`,ctx);
 assert.equal(ctx.tournamentObservedDrawScope(rotterdam).hasObserved,false);const html=ctx.tournamentDrawLinks(rotterdam,[]);assert.equal((html.match(/<a /g)||[]).length,14);assert.equal((html.match(/>SQ(?:12|14)<\/a>/g)||[]).length,4);assert.equal((html.match(/>S[MF]12 RR<\/a>/g)||[]).length,2);assert.doesNotMatch(html,/RR Group /);
});
test('inactive players do not restrict public draws, while a real observed match remains authoritative',()=>{
 const {ctx}=context();seed(ctx,draws);ctx.state.data.players=[{id:'x',active:false}];ctx.state.data.tournaments=[{...t,playerId:'x',draws:['BS14']}];assert.equal(ctx.tournamentObservedDrawScope(t).hasObserved,false);assert.match(ctx.tournamentDrawLinks(t,[]),/>DF14</);
 ctx.state.data.players[0].active=true;ctx.state.data.tournaments[0].status='withdrawn';ctx.state.data.matches=[{...t,playerId:'x',event:'BS14'}];assert.equal(ctx.tournamentObservedDrawScope(t).hasObserved,true);assert.doesNotMatch(ctx.tournamentDrawLinks(t,[]),/>DF14</);
});

test('catalogue RR consolidation reverses immediately when an observed player joins a group',()=>{
 const {ctx}=context();const rows=['A','B'].map((group,i)=>({event:'BS14 - Group '+group,group,drawId:String(i+1),drawUrl:`https://te.tournamentsoftware.com/tournament/${id}/draw/${i+1}`}));seed(ctx,rows);
 let html=ctx.tournamentDrawLinks(t,[]);assert.equal((html.match(/<a /g)||[]).length,1);assert.match(html,/>SM14 RR</);assert.match(html,/sport\/draws\.aspx\?id=/);
 ctx.state.data.players=[{id:'p'}];ctx.state.data.tournaments=[{...t,playerId:'p'}];ctx.state.data.matches=[{...t,playerId:'p',event:'BS14 - Group B',drawUrl:rows[1].drawUrl}];
 html=ctx.tournamentDrawLinks(t,[]);assert.equal((html.match(/<a /g)||[]).length,1);assert.match(html,/>SM14 RR Group B</);assert.doesNotMatch(html,/sport\/draws\.aspx/);
});

test('unobserved Europe exposes the official draw index synchronously while inventory is pending and after failure',async()=>{
 const {ctx,slot}=context();let reject;
 const first=ctx.tournamentDrawLinks(t,[]);assert.match(first,/>Tabelloni<\/a>/);assert.match(first,new RegExp('sport/draws\\.aspx\\?id='+id));assert.match(first,/target="_blank"/);
 ctx.fetch=()=>new Promise((_,r)=>reject=r);const pending=ctx.loadInternationalTournamentDrawLinks(t);
 assert.equal(ctx.tournamentDrawLinks(t,[]),first);reject(Error('offline'));await pending;
 assert.match(slot.outerHTML,/>Tabelloni<\/a>/);assert.equal(ctx.tournamentDrawLinks(t,[]),first);
 seed(ctx,[]);assert.match(ctx.tournamentDrawLinks(t,[]),/>Tabelloni<\/a>/);
 ctx.state.data.players=[{id:'p'}];ctx.state.data.tournaments=[{...t,playerId:'p'}];
 assert.doesNotMatch(ctx.tournamentDrawLinks(t,[]),/europeAllDrawsLink/);
});
test('the immediate public draw link rejects invalid native IDs',()=>{
 const {ctx}=context();assert.doesNotMatch(ctx.tournamentDrawLinks({...t,competitionId:'not-a-native-id'},[]),/<a /);
});

test('Sesti/Girona acceptance category cannot generate SM14 or match a published unrelated main draw',async()=>{
 const {personalLiveEntry}=await import('../../cloudflare/app-api/lib/personal-live-entry.mjs'),{ctx}=context();
 const girona={circuit:'tennis-europe',competitionId:'E3F72CE2-CE23-47DC-B38F-93BAC21782D3',name:"TENNIS EUROPE PLATJA D'ARO 365"};
 const entry=personalLiveEntry({...girona,playerId:'sesti',playerName:'Sesti',event:'BS14',draws:['Boys Singles 14 Main Draw'],acceptanceCode:'MD',entryStatus:'active',sourceUrl:'https://te.tournamentsoftware.com/sport/acceptancelist.aspx?id='+girona.competitionId});
 assert.equal(entry.calendarState,'pre_tournament_acceptance');ctx.state.data.players=[{id:'sesti',name:'Sesti'}];ctx.state.data.tournaments=[entry];
 assert.doesNotMatch(ctx.tournamentDrawLinks(girona,[]),/<a /);
 ctx.gironaRows=[{event:'BS14',drawUrl:`https://te.tournamentsoftware.com/tournament/${girona.competitionId}/draw/1`,participants:[{name:'Other Player'}]}];
 vm.runInContext(`internationalDrawCatalogueCache.set('tennis-europe|${girona.competitionId}',{draws:gironaRows,complete:true,savedAt:Date.now()})`,ctx);
 assert.doesNotMatch(ctx.tournamentDrawLinks(girona,[]),/<a /);
 ctx.gironaRows.push({event:'BS14 - Boys Singles 14 Qualifying',drawUrl:`https://te.tournamentsoftware.com/tournament/${girona.competitionId}/draw/2`,participants:[{name:'Sesti'}]});
 const qualified=ctx.tournamentDrawLinks(girona,[]);assert.match(qualified,/>SQ14</);assert.doesNotMatch(qualified,/>SM14</);
 ctx.state.data.matches=[{...girona,playerId:'sesti',event:'BS14',drawUrl:ctx.gironaRows[0].drawUrl}];assert.match(ctx.tournamentDrawLinks(girona,[]),/>SM14</);
});
test('existing confirmed draw labels win over stale acceptance markers, including before matches arrive',()=>{
 const {ctx}=context();ctx.state.data.players=[{id:'p',name:'Confirmed Player'}];
 for(const proof of [{drawConfirmed:true},{calendarState:'draw_confirmed'},{entryStatus:'official_draw'}]){
  ctx.state.data.tournaments=[{...t,playerId:'p',draws:['BS14'],acceptanceCode:'MD',calendarState:'pre_tournament_acceptance',...proof}];assert.match(ctx.tournamentDrawLinks(t,[]),/>SM14</);
 }
});
test('acceptance-only filter preserves legacy draw evidence and does not change the public catalogue link',()=>{
 const {ctx}=context();ctx.state.data.players=[{id:'p'}];ctx.state.data.tournaments=[{...t,playerId:'p',draws:['BS14']}];assert.match(ctx.tournamentDrawLinks(t,[]),/>SM14</);
 ctx.state.data.tournaments=[];ctx.state.data.players=[];assert.match(ctx.tournamentDrawLinks(t,[]),/>Tabelloni<\/a>/);
});
