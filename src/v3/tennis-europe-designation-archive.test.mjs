import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {parseDesignationLink,parseOopDesignations,acquireTournamentDesignations,tournamentQueue,VERSION,SOURCE_POLICY} from './tennis-europe-designation-archive.mjs';
import {id,base,tournament,card,network,listing} from './tennis-europe-designation-fixture.mjs';
test('OOP preserves seed and entry type together',()=>{
 for(const markers of ['[Q] [3]','[3] (LL)']){const p=parseDesignationLink(`<a data-player-id="7"><span class="nav-link__value">Mario Rossi ${markers}</span></a>`);assert.equal(p.name,'Mario Rossi');assert.equal(p.seed,3);assert.equal(p.entryType,markers.includes('LL')?'LL':'Q');}
});
test('only OOP requested: qualifying seed, main Q and doubles seed remain separately scoped',async()=>{
 const n=network(),s=await acquireTournamentDesignations(tournament,n.get,'2026-12-06');assert.equal(s.status,'captured');assert.equal(s.sourcePolicy,'oop_only');
 assert.deepEqual(s.pages.map(p=>[p.cards[0].drawId,p.cards[0].players[0].seed,p.cards[0].players[0].entryType]),[['2',3,''],['1',null,'Q'],['3',2,'']]);assert.equal(s.pages[2].cards[0].players[1].seed,2);assert(n.calls.every(u=>u===base||/^\d{8}$/.test(u.slice(base.length+1))));assert.equal(n.calls.length,4);
});
test('team seed outside player links is captured from the OOP row',()=>{
 const html=card(3,'BD14 - Boys Doubles 14 Main Draw','Mario Rossi','Luigi Bianchi',true).replace('Andrea Verdi</span></a>','Andrea Verdi</span></a> [4]');
 const r=parseOopDesignations(html,id,'20260103',base+'/20260103');assert.deepEqual(r.cards[0].players.slice(0,2).map(p=>p.seed),[4,4]);assert.deepEqual(r.issues,[]);
});
test('possible singles opponents retain their own seeds instead of becoming a doubles team',()=>{
 const html=card(1,'BS14 - Boys Singles 14 Main Draw','Mario Rossi','Luigi Bianchi [1]').replace('Luigi Bianchi [1]</span></a>','Luigi Bianchi [1]</span></a><a data-player-id="10"><span class="nav-link__value">Marco Neri [2]</span></a>');
 const r=parseOopDesignations(html,id,'20260103',base+'/20260103');assert.deepEqual(r.cards[0].players.map(p=>p.seed),[null,1,2]);assert.deepEqual(r.issues,[]);
});
test('tabs/select inventory and cutoff exclude only earlier OOP days',async()=>{
 const n=network({[base]:listing(['20251217'])+'<select id="Date"><option value="20260102">Day</option></select>'}),s=await acquireTournamentDesignations(tournament,n.get,'2026-12-06');assert.deepEqual(s.expectedDates,['20260102']);assert(!n.calls.some(u=>u.endsWith('20251217')));
});
test('unknown emptiness, failed OOP day and unsupported pagination never certify completion',async()=>{
 for(const override of [{[base]:'<html>Loading</html>'},{[base+'/20260102']:Error('503')},{[base+'/20260101']:card(1,'BS14')+'Load more'}]){const n=network(override),s=await acquireTournamentDesignations(tournament,n.get,'2026-12-06');assert.equal(s.status,'incomplete');assert(s.issues.length);}
});
test('explicit future empty OOP waits; past empty OOP stays unresolved',async()=>{
 const n=network({[base]:'<p>No matches found</p>'});assert.equal((await acquireTournamentDesignations({...tournament,startDate:'2027-01-01',endDate:'2027-01-08'},n.get,'2026-12-06')).status,'awaiting_publication');assert.equal((await acquireTournamentDesignations(tournament,n.get,'2026-12-06')).status,'incomplete');
});
test('future event with published OOP is acquired immediately',async()=>{const s=await acquireTournamentDesignations({...tournament,startDate:'2027-01-01',endDate:'2027-01-08'},network().get,'2026-12-06');assert.equal(s.status,'captured');assert.equal(s.pages.length,3);});
test('Soul Cup real OOP preserves all 35 cards and qualifiers without supplementary sources',async()=>{
 const html=await fs.readFile(new URL('./fixtures/te-soul-cup-20261123-not-scheduled.html',import.meta.url),'utf8'),p=parseOopDesignations(html,'2BF870B2-F147-411A-9BF7-C68DD148696C','20261123','https://te.tournamentsoftware.com/tournament/2BF870B2-F147-411A-9BF7-C68DD148696C/matches/20261123');assert(p.cards.some(c=>c.players.some(x=>x.name==='Dmitrii FAZYLOV'&&x.entryType==='Q')));assert.equal(p.cards.length,35);assert.deepEqual(p.issues,[]);
});
test('cutoff, stable shards, retries and migration reject data enriched outside OOP',()=>{
 const catalog=Object.fromEntries(['old','edge','past','current','future'].map((key,i)=>[key,{competitionId:key,startDate:'2025-12-15',endDate:['2025-12-17','2025-12-18','2026-02-01','2026-12-06','2028-01-01'][i]}])),previous=Object.fromEntries(Object.keys(catalog).map(k=>[k,{version:VERSION,sourcePolicy:SOURCE_POLICY,throughDate:'2026-12-06',status:k==='edge'?'incomplete':'captured',reconciliation:{status:'verified'}}]));
 assert.deepEqual(tournamentQueue(catalog,'2026-12-06',previous,{total:1}).map(t=>t.competitionId).sort(),['current','edge','future']);previous.past.sourcePolicy='draw_enriched';assert(tournamentQueue(catalog,'2026-12-06',previous,{total:1}).some(t=>t.competitionId==='past'));const parts=Array.from({length:16},(_,shard)=>tournamentQueue(catalog,'2026-12-06',{}, {shard})).flat();assert.equal(parts.length,4);assert.equal(new Set(parts.map(t=>t.competitionId)).size,4);
});

