import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
import {fitpDrawArchiveKey,readFitpDrawArchive,validateFitpDrawArchive,mergeFitpDrawArchive} from '../lib/fitp-draw-archive.mjs';
import {planFitpDrawArchive,publishFitpDrawArchive,runFitpDrawArchive,FITP_DRAW_ARCHIVE_INDEX} from '../lib/fitp-draw-archive-publish.mjs';
import {loadFitpDrawLinks} from '../lib/fitp-draw-links.mjs';
const id='6844878B-20BB-4033-8511-0C27C81BFBFE',phase='B1840F49-A849-4212-B7CF-E227DFE51C93';
const person={name:'RIZZI GIACOMO',membershipCard:'0679707086',membershipCardComparable:false,nameAmbiguous:false};
const row={tournamentId:'213466',phaseId:phase,category:'Singolare Maschile Under 14',categoryCode:'SM14',label:'SM14 INIZIALE',phase:'TABELLONE INIZIALE',url:'https://www.fitp.it/Tornei/Areas/Federtennis/Scripts/Puc/Tabellone_v3?tournamentId=213466&phaseId='+phase,participants:[person],participantsLoaded:true};
const doc=()=>({version:1,circuit:'fitp',competitionId:id,checkedAt:'2026-12-07T19:00:00Z',participantsComplete:true,draws:[structuredClone(row)]});
function memory(){const data=new Map(),puts=[];return{data,puts,async get(key){return data.has(key)?{json:async()=>structuredClone(data.get(key))}:null},async put(key,value){puts.push(key);data.set(key,typeof value==='string'?JSON.parse(value):structuredClone(value));}};}
test('app reads verified R2 evidence and no upstream dependency remains in route',async()=>{
 const store=memory();store.data.set(fitpDrawArchiveKey(id),doc());
 const result=await readFitpDrawArchive(store,id.toLowerCase(),{withParticipants:true});
 assert.equal(result.draws[0].phaseId,phase);assert.equal(result.draws[0].participants[0].name,'RIZZI GIACOMO');assert.equal(result.participantsComplete,true);
 assert.equal((await readFitpDrawArchive(store,id)).draws[0].participants,undefined);assert.equal(store.puts.length,0);
 const source=await fs.readFile(new URL('../src/index.js',import.meta.url),'utf8'),route=source.split('\n').find(l=>l.includes("apiPath==='/fitp-draw-links'"));
 assert.match(route,/readFitpDrawArchive\(env.ARCHIVE/);assert.doesNotMatch(route,/loadFitpDrawLinks|,fetch,/);
});
test('missing, corrupt, foreign and unsafe snapshots are unavailable, never certified empty',async()=>{
 await assert.rejects(readFitpDrawArchive(memory(),id),/missing/);await assert.rejects(readFitpDrawArchive(null,id),/unavailable/);assert.throws(()=>fitpDrawArchiveKey('../secret'),{status:400});
 for(const change of [d=>d.competitionId=phase,d=>d.draws[0].url='https://evil.example/',d=>d.draws[0].participants=null,d=>d.draws[0].participantsLoaded=false,d=>d.draws.push(d.draws[0]),d=>d.checkedAt='invalid']){const d=doc();change(d);assert.throws(()=>validateFitpDrawArchive(d,id));}
 const d=doc();d.draws=[];assert.equal(validateFitpDrawArchive(d,id).draws.length,0);
});
test('verified publication is read back, detail failure preserves old snapshot',async()=>{
 const store=memory();await publishFitpDrawArchive(id,store,{load:async()=>doc()});assert.equal(store.puts.length,1);
 const old=structuredClone(store.data.get(fitpDrawArchiveKey(id)));
 await assert.rejects(publishFitpDrawArchive(id,store,{load:async()=>{throw Error('http_403')}}),/403/);
 assert.deepEqual(store.data.get(fitpDrawArchiveKey(id)),old);assert.equal(store.puts.length,1);
 const broken={get:async()=>null,put:async()=>{}};await assert.rejects(publishFitpDrawArchive(id,broken,{load:async()=>doc()}),/readback/);
});
test('failed native phase keeps previous evidence; removed or different phase is never resurrected',()=>{
 const current={...doc(),participantsComplete:false,draws:[{...row,participants:undefined,participantsLoaded:undefined}]};
 const merged=mergeFitpDrawArchive(current,doc());assert.equal(merged.participantsComplete,false);assert.equal(merged.draws[0].participantsStale,true);assert.equal(merged.draws[0].participants[0].name,'RIZZI GIACOMO');
 assert.deepEqual(mergeFitpDrawArchive({...current,draws:[]},doc()).draws,[]);
 assert.equal(mergeFitpDrawArchive({...current,draws:[{...current.draws[0],phaseId:id}]},doc()).draws[0].participants,undefined);
});
test('incomplete event retries only missing phases after validating current native catalogue',async()=>{
 const store=memory(),previous=doc();previous.participantsComplete=false;store.data.set(fitpDrawArchiveKey(id),previous);
 let options;await publishFitpDrawArchive(id,store,{load:async(_,__,o)=>{options=o;return doc();}});assert.equal(options.reuseParticipants.length,1);
 let calls=0;
 const result=await loadFitpDrawLinks(id,async url=>{calls++;assert.match(url,/dettaglio$/);return Response.json({CompetitionUid:id,Tournaments:[{TournamentId:213466,TournamentDescription:row.category,Gender:'M',IsDoubleTournament:false,Sections:[{SectionCode:phase,CompetitionId:id,SectionDescription:'TABELLONE INIZIALE'}]}]});},{withParticipants:true,reuseParticipants:[row]});
 assert.equal(calls,1);assert.equal(result.participantsComplete,true);
});
test('planner prioritizes all groups through catalogue, rotates failures and skips completed history',()=>{
 const now=new Date('2026-12-07T19:00:00Z'),ongoing={circuit:'fitp',competitionId:id,startDate:'2026-12-07',endDate:'2026-12-08'},past={...ongoing,competitionId:phase,startDate:'2025-12-18',endDate:'2025-12-20'};
 const state={[phase]:{checkedAt:'2026-01-01',attemptedAt:'2026-01-01',complete:true}};
 assert.deepEqual(planFitpDrawArchive([ongoing,past],state,now).selected.map(t=>t.competitionId),[id]);
 assert.equal(planFitpDrawArchive([{...ongoing,circuit:'itf'}],{},now).selected.length,0);
 assert.equal(planFitpDrawArchive([ongoing],{[id]:{complete:true,checkedAt:now.toISOString()}},now).selected.length,0);
 assert.equal(planFitpDrawArchive([ongoing],{[id]:{complete:false,checkedAt:now.toISOString()}},now).selected.length,1);
});
test('failure does not stop other copies, checkpoint records missing work and next run heals',async()=>{
 const archive=memory(),tournaments=[id,phase].map(competitionId=>({competitionId,circuit:'fitp',startDate:'2026-12-07',endDate:'2026-12-08'}));
 let active=0,maximum=0;
 const first=await runFitpDrawArchive({archive,tournaments,publish:async key=>{active++;maximum=Math.max(maximum,active);await new Promise(r=>setImmediate(r));active--;if(key===id)throw Error('503');return{complete:true,checkedAt:new Date().toISOString()};}});
 assert.equal(first.failed,1);assert.equal(first.complete,1);assert.ok(maximum<=4);assert.equal(archive.data.get(FITP_DRAW_ARCHIVE_INDEX).tournaments[id].complete,false);
 const next=await runFitpDrawArchive({archive,tournaments,publish:async()=>({complete:true,checkedAt:new Date().toISOString()})});assert.equal(next.processed,1);assert.equal(next.complete,1);
});
test('workflow follows existing FITP entries, uses private credentials and never writes D1',async()=>{
 const workflow=await fs.readFile(new URL('../../../.github/workflows/courtwatch-fitp-draw-archive.yml',import.meta.url),'utf8');assert.match(workflow,/workflows: \[Court Watch v3 FITP player entries\]/);assert.match(workflow,/cancel-in-progress: false/);assert.match(workflow,/R2_ACCESS_KEY_ID/);assert.doesNotMatch(workflow,/d1 execute|wrangler deploy|contents: write/);
});

test('authenticated Worker route serves R2 without any D1 write',async()=>{
 const {default:worker}=await import('../src/index.js');const archive=memory();archive.data.set(fitpDrawArchiveKey(id),doc());
 const env={ARCHIVE:archive,DB:{prepare(){return{bind(){return this},async first(){return null}}}}};
 const request=new Request('https://courtwatch.example/app/api/fitp-draw-links?competitionId='+id+'&withParticipants=1',{headers:{'Cf-Access-Authenticated-User-Email':'federico181099@gmail.com'}});
 const response=await worker.fetch(request,env);assert.equal(response.status,200);assert.equal((await response.json()).draws[0].phaseId,phase);assert.equal(archive.puts.length,0);
});
test('reused phase evidence respects new homonym ambiguity in current FITP detail',async()=>{
 const result=await loadFitpDrawLinks(id,async()=>Response.json({CompetitionUid:id,Tournaments:[{TournamentId:213466,TournamentDescription:row.category,Gender:'M',IsDoubleTournament:false,Participants:[{Name:'Giacomo',Surname:'Rizzi'},{Name:'Giacomo',Surname:'Rizzi'}],Sections:[{SectionCode:phase,CompetitionId:id}]}]}),{withParticipants:true,reuseParticipants:[row]});
 assert.equal(result.draws[0].participants[0].nameAmbiguous,true);
});

test('explicit acquired replacement suppresses obsolete catalogue ID and publishes its history alias',async()=>{
 const old='90E94D6F-AB16-4845-BC02-4124DC4E15D4';
 const tournaments=[{circuit:'fitp',competitionId:old,sourceCompetitionId:id,startDate:'2026-12-01',endDate:'2026-12-08'},{circuit:'fitp',competitionId:id,startDate:'2026-12-01',endDate:'2026-12-08'},{circuit:'fitp',competitionId:old,startDate:'2026-12-01',endDate:'2026-12-12'}];
 const plan=planFitpDrawArchive(tournaments,{},new Date('2026-12-07T19:00:00Z'));assert.equal(plan.known,1);assert.deepEqual(plan.selected.map(t=>t.competitionId),[id]);assert.deepEqual(plan.selected[0].archiveAliases,[old]);
 assert.equal(planFitpDrawArchive(tournaments,{[id]:{complete:true,checkedAt:'2026-12-07T18:59:00Z'}},new Date('2026-12-07T19:00:00Z')).selected.length,1,'new history aliases must publish even when native snapshot is fresh');
 const store=memory();let loaded=[];
 await publishFitpDrawArchive(id,store,{load:async native=>{loaded.push(native);return doc()},aliases:[old]});
 assert.deepEqual(loaded,[id]);const result=await readFitpDrawArchive(store,old,{withParticipants:true});assert.equal(result.competitionId,old);assert.equal(result.draws[0].url,row.url);
 let options;await runFitpDrawArchive({archive:memory(),tournaments,publish:async(native,archive,opt)=>{assert.equal(native,id);options=opt;return{complete:true,checkedAt:new Date().toISOString()}}});assert.deepEqual(options.aliases,[old]);
});
