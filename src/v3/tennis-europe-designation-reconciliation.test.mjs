import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reconcileDesignations,summarizeDesignations} from './tennis-europe-designation-reconciliation.mjs';
import {acquireTournamentDesignations,VERSION,SOURCE_POLICY} from './tennis-europe-designation-archive.mjs';
import {id,base,tournament,network,listing} from './tennis-europe-designation-fixture.mjs';
const snapshot=async()=>acquireTournamentDesignations(tournament,network().get,'2026-12-06',{throughDate:'2026-12-06'});
const now='2026-12-06T16:00:00Z',today='2026-12-06',hash=s=>createHash('sha256').update(s).digest('hex');
test('source and stored OOP counts reconcile including shared doubles seed',async()=>{const a=reconcileDesignations(await snapshot());assert.equal(a.status,'verified');assert.deepEqual(a.counts.source,{Q:1,LL:0,WC:0,seed:3});assert.deepEqual(a.counts.source,a.counts.stored);assert.equal(a.counts.oopDaysExpected,3);assert.equal(a.counts.oopCardsExpected,3);});
test('removed Q, wrong seed, participant/card/day deletion and wrong draw all fail',async()=>{
 for(const mutate of [s=>s.pages[1].cards[0].players[0].entryType='',s=>s.pages[0].cards[0].players[0].seed=8,s=>s.pages[0].cards[0].players=[],s=>s.pages[0].cards=[],s=>s.pages.pop(),s=>s.pages[0].cards[0].drawId='999']){const s=await snapshot();mutate(s);assert.equal(reconcileDesignations(s).status,'incomplete');}
});
test('source counts include annotations even on a card that is missing from stored data',async()=>{const s=await snapshot();s.pages[1].cards=[];const a=reconcileDesignations(s);assert.equal(a.counts.source.Q,1);assert.equal(a.counts.stored.Q,0);assert.equal(a.status,'incomplete');});
test('new OOP date missing from archive enters denominator',async()=>{const s=await snapshot(),doc=s.documents[0];doc.html=listing(['20260101','20260102','20260103','20260104']);doc.sha256=hash(doc.html);const a=reconcileDesignations(s);assert.equal(a.counts.oopDaysExpected,4);assert(a.issues.some(i=>i.reason==='oop_day_source_missing'&&i.date==='20260104'));});
test('non-OOP source rejected even when all labels match',async()=>{const s=await snapshot();s.documents.push({url:base.replace('/matches','')+'/draw/1',html:'ignored',sha256:hash('ignored')});assert.equal(reconcileDesignations(s).status,'incomplete');});
async function full(){const item={...tournament},s=await snapshot();return {catalog:{[id]:item},map:{designationInventory:true,status:'tennis_europe_sharded_tournament_map_complete',coverageFrom:'2025-11-18',coverageUntil:'2099-12-31',generatedAt:now,tournaments:[item],errors:[]},reports:Array.from({length:16},(_,shard)=>({version:VERSION,sourcePolicy:SOURCE_POLICY,shard,tournaments:shard?{}:{[id]:{version:VERSION,sourcePolicy:SOURCE_POLICY,status:'captured',throughDate:today,checkedAt:now,reconciliation:reconcileDesignations(s)}}})),now,today};}
test('completion requires all shards and fresh independent official inventory',async()=>{assert.equal(summarizeDesignations(await full()).status,'verified_published_sources');for(const mutate of [x=>x.reports.pop(),x=>x.map.designationInventory=false,x=>x.map.coverageFrom='2026-02-01',x=>x.map.generatedAt='2026-12-01T00:00:00Z']){const x=await full();mutate(x);assert.equal(summarizeDesignations(x).status,'incomplete');}});
test('never acquired official tournament enters denominator',async()=>{const x=await full();x.map.tournaments.push({competitionId:'NEW-OFFICIAL-EVENT',startDate:'2026-02-01',endDate:'2026-02-08'});const a=summarizeDesignations(x);assert.equal(a.counts.tournamentsExpected,2);assert.deepEqual(a.missing,['NEW-OFFICIAL-EVENT']);assert.equal(a.status,'incomplete');});
test('future unpublished OOP pending; current missing OOP and stale reads fail',async()=>{const x=await full(),future={competitionId:'FUTURE',startDate:'2027-01-01',endDate:'2027-01-08'};x.map.tournaments.push(future);x.reports[1].tournaments.FUTURE={sourcePolicy:SOURCE_POLICY,status:'awaiting_publication',throughDate:today,checkedAt:now,reconciliation:{version:VERSION,sourcePolicy:SOURCE_POLICY,status:'awaiting_publication',issues:[]}};assert.equal(summarizeDesignations(x).status,'verified_published_sources');assert.equal(summarizeDesignations(x).counts.awaitingPublication,1);future.startDate=today;assert.equal(summarizeDesignations(x).status,'incomplete');const y=await full();y.map.tournaments[0].endDate='2026-12-09';y.reports[0].tournaments[id].checkedAt='2026-12-01T00:00:00Z';assert.equal(summarizeDesignations(y).counts.stale,1);});
test('official search cannot silently discard tournament links or loop on the same full page',async()=>{
 const fs=await import('node:fs/promises');
 const source=await fs.readFile(new URL('./discover-tennis-europe-tournaments-shard.mjs',import.meta.url),'utf8');
 const body=source.slice(source.indexOf('async function searchWindow('),source.indexOf('\nconst cookie=await acceptedCookie'));
 const make=(request,parse)=>new Function('req','parseSearch','sleep','BASE','MAX_PAGES','INVENTORY_ONLY',body+';return searchWindow;')(request,parse,async()=>{},'https://te.tournamentsoftware.com',60,true);
 const ids=Array.from({length:20},(_,i)=>'00000000-0000-0000-0000-'+String(i).padStart(12,'0'));
 const html=ids.map(id=>`<a href="/sport/tournament.aspx?id=${id}">Event</a>`).join('');
 await assert.rejects(make(async()=>({status:200,text:html}),()=>[])('',{start:today,end:today}),/unparsed_tournaments/);
 await assert.rejects(make(async()=>({status:200,text:html}),()=>ids.map(competitionId=>({competitionId})))('',{start:today,end:today}),/repeated_full_page/);
});
test('independent inventory includes an explicit search beyond the ordinary two-year horizon',async()=>{
 const fs=await import('node:fs/promises'),source=await fs.readFile(new URL('./discover-tennis-europe-tournaments-shard.mjs',import.meta.url),'utf8');
 const body=source.slice(source.indexOf('function allWindows()'),source.indexOf('\nfunction searchVenue'));
 const windows=new Function('FROM','UNTIL','WINDOW_STEP_DAYS','WINDOW_DAYS','INVENTORY_ONLY','addDays','iso',body+';return allWindows();')('2025-11-18','2028-12-05',72,93,true,(d,n)=>new Date(d.getTime()+n*86400000),d=>d.toISOString().slice(0,10));
 assert.equal(windows[0].start,'2025-11-18');assert.deepEqual(windows.at(-1),{index:windows.length-1,start:'2028-12-06',end:'2099-12-31'});
});

