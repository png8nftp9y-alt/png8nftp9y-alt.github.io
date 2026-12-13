import test from 'node:test';import assert from 'node:assert/strict';
import {compactFitpLinks,validateFitpLinksLite,readFitpLinksLite,fitpLinksLiteKey,FITP_LINKS_LITE_STATE} from '../lib/fitp-draw-links-lite.mjs';
import {fitpLinksTargets,planFitpLinksLite,publishFitpLinksLite,runFitpLinksLite,selectedFitpLinksPlayers} from '../lib/fitp-draw-links-lite-producer.mjs';
const id='6844878B-20BB-4033-8511-0C27C81BFBFE',alias='D8AC8D21-3421-4734-B4B4-AD2BA381A773',phase='B1840F49-A849-4212-B7CF-E227DFE51C93';
const players=[{name:'Giacomo Rizzi',membershipCard:'9067755267'}],row={url:`https://www.fitp.it/Tornei/Areas/Federtennis/Scripts/Puc/Tabellone_v3?tournamentId=213466&phaseId=${phase}`,label:'SM14 INIZIALE',category:'Singolare Maschile Under 14',categoryCode:'SM14',phase:'TABELLONE INIZIALE',participantsLoaded:true,participants:[{name:'Rizzi Giacomo',membershipCard:'0679707086',membershipCardComparable:false}]};
const result=(draws=[row],complete=true)=>({competitionId:id,checkedAt:'2026-12-10T09:00:00Z',participantsComplete:complete,draws});
const target={competitionId:id,cards:['9067755267'],aliases:[],startDate:'2026-12-07',endDate:'2026-12-08'};
function archive(){const map=new Map();return{map,async get(k){const s=map.get(k);return s===undefined?null:{size:Buffer.byteLength(s),json:async()=>JSON.parse(s)}},async put(k,s){map.set(k,s)}}}
test('native bracket card namespace differs: unique name matches entry card, only compact fields persist',()=>{const doc=compactFitpLinks(result(),players);assert.deepEqual(doc.draws[0].playerCards,['9067755267']);const text=JSON.stringify(doc);assert.doesNotMatch(text,/Giacomo|Rizzi|0679707086|participants|matches/);console.log('Compact one-link document bytes:',Buffer.byteLength(text));});
test('comparable different card and ambiguous names never associate',()=>{for(const person of [{name:'Giacomo Rizzi',membershipCard:'1111111111'},{name:'Giacomo Rizzi',membershipCardComparable:false,nameAmbiguous:true}])assert.equal(compactFitpLinks(result([{...row,participants:[person]}]),players).draws.length,0);assert.equal(compactFitpLinks(result(),[...players,{name:'Giacomo Rizzi',membershipCard:'2222222222'}]).draws.length,0)});
test('partial phase preserves its previous association; confirmed absence or removed phase removes it',()=>{const old=compactFitpLinks(result(),players);assert.equal(compactFitpLinks(result([{...row,participantsLoaded:false}],false),players,old).draws.length,1);assert.equal(compactFitpLinks(result([{...row,participants:[]}]),players,old).draws.length,0);assert.equal(compactFitpLinks(result([]),players,old).draws.length,0)});
test('reject copied participant lists, external URLs and wrong competition',()=>{const d=compactFitpLinks(result(),players);assert.throws(()=>validateFitpLinksLite({...d,participants:[]},id));assert.throws(()=>validateFitpLinksLite(d,alias));assert.throws(()=>validateFitpLinksLite({...d,draws:[{...d.draws[0],url:'https://evil.test'}]},id))});
test('targets require known entry card and preserve only explicit native aliases',()=>{const targets=fitpLinksTargets({tournaments:{[alias]:{competitionId:alias,sourceCompetitionId:id,participants:[{membershipCard:'9067755267'}]}}},players);assert.equal(targets[0].competitionId,id);assert.deepEqual(targets[0].aliases,[alias]);assert.equal(fitpLinksTargets({tournaments:{[id]:{participants:[{name:'Giacomo Rizzi',membershipCard:'1111111111'}]}}},players).length,0)});
test('old complete history is reused, changed selection retried, recent data refreshed',()=>{const now=new Date('2026-12-10T10:00:00Z'),old={...target,endDate:'2026-10-01'},state={[id]:{complete:true,checkedAt:'2026-12-10T09:00:00Z',scope:JSON.stringify([target.cards,[]])}};assert.equal(planFitpLinksLite([old],state,now).selected.length,0);assert.equal(planFitpLinksLite([{...old,cards:['1111111111']}],state,now).selected.length,1);assert.equal(planFitpLinksLite([target],state,now).selected.length,1)});
test('native and explicit alias read back identically; app reader uses only archive',async()=>{const a=archive();await publishFitpLinksLite({...target,aliases:[alias]},players,a,{load:async()=>result()});const doc=await readFitpLinksLite(a,id,{withParticipants:true});assert.equal(doc.participantsComplete,true);assert.equal(doc.draws.length,1);assert.equal((await readFitpLinksLite(a,alias)).competitionId,alias)});
test('upstream failure preserves existing published object',async()=>{const a=archive();await publishFitpLinksLite(target,players,a,{load:async()=>result()});const before=a.map.get(fitpLinksLiteKey(id));await assert.rejects(publishFitpLinksLite(target,players,a,{load:async()=>{throw Error('fitp_unavailable_http_403')}}));assert.equal(a.map.get(fitpLinksLiteKey(id)),before)});
test('readback failure is reported rather than silently marked complete',async()=>{await assert.rejects(publishFitpLinksLite(target,players,{get:async()=>null,put:async()=>{}},{load:async()=>result()}),/readback/)});
test('failed event does not prevent other progress and remains eligible for retry',async()=>{const a=archive(),targets=[target,{...target,competitionId:alias}];const report=await runFitpLinksLite({targets,players,archive:a,publish:async t=>{if(t.competitionId===id)throw Error('fitp_unavailable_http_403');return{complete:true,checkedAt:'2026-12-10T09:00:00Z',links:1,associations:1,bytes:500}}});assert.equal(report.failed,1);assert.equal(report.complete,1);const next=await runFitpLinksLite({targets:[target],players,archive:a,publish:async()=>({complete:true,checkedAt:new Date().toISOString(),links:1,associations:1,bytes:500})});assert.equal(next.complete,1)});
test('both personal groups use read-only selection and existing identity profiles',async()=>{let sql;const db={prepare(){return{bind(){return this},all:async()=>({results:[]})}}};const p=await selectedFitpLinksPlayers({db,query:async s=>{sql=s;return[{courtwatch_id:'one',payload:JSON.stringify({id:'one',name:'Giacomo Rizzi',membershipCard:'9067755267'})}]}});assert.match(sql,/user_app_other_players/);assert.match(sql,/user_app_player_removals/);assert.doesNotMatch(sql,/INSERT|UPDATE|DELETE/);assert.equal(p[0].membershipCard,'9067755267')});