test('HTTP layer refuses direct non-OOP sources and redirects before following them',async()=>{
 const {get}=await import('./tennis-europe-designation-http.mjs'),original=globalThis.fetch,calls=[];
 globalThis.fetch=async url=>{calls.push(String(url));return {status:302,headers:new Headers({location:'/sport/draw.aspx?id='+id+'&draw=1'}),text:async()=>''};};
 try{await assert.rejects(get('https://te.tournamentsoftware.com/sport/seeds.aspx?id='+id),/non_oop_source_forbidden/);assert.equal(calls.length,0);await assert.rejects(get(base),/non_oop_redirect_forbidden/);assert.deepEqual(calls,[base]);}
 finally{globalThis.fetch=original;}
});

test('compound OOP blocks keep the seed and separate entry type without mapping QA to Q',()=>{
 for(const [suffix,seed,entryType] of [['[4, QA]',4,''],['[3, DA]',3,''],['[2, Q]',2,'Q'],['[5, LL]',5,'LL'],['[WC, 8]',8,'WC']]){
  const p=parseDesignationLink(`<a data-player-id="7"><span class="nav-link__value">Mario Rossi ${suffix}</span></a>`);assert.equal(p.name,'Mario Rossi');assert.equal(p.seed,seed);assert.equal(p.entryType,entryType);
 }
});
test('real Montenegro OOP compound annotation [4, QA] is a qualifying seed, not a main-draw Q',async()=>{
 const x=JSON.parse(await fs.readFile(new URL('./fixtures/oop-real-cards/montenegro-0.json',import.meta.url),'utf8'));
 const p=parseOopDesignations(x.evidenceHtml,x.competitionId,x.date,x.sourceUrl).cards.flatMap(c=>c.players).find(p=>p.name==='Dimitrije SEKULIC');assert(p);assert.equal(p.seed,4);assert.equal(p.entryType,'');
});
test('team competitions are excluded while an individual Winter Cup remains eligible',async()=>{
 const {isExcludedTeam}=await import('./tennis-europe-designation-archive.mjs');
 assert(isExcludedTeam({tournamentName:'Zone B B12 2026 Tennis Europe Winter Cups by Dunlop'}));assert(isExcludedTeam({tournamentName:'Lampo Trophy'}));assert(!isExcludedTeam({tournamentName:'Tsaghkadzor Winter Cup'}));
 const items={a:{competitionId:'a',tournamentName:'Zone A B14 Tennis Europe Summer Cups',endDate:'2026-07-01'},b:{competitionId:'b',tournamentName:'Tsaghkadzor Winter Cup',endDate:'2026-02-01'}};
 assert.deepEqual(tournamentQueue(items,'2026-12-06',{}, {total:1}).map(t=>t.competitionId),['b']);
});
test('old captured original OOP can be reparsed without network and corrupted cache is rejected',async()=>{
 const {cachedOopDocuments,canReparseArchivedOop}=await import('./tennis-europe-designation-cache.mjs'),{gzipSync}=await import('node:zlib'),{createHash}=await import('node:crypto');
 const raw=await acquireTournamentDesignations(tournament,network({[base+'/20260101']:card(2,'BS14 - Boys Singles 14 Qualifying','Mario Rossi [4, QA]')}).get,'2026-12-06');raw.version=2;
 const body=gzipSync(JSON.stringify(raw)),old={version:2,status:'captured',sourcePolicy:'oop_only',sha256:createHash('sha256').update(body).digest('hex')};
 assert(canReparseArchivedOop(old,tournament,'2026-12-06'));assert(!canReparseArchivedOop(old,{...tournament,endDate:'2026-12-08'},'2026-12-06'));
 const source=cachedOopDocuments(old,body,id),reparsed=await acquireTournamentDesignations(tournament,source,'2026-12-06');assert.equal(reparsed.pages[0].cards[0].players[0].seed,4);assert.equal(reparsed.pages[0].cards[0].players[0].entryType,'');
 assert.throws(()=>cachedOopDocuments(old,Buffer.from('bad'),id),/checksum/);assert.throws(()=>cachedOopDocuments(old,body,'wrong-id'),/scope/);
});

test('bounded recovery reads every OOP through target but never requests a later day',async()=>{
 const n=network({[base]:listing(['20261206','20261207','20261208']),[base+'/20261206']:card(1,'BS14 - Main Draw'),[base+'/20261207']:card(1,'BS14 - Main Draw')});
 const s=await acquireTournamentDesignations({...tournament,startDate:'2026-12-06',endDate:'2026-12-10'},n.get,'2026-12-07',{throughDate:'2026-12-07'});
 assert.equal(s.status,'captured');assert.deepEqual(s.expectedDates,['20261206','20261207']);assert.equal(s.throughDate,'2026-12-07');assert(!n.calls.some(url=>url.endsWith('20261208')));
});
test('OOP published only after target does not block earlier coverage, even if tournament metadata starts today',async()=>{
 const n=network({[base]:listing(['20261208'])});
 const s=await acquireTournamentDesignations({...tournament,startDate:'2026-12-07',endDate:'2026-12-10'},n.get,'2026-12-07',{throughDate:'2026-12-07'});
 assert.equal(s.status,'not_published_through_target');assert.equal(n.calls.length,1);assert.deepEqual(s.pages,[]);
});