test('raw compound annotations are independently reconciled and removal of seed 4 is detected',async()=>{
 const {card}=await import('./tennis-europe-designation-fixture.mjs');
 const s=await acquireTournamentDesignations(tournament,network({[base+'/20260101']:card(2,'BS14 - Boys Singles 14 Qualifying','Mario Rossi [4, QA]')}).get,today);
 assert.equal(reconcileDesignations(s).status,'verified');s.pages[0].cards[0].players[0].seed=null;const audit=reconcileDesignations(s);assert.equal(audit.status,'incomplete');assert(audit.issues.some(i=>i.reason==='oop_designation_mismatch'&&i.expected.seed===4));
});
test('excluded team tournaments do not enter the expected total or block completion',async()=>{
 const x=await full();x.map.tournaments.push({competitionId:'TEAM',tournamentName:'Zone B G14 Tennis Europe Winter Cups',startDate:'2026-02-01',endDate:'2026-02-08'});
 const a=summarizeDesignations(x);assert.equal(a.status,'verified_published_sources');assert.equal(a.counts.tournamentsExpected,1);assert.equal(a.counts.excludedTeamTournaments,1);assert.equal(a.excludedTeams[0].competitionId,'TEAM');
});

test('independent audit bounds source dates and rejects an invented future day',async()=>{
 const {card}=await import('./tennis-europe-designation-fixture.mjs');
 const n=network({[base]:listing(['20261206','20261207','20261208']),[base+'/20261206']:card(1,'BS14 - Main Draw'),[base+'/20261207']:card(1,'BS14 - Main Draw')});
 const s=await acquireTournamentDesignations({...tournament,startDate:'2026-12-06',endDate:'2026-12-10'},n.get,'2026-12-07',{throughDate:'2026-12-07'});const a=reconcileDesignations(s);assert.equal(a.status,'verified');assert.equal(a.counts.oopDaysExpected,2);
 s.pages.push({...s.pages[0],date:'20261208'});assert.equal(reconcileDesignations(s).status,'incomplete');
});
test('explicit OOP dates beyond target are pending rather than an incomplete present-day tournament',async()=>{
 const x=await full(),t={competitionId:id,startDate:'2026-12-06',endDate:'2026-12-08'},n=network({[base]:listing(['20261207'])});
 const s=await acquireTournamentDesignations(t,n.get,today,{throughDate:today});const a=reconcileDesignations(s);assert.equal(a.status,'not_published_through_target');
 x.catalog[id]=t;x.map.tournaments=[t];x.reports[0].tournaments[id]={version:VERSION,sourcePolicy:SOURCE_POLICY,status:s.status,throughDate:today,checkedAt:now,reconciliation:a};assert.equal(summarizeDesignations(x).status,'verified_published_sources');assert.equal(summarizeDesignations(x).counts.awaitingPublication,1);
});
