import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {parseDesignationLink,parseDrawDesignations,acquireTournamentDesignations,tournamentQueue,VERSION} from './tennis-europe-designation-archive.mjs';
const id='23AE0F0E-0063-44C6-BB79-0A2DAB4197C3';
const link=(pid,name)=>`<a data-player-id="${pid}" href="/sport/player.aspx?id=${id}&amp;player=${pid}"><span class="nav-link__value">${name}</span></a>`;
const board=(name)=>`<div class="js-bracket"><div class="match__row">${link('7',name)}</div></div>`;
const tournament={competitionId:id,tournamentName:'Test',startDate:'2026-01-01',endDate:'2026-01-08'};
const url=n=>`https://te.tournamentsoftware.com/tournament/${id}/draw/${n}`;
function network(overrides={}){
 const pages={
  [`https://te.tournamentsoftware.com/tournament/${id}/draws`]:`<a href="${url(1)}">BS14 - Main Draw</a><a href="${url(2)}">BS14 - Qualifying</a><a href="${url(3)}">BD14 - Main Draw</a>`,
  [url(1)]:board('Mario Rossi [Q]'), [url(2)]:board('Mario Rossi [3]'), [url(3)]:board('Mario Rossi [2]'),
  [`https://te.tournamentsoftware.com/sport/seeds.aspx?id=${id}`]:'<table><tr><th>BS14 - Main Draw</th></tr><tr><td>4</td><td>'+link('7','Mario Rossi')+'</td></tr></table>',
  [`https://te.tournamentsoftware.com/sport/acceptancelist.aspx?id=${id}`]:'<p>Acceptance</p>', ...overrides
 };
 return async u=>{if(!(u in pages))throw Error('unexpected '+u);if(pages[u] instanceof Error)throw pages[u];return pages[u];};
}
test('seed and entry type coexist, regardless of marker order',()=>{
 for(const name of ['Mario Rossi [Q] [3]','Mario Rossi [3] (Q)']){const p=parseDesignationLink(link('7',name));assert.equal(p.name,'Mario Rossi');assert.equal(p.seed,3);assert.equal(p.entryType,'Q');}
 const p=parseDesignationLink('<a data-player-id="7" data-seed="3" data-entry-type="LL">Mario Rossi</a>');assert.equal(p.seed,3);assert.equal(p.entryType,'LL');
});
test('qualifying seed, main Q plus seed, and doubles seed remain in separate draw IDs',async()=>{
 const result=await acquireTournamentDesignations(tournament,network(),'2026-12-06');assert.equal(result.status,'captured');
 assert.deepEqual(result.draws.map(d=>[d.drawId,d.participants[0].seed,d.participants[0].entryType]),[['1',4,'Q'],['2',3,''],['3',2,'']]);
 assert(result.documents.every(d=>/^[a-f0-9]{64}$/.test(d.sha256)));
});
test('unscoped seeds remain unresolved instead of crossing draws',async()=>{
 const result=await acquireTournamentDesignations(tournament,network({[`https://te.tournamentsoftware.com/sport/seeds.aspx?id=${id}`]:'<table><tr><th>BS14</th></tr><tr><td>1</td><td>'+link('7','Mario Rossi')+'</td></tr></table>'}),'2026-12-06');
 assert.equal(result.status,'incomplete');assert.equal(result.draws[0].participants[0].seed,null);assert(result.issues.some(i=>i.reason==='seed_list_draw_scope_unresolved'));
});
test('an unrecognized seeds document cannot silently certify zero seeds',async()=>{
 const result=await acquireTournamentDesignations(tournament,network({[`https://te.tournamentsoftware.com/sport/seeds.aspx?id=${id}`]:'<html>Seeds loading...</html>'}),'2026-12-06');assert.equal(result.status,'incomplete');assert(result.issues.some(i=>i.reason==='seed_list_layout_or_empty_state_unverified'));
});