test('safe stage evidence distinguishes real failures without logging raw data',async()=>{
 const {fitpLinksFailureEvidence:evidence}=await import('../lib/fitp-draw-links-lite-producer.mjs');
 assert.deepEqual(evidence(Object.assign(Error('runtime_private_r2_failed:GET:http_403'),{fitpLinksStage:'previous_r2_read'})),{reason:'fitp_links_r2_http_403',stage:'previous_r2_read'});
 assert.equal(evidence(new SyntaxError('private body')).reason,'fitp_links_json_parse_failed');
 assert.equal(evidence(new TypeError('p.aliases is not iterable')).marker,'aliases_not_iterable');
 assert.equal(evidence(Object.assign(new TypeError('fetch failed'),{cause:{code:'ECONNRESET'}})).code,'ECONNRESET');
 assert.doesNotMatch(JSON.stringify(evidence(Object.assign(Error('token=secret participant private body'),{fitpLinksStage:'secret',cause:{code:'secret'}}))),/secret|participant|token|private/);
 for(const [stage,options,a] of [
  ['previous_r2_read',{}, {get:async()=>{throw Error('runtime_private_r2_failed:GET:http_403')}}],
  ['previous_validation',{}, {get:async()=>({json:async()=>{throw new SyntaxError('private')}})}],
  ['official_load',{load:async()=>{throw new TypeError('fetch failed')}},archive()],
  ['compact',{load:async()=>result(),},archive()],
  ['r2_write',{load:async()=>result()}, {...archive(),put:async()=>{throw Error('runtime_private_r2_failed:PUT:http_403')}}],
  ['r2_readback',{load:async()=>result()}, {...archive(),get:async()=>null,put:async()=>{}}],
 ]){
  const p=stage==='compact'?[{...players[0],aliases:{bad:true}}]:players;
  await assert.rejects(publishFitpLinksLite(target,p,a,options),error=>error.fitpLinksStage===stage);
 }
});

test('malformed official detail never overwrites previously published compact links',async()=>{
 const {loadFitpDrawLinks}=await import('../lib/fitp-draw-links.mjs');
 const a=archive();await publishFitpLinksLite(target,players,a,{load:async()=>result()});const before=[...a.map];let calls=0;
 await assert.rejects(publishFitpLinksLite(target,players,a,{load:competitionId=>loadFitpDrawLinks(competitionId,async()=>{calls++;return new Response('<html>unavailable</html>')},{wait:async()=>{}})}),error=>error.message==='fitp_detail_invalid_json'&&error.fitpLinksStage==='official_load');
 assert.equal(calls,3);assert.deepEqual([...a.map],before);
});

test('serial publisher reports each result and preserves failed work for retry',async()=>{
 const events=[],a=archive(),targets=[target,{...target,competitionId:alias}];
 const report=await runFitpLinksLite({targets,players,archive:a,concurrency:1,onProgress:row=>events.push(row),publish:async t=>{
  if(t.competitionId===id)throw Object.assign(Error('fitp_detail_empty_response'),{fitpLinksStage:'official_load'});
  return{complete:true,checkedAt:new Date().toISOString(),links:1,associations:1,bytes:500};
 }});
 assert.equal(report.failed,1);assert.equal(report.complete,1);
 assert.deepEqual(events.map(r=>r.event),['start','failed','start','complete']);
 assert.equal(events[1].reason,'fitp_detail_empty_response');
 const state=JSON.parse(a.map.get(FITP_LINKS_LITE_STATE));assert.equal(state.tournaments[id].complete,false);
 assert.equal(planFitpLinksLite([target],state.tournaments,new Date()).selected.length,1);
});
test('unchanged completed FITP history produces no checkpoint PUT; changed acquisition still persists',async()=>{
 const a=archive();let puts=0;const original=a.put;a.put=async(...args)=>{puts++;return original(...args)};
 const old={...target,endDate:'2026-10-01'},now=new Date('2026-12-13T00:00:00Z');
 await a.put(FITP_LINKS_LITE_STATE,JSON.stringify({version:1,tournaments:{[id]:{complete:true,checkedAt:'2026-12-12T00:00:00Z',scope:JSON.stringify([target.cards,[]])}}}));puts=0;
 const report=await runFitpLinksLite({targets:[old],players,archive:a,now,publish:async()=>{throw Error('must not reacquire complete history')}});assert.equal(report.processed,0);assert.equal(puts,0);assert.equal(report.stateWritten,false);
});
