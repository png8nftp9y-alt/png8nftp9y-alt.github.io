import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reconcileDesignations,summarizeDesignations} from './tennis-europe-designation-reconciliation.mjs';
import {VERSION} from './tennis-europe-designation-archive.mjs';
const id='23AE0F0E-0063-44C6-BB79-0A2DAB4197C3',base='https://te.tournamentsoftware.com',url=base+'/tournament/'+id+'/draw/1';
const hash=s=>createHash('sha256').update(s).digest('hex');
function snapshot(){
 const listing=`<a href="${url}">BS14 - Main Draw</a>`,html='<div class="js-bracket"><a data-player-id="7"><span class="nav-link__value">Mario Rossi [Q] [3]</span></a></div>';
 return {version:VERSION,competitionId:id,status:'captured',issues:[],documents:[{url:base+'/tournament/'+id+'/draws',html:listing,sha256:hash(listing)},{url,html,sha256:hash(html)}],draws:[{drawId:'1',event:'BS14 - Main Draw',participants:[{id:'7',name:'Mario Rossi',seed:3,entryType:'Q'}],pages:[{sourceUrl:url,sourceHtml:html,sourceHash:hash(html)}]}]};
}
test('raw Q and seed reconcile independently and both counts match',()=>{
 const report=reconcileDesignations(snapshot());assert.equal(report.status,'verified');assert.deepEqual(report.counts.source,{Q:1,LL:0,WC:0,seed:1});assert.deepEqual(report.counts.source,report.counts.stored);
});
test('loss of Q, wrong seed and removal of participant are detected against raw source',()=>{
 for(const mutate of [s=>s.draws[0].participants[0].entryType='',s=>s.draws[0].participants[0].seed=8,s=>s.draws[0].participants=[]]){const s=snapshot();mutate(s);assert.equal(reconcileDesignations(s).status,'incomplete');}
});
test('an entire official draw never acquired is counted as missing',()=>{
 const s=snapshot();const d=s.documents[0];d.html+=`<a href="${base}/tournament/${id}/draw/2">BS14 - Qualifying</a>`;d.sha256=hash(d.html);
 const audit=reconcileDesignations(s);assert.equal(audit.counts.drawsExpected,2);assert.equal(audit.counts.drawsStored,1);assert(audit.issues.some(i=>i.reason==='draw_missing'&&i.drawId==='2'));
});
test('data with a fabricated annotation or without original documents cannot pass',()=>{
 const s=snapshot();s.draws[0].participants.push({id:'8',name:'Ghost',seed:1,entryType:'LL'});assert.equal(reconcileDesignations(s).status,'incomplete');
 const t=snapshot();t.documents=[];assert.equal(reconcileDesignations(t).status,'incomplete');
});
const now='2026-12-06T16:00:00Z',today='2026-12-06';
function full(){
 const item={competitionId:id,startDate:'2026-01-01',endDate:'2026-01-08'};
 const map={designationInventory:true,status:'tennis_europe_sharded_tournament_map_complete',coverageFrom:'2025-11-18',coverageUntil:'2099-12-31',generatedAt:now,tournaments:[item],errors:[]};
 const reports=Array.from({length:16},(_,shard)=>({version:VERSION,shard,tournaments:shard?{}:{[id]:{version:VERSION,status:'captured',checkedAt:now,reconciliation:reconcileDesignations(snapshot())}}}));
 return {catalog:{[id]:item},map,reports,now,today};
}
test('global completion requires every shard and a fresh independent official inventory',()=>{
 assert.equal(summarizeDesignations(full()).status,'verified_published_sources');
 for(const mutate of [x=>x.reports.pop(),x=>x.map.designationInventory=false,x=>x.map.coverageFrom='2026-02-01',x=>x.map.generatedAt='2026-12-01T00:00:00Z']){const x=full();mutate(x);assert.equal(summarizeDesignations(x).status,'incomplete');}
});
test('tournament never present in our catalogue still enters denominator from official discovery',()=>{
 const x=full();x.map.tournaments.push({competitionId:'NEW-OFFICIAL-EVENT',startDate:'2026-02-01',endDate:'2026-02-08'});
 const report=summarizeDesignations(x);assert.equal(report.counts.tournamentsExpected,2);assert.equal(report.counts.notYetRead,1);assert.deepEqual(report.missing,['NEW-OFFICIAL-EVENT']);assert.equal(report.status,'incomplete');
});
test('future unpublished event stays pending, current unpublished event cannot certify completion',()=>{
 const x=full(),future={competitionId:'FUTURE',startDate:'2027-01-01',endDate:'2027-01-08'};x.map.tournaments.push(future);x.reports[1].tournaments.FUTURE={status:'awaiting_publication',checkedAt:now,reconciliation:{version:VERSION,status:'awaiting_publication',issues:[]}};
 assert.equal(summarizeDesignations(x).status,'verified_published_sources');assert.equal(summarizeDesignations(x).counts.awaitingPublication,1);
 future.startDate=today;assert.equal(summarizeDesignations(x).status,'incomplete');
});
test('current/future event with an old read is explicitly stale',()=>{
 const x=full();x.map.tournaments[0].endDate='2026-12-09';x.reports[0].tournaments[id].checkedAt='2026-12-01T00:00:00Z';assert.equal(summarizeDesignations(x).counts.stale,1);assert.equal(summarizeDesignations(x).status,'incomplete');
});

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