test('failed draw and failed supplementary sources are never certified complete',async()=>{
 for(const key of [url(1),`https://te.tournamentsoftware.com/sport/seeds.aspx?id=${id}`]){const result=await acquireTournamentDesignations(tournament,network({[key]:Error('503')}),'2026-12-06');assert.equal(result.status,'incomplete');assert(result.issues.length);}
});
test('modern inventory failure falls back to verified legacy inventory',async()=>{
 const result=await acquireTournamentDesignations(tournament,network({[`https://te.tournamentsoftware.com/tournament/${id}/draws`]:Error('503'),[`https://te.tournamentsoftware.com/sport/draws.aspx?id=${id}`]:`<a href="${url(1)}">BS14 - Main Draw</a>`}),'2026-12-06');assert.equal(result.status,'captured');
});
test('only explicit future absence is awaiting publication; blank and past absence stay unresolved',async()=>{
 const get=async()=>'<p>No draws available</p>';
 assert.equal((await acquireTournamentDesignations({...tournament,startDate:'2027-01-01',endDate:'2027-01-08'},get,'2026-12-06')).status,'awaiting_publication');
 assert.equal((await acquireTournamentDesignations(tournament,get,'2026-12-06')).status,'incomplete');
 assert.equal((await acquireTournamentDesignations(tournament,async()=>'<html></html>','2026-12-06')).status,'incomplete');
});
test('markers outside links and conflicting repeated participants are reported',()=>{
 const result=parseDrawDesignations({html:board('Mario Rossi [Q]')+'[3]'+board('Mario Rossi [LL]'),competitionId:id,drawId:1,event:'BS14',sourceUrl:url(1)});
 assert.equal(result.status,'incomplete');assert(result.issues.some(i=>i.reason==='designation_markers_outside_player_links'));assert(result.issues.some(i=>i.reason==='conflicting_draw_participant'));
});
test('real Soul Cup player-link layout preserves qualifier evidence',async()=>{
 const html=await fs.readFile(new URL('./fixtures/te-soul-cup-20261123-not-scheduled.html',import.meta.url),'utf8');
 const result=parseDrawDesignations({html,competitionId:id,drawId:1,event:'BS14',sourceUrl:url(1)});
 assert(result.participants.some(p=>p.name==='Dmitrii FAZYLOV'&&p.entryType==='Q'));
});
test('cutoff includes overlapping tournaments; successful history skips, failures retry, all current/future revisit',()=>{
 const catalog=Object.fromEntries(['old','edge','past','current','future'].map((key,i)=>[key,{competitionId:key,startDate:'2025-12-15',endDate:['2025-12-17','2025-12-18','2026-02-01','2026-12-06','2028-01-01'][i]}]));
 const previous=Object.fromEntries(Object.keys(catalog).map(k=>[k,{version:VERSION,status:k==='edge'?'incomplete':'captured',reconciliation:{status:'verified'}}]));
 const q=tournamentQueue(catalog,'2026-12-06',previous,{total:1});assert.deepEqual(q.map(t=>t.competitionId).sort(),['current','edge','future']);
 const all=tournamentQueue(catalog,'2026-12-06',previous,{total:1,mode:'backfill'});assert.equal(all.length,4);
 const partitions=Array.from({length:16},(_,shard)=>tournamentQueue(catalog,'2026-12-06',{}, {shard})).flat();assert.equal(new Set(partitions.map(t=>t.competitionId)).size,4);assert.equal(partitions.length,4);
});
test('asynchronous content stays on official tournament and draw; shell alone is not certified',async()=>{
 const endpoint=`https://te.tournamentsoftware.com/tournament/${id}/draw/1/GetDrawContent`;
 const result=await acquireTournamentDesignations(tournament,network({[url(1)]:`<form action="${endpoint}"></form>`,[endpoint]:board('Mario Rossi [Q]')}),'2026-12-06');assert.equal(result.status,'captured');
 const bad=await acquireTournamentDesignations(tournament,network({[url(1)]:'<form action="https://evil.example/GetDrawContent"></form>'}),'2026-12-06');assert.equal(bad.status,'incomplete');
});
