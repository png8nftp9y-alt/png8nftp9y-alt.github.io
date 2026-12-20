import test from 'node:test';import assert from 'node:assert/strict';
import {compactFitpLinks,validateFitpLinksLite,readFitpLinksLite,fitpLinksLiteKey,FITP_LINKS_LITE_STATE} from '../lib/fitp-draw-links-lite.mjs';
import {FITP_LINKS_RECOVERY_VERSION,fitpLinksTargets,planFitpLinksLite,publishFitpLinksLite,runFitpLinksLite,selectedFitpLinksPlayers} from '../lib/fitp-draw-links-lite-producer.mjs';
const id='6844878B-20BB-4033-8511-0C27C81BFBFE',alias='D8AC8D21-3421-4734-B4B4-AD2BA381A773',phase='B1840F49-A849-4212-B7CF-E227DFE51C93';
const players=[{name:'Giacomo Rizzi',membershipCard:'9067755267'}],row={url:`https://www.fitp.it/Tornei/Areas/Federtennis/Scripts/Puc/Tabellone_v3?tournamentId=213466&phaseId=${phase}`,label:'SM14 INIZIALE',category:'Singolare Maschile Under 14',categoryCode:'SM14',phase:'TABELLONE INIZIALE',participantsLoaded:true,participants:[{name:'Rizzi Giacomo',membershipCard:'0679707086',membershipCardComparable:false}]};
const result=(draws=[row],complete=true)=>({competitionId:id,checkedAt:'2026-12-10T09:00:00Z',participantsComplete:complete,draws});
const target={competitionId:id,cards:['9067755267'],aliases:[],startDate:'2026-12-07',endDate:'2026-12-08'};
function archive(){const map=new Map();return{map,async get(k){const s=map.get(k);return s===undefined?null:{size:Buffer.byteLength(s),json:async()=>JSON.parse(s)}},async put(k,s){map.set(k,s)}}}
test('native bracket card namespace differs: unique name matches entry card, only compact fields persist',()=>{const doc=compactFitpLinks(result(),players);assert.deepEqual(doc.draws[0].playerCards,['9067755267']);const text=JSON.stringify(doc);assert.doesNotMatch(text,/Giacomo|Rizzi|0679707086|participants|matches/);console.log('Compact one-link document bytes:',Buffer.byteLength(text));});
test('comparable different card and ambiguous names never associate',()=>{for(const person of [{name:'Giacomo Rizzi',membershipCard:'1111111111'},{name:'Giacomo Rizzi',membershipCardComparable:false,nameAmbiguous:true}])assert.equal(compactFitpLinks(result([{...row,participants:[person]}]),players).draws.length,0);assert.equal(compactFitpLinks(result(),[...players,{name:'Giacomo Rizzi',membershipCard:'2222222222'}]).draws.length,0)});
test('previously verified links survive partial reads, later absence and catalogue omissions',()=>{const old=compactFitpLinks(result(),players);assert.equal(compactFitpLinks(result([{...row,participantsLoaded:false}],false),players,old).draws.length,1);assert.equal(compactFitpLinks(result([{...row,participants:[]}]),players,old).draws.length,1);assert.equal(compactFitpLinks(result([]),players,old).draws.length,1)});
test('reject copied participant lists, external URLs and wrong competition',()=>{const d=compactFitpLinks(result(),players);assert.throws(()=>validateFitpLinksLite({...d,participants:[]},id));assert.throws(()=>validateFitpLinksLite(d,alias));assert.throws(()=>validateFitpLinksLite({...d,draws:[{...d.draws[0],url:'https://evil.test'}]},id))});
test('targets require known entry card and preserve only explicit native aliases',()=>{const targets=fitpLinksTargets({tournaments:{[alias]:{competitionId:alias,sourceCompetitionId:id,participants:[{membershipCard:'9067755267'}]}}},players);assert.equal(targets[0].competitionId,id);assert.deepEqual(targets[0].aliases,[alias]);assert.equal(fitpLinksTargets({tournaments:{[id]:{participants:[{name:'Giacomo Rizzi',membershipCard:'1111111111'}]}}},players).length,0)});
test('old complete history is reused, changed selection retried, recent data refreshed',()=>{const now=new Date('2026-12-10T10:00:00Z'),old={...target,endDate:'2026-10-01'},state={[id]:{complete:true,finalChecked:true,recoveryVersion:FITP_LINKS_RECOVERY_VERSION,checkedAt:'2026-12-10T09:00:00Z',scope:JSON.stringify([target.cards,[]])}};assert.equal(planFitpLinksLite([old],state,now).selected.length,0);assert.equal(planFitpLinksLite([{...old,cards:['1111111111']}],state,now).selected.length,1);assert.equal(planFitpLinksLite([{...target,endDate:'2026-12-10'}],state,now).selected.length,1)});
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
 await a.put(FITP_LINKS_LITE_STATE,JSON.stringify({version:1,tournaments:{[id]:{complete:true,finalChecked:true,recoveryVersion:FITP_LINKS_RECOVERY_VERSION,checkedAt:'2026-12-12T00:00:00Z',scope:JSON.stringify([target.cards,[]])}}}));puts=0;
 const report=await runFitpLinksLite({targets:[old],players,archive:a,now,publish:async()=>{throw Error('must not reacquire complete history')}});assert.equal(report.processed,0);assert.equal(puts,0);assert.equal(report.stateWritten,false);
});

 test('publisher passes saved links and selected scope, unchanged links cause no object PUT',async()=>{
 const a=archive();await publishFitpLinksLite(target,players,a,{load:async()=>result()});
 let puts=0;const put=a.put;a.put=async(...args)=>{puts++;return put(...args)};
 await publishFitpLinksLite(target,players,a,{load:async(id,fetcher,options)=>{
 assert.equal(options.knownDraws.length,1);assert.deepEqual(options.selectedCards,target.cards);
 return{...result(),checkedAt:'2026-12-13T21:00:00Z'};
 }});assert.equal(puts,0);
 });

test('targeted historical recovery runs once, records unresolved cards and retries failures',async()=>{
 const {FITP_LINKS_RECOVERY_VERSION}=await import('../lib/fitp-draw-links-lite-producer.mjs');
 const recovery={...target,competitionId:id,endDate:'2026-08-16'};
 const a=archive(),now=new Date('2026-12-13T21:00:00Z');
 await a.put(FITP_LINKS_LITE_STATE,JSON.stringify({version:1,tournaments:{[recovery.competitionId]:{complete:false,checkedAt:now.toISOString(),scope:JSON.stringify([target.cards,[]])}}}));
 let calls=0;const publish=async()=>{calls++;return{complete:true,checkedAt:now.toISOString(),links:0,associations:0,bytes:0,missingCards:target.cards}};
 const first=await runFitpLinksLite({targets:[recovery],players,archive:a,now,publish});
 assert.equal(calls,1);assert.equal(first.recovery[0].status,'players_not_found');
 const state=JSON.parse(a.map.get(FITP_LINKS_LITE_STATE));assert.equal(state.tournaments[recovery.competitionId].recoveryVersion,FITP_LINKS_RECOVERY_VERSION);
 const second=await runFitpLinksLite({targets:[recovery],players,archive:a,now,publish});assert.equal(calls,1);assert.equal(second.recovery[0].status,'players_not_found');
 state.tournaments[recovery.competitionId].complete=false;await a.put(FITP_LINKS_LITE_STATE,JSON.stringify(state));
 await runFitpLinksLite({targets:[recovery],players,archive:a,now,publish:async()=>{throw Error('fitp_detail_empty_response')}});
 const failed=JSON.parse(a.map.get(FITP_LINKS_LITE_STATE));assert.equal(planFitpLinksLite([recovery],failed.tournaments,now).selected.length,1);
});

test('completed historical checkpoints are not invalidated by a new recovery marker',()=>{
 const now=new Date('2026-12-13T21:00:00Z'),ended={...target,endDate:'2026-08-16'};
 const ids=[id,alias,'13267468-DCCF-44C3-BA20-ED3606039646','78C364D2-E640-430E-B318-0C8205EDCEA0'];
 const targets=ids.map(competitionId=>({...ended,competitionId}));
 const state=Object.fromEntries(ids.map(id=>[id,{complete:true,finalChecked:true,checkedAt:now.toISOString(),scope:JSON.stringify([target.cards,[]])}]));
 assert.deepEqual(new Set(planFitpLinksLite(targets,state,now).selected.map(t=>t.competitionId)),new Set());
});

test('historical coverage is stored and reused without preventing ongoing phase refresh',async()=>{
 const a=archive(),past={...target,endDate:'2026-10-01'},now=new Date('2026-12-14T12:00:00Z');let received;
 const publish=async t=>{received=t;return {complete:true,checkedAt:now.toISOString(),links:1,associations:1,bytes:0,checkedPhases:{[row.url]:target.cards},missingCards:[]}};
 await runFitpLinksLite({targets:[past],players,archive:a,now,publish});
 const stored=JSON.parse(a.map.get(FITP_LINKS_LITE_STATE));assert.deepEqual(stored.tournaments[id].checkedPhases[row.url],target.cards);
 const report=await runFitpLinksLite({targets:[past],players,archive:a,now:new Date(+now+864e5),publish:()=>assert.fail('complete history is not polled')});assert.equal(report.processed,0);
 await runFitpLinksLite({targets:[{...past,cards:[...target.cards,'1111111111']}],players,archive:a,now,publish});assert.deepEqual(received.checkedPhases[row.url],target.cards);
 await runFitpLinksLite({targets:[{...past,endDate:'2026-12-20'}],players,archive:a,now:new Date(+now+3600000),publish});assert.deepEqual(received.checkedPhases[row.url],target.cards);
});

test('ongoing catalogue is polled until end and completed tournaments stop immediately afterwards',async()=>{
 const a=archive(),ended={...target,endDate:'2026-12-14'},publish=async()=>({complete:true,checkedAt:'2026-12-14T12:00:00Z',links:1,associations:1,bytes:0});
 await runFitpLinksLite({targets:[ended],players,archive:a,now:new Date('2026-12-14T12:00:00Z'),publish});
 assert.equal(planFitpLinksLite([ended],JSON.parse(a.map.get(FITP_LINKS_LITE_STATE)).tournaments,new Date('2026-12-14T13:00:00Z')).selected.length,1);
 const final=await runFitpLinksLite({targets:[ended],players,archive:a,now:new Date('2026-12-15T12:00:00Z'),publish});assert.equal(final.processed,0);
 const closed=await runFitpLinksLite({targets:[ended],players,archive:a,now:new Date('2026-12-16T12:00:00Z'),publish:()=>assert.fail('closed history must not be polled')});assert.equal(closed.processed,0);
});

test('empty catalogue check reports retained verified links rather than claiming links are missing',async()=>{
 const a=archive();await publishFitpLinksLite(target,players,a,{load:async()=>result()});const previous=a.map.get(fitpLinksLiteKey(id));
 const {fitpLinksFailureEvidence}=await import('../lib/fitp-draw-links-lite-producer.mjs');
 await assert.rejects(publishFitpLinksLite(target,players,a,{load:async()=>{throw Error('fitp_detail_empty_response')}}),error=>{
  const evidence=fitpLinksFailureEvidence(error);assert.equal(evidence.savedLinks,1);assert.equal(evidence.selectedPlayersCovered,true);assert.equal(evidence.status,'catalogue_check_failed_links_retained');return true;
 });assert.equal(a.map.get(fitpLinksLiteKey(id)),previous);
});

test('Ghislotti historical tournaments outside participant cache are included with exact IDs and selected card',()=>{
 const carlo={id:'carlo-ghislotti',name:'Carlo Ghislotti',membershipCard:'3720010090'},ids=['C1CE4A62-CF62-41F9-8BCD-CA3F23055235','948764E5-C394-4A79-84F7-03E35D404D1B','8E872D3D-3E4E-4014-9606-ACADE6000B3F','FBC44DC9-348A-4005-B8F9-54721F7EFA03'];
 const entries=ids.map(competitionId=>({playerId:carlo.id,circuit:'fitp',competitionId,startDate:'2026-01-01',endDate:'2026-08-27'}));
 const targets=fitpLinksTargets({tournaments:{}},[carlo],[...entries,{...entries[0],playerId:'not-selected'},{...entries[0],circuit:'itf'}]);
 assert.deepEqual(targets.map(t=>t.competitionId),ids);assert.ok(targets.every(t=>JSON.stringify(t.cards)===JSON.stringify([carlo.membershipCard])));
});
test('union adds historical players to a cached native tournament, deduplicates aliases and preserves scope cutoff',()=>{
 const p={...players[0],id:'one'},other={id:'two',name:'Other Person',membershipCard:'1234567890'};
 const cache={tournaments:{[alias]:{competitionId:alias,sourceCompetitionId:id,participants:[{membershipCard:p.membershipCard}],startDate:'2026-01-01',endDate:'2026-01-05'}}};
 const history=[{playerId:'two',circuit:'fitp',competitionId:alias,endDate:'2026-01-06'}, {playerId:'two',circuit:'fitp',competitionId:alias,endDate:'2026-01-06'},{playerId:'two',circuit:'fitp',competitionId:phase,endDate:'2025-12-17'}];
 const rows=fitpLinksTargets(cache,[p,other],history);assert.equal(rows.length,1);assert.equal(rows[0].competitionId,id);assert.deepEqual(rows[0].aliases,[alias]);assert.deepEqual(rows[0].cards,[other.membershipCard,p.membershipCard].sort());assert.equal(rows[0].endDate,'2026-01-06');
});
test('selected historical profiles use bound exact-card reads and reject a foreign identity',async()=>{
 const {selectedFitpLinksHistory}=await import('../lib/fitp-draw-links-lite-producer.mjs');let called;
 const p={id:'one',membershipCard:'1234567890'},row={circuit:'fitp',source_player_id:p.membershipCard,normalized_name:'ONE',display_name:'One',updated_at:'2026-12-14',payload:JSON.stringify({circuit:'fitp',sourcePlayerId:p.membershipCard,tournaments:[{competitionId:id,startDate:'2026-01-01'}]})};
 const client={query:async(sql,params)=>{called={sql,params};return[row]}};
 const history=await selectedFitpLinksHistory(client,[p]);assert.equal(history[0].playerId,p.id);assert.equal(history[0].competitionId,id);assert.deepEqual(called.params,[JSON.stringify([p.membershipCard])]);assert.match(called.sql,/JOIN opponent_entry_profiles/);assert.doesNotMatch(called.sql,/INSERT|UPDATE|DELETE/);
 await assert.rejects(selectedFitpLinksHistory({query:async()=>[{...row,source_player_id:'9999999999'}]},[p]),/history_identity/);
 assert.deepEqual(await selectedFitpLinksHistory({query:()=>assert.fail()},[]),[]);
});

test('closed Gallarate-style tournament with failed catalogue checkpoint reuses complete saved links without official requests',async()=>{
 const a=archive();await publishFitpLinksLite(target,players,a,{load:async()=>result()});
 const past={...target,endDate:'2026-12-13'};
 await a.put(FITP_LINKS_LITE_STATE,JSON.stringify({version:1,tournaments:{[id]:{complete:false,scope:JSON.stringify([past.cards,[]]),attemptedAt:'2026-12-13T23:00:00Z'}}}));
 const report=await runFitpLinksLite({targets:[past],players,archive:a,now:new Date('2026-12-14T01:00:00Z'),publish:()=>assert.fail('complete closed links must not query FITP')});
 assert.equal(report.reusedClosed,1);assert.equal(report.processed,0);assert.equal(report.addedLinks,0);assert.equal(report.addedAssociations,0);
 const repeat=await runFitpLinksLite({targets:[past],players,archive:a,now:new Date('2026-12-15T01:00:00Z'),publish:()=>assert.fail()});assert.equal(repeat.stateWritten,false);
});
test('new phase and new player association are measured against saved evidence, not counted as reconfirmations',async()=>{
 const a=archive();const first=await publishFitpLinksLite(target,players,a,{load:async()=>result()});assert.equal(first.addedLinks,1);assert.equal(first.addedAssociations,1);
 const same=await publishFitpLinksLite(target,players,a,{load:async()=>result()});assert.equal(same.addedLinks,0);assert.equal(same.addedAssociations,0);
 const nextRow={...row,url:row.url.replace(phase,'11111111-1111-4111-8111-111111111111')};
 const next=await publishFitpLinksLite(target,players,a,{load:async()=>result([row,nextRow])});assert.equal(next.addedLinks,1);assert.equal(next.addedAssociations,1);
 const other={name:'Other Person',membershipCard:'1111111111'};
 const more=await publishFitpLinksLite({...target,cards:[...target.cards,other.membershipCard]},[...players,other],a,{load:async()=>result([{...row,participants:[...row.participants,{name:other.name,membershipCard:other.membershipCard}]}])});
 assert.equal(more.addedLinks,0);assert.equal(more.addedAssociations,1);
});
test('a genuinely missing closed historical target remains selected for recovery',async()=>{
 const a=archive();let calls=0;
 const report=await runFitpLinksLite({targets:[{...target,endDate:'2026-01-01'}],players,archive:a,now:new Date('2026-12-14T01:00:00Z'),publish:async()=>{calls++;return{complete:false,links:0,associations:0,bytes:0,addedLinks:0,addedAssociations:0,checkedAt:'2026-12-14T01:00:00Z'}}});
 assert.equal(calls,1);assert.equal(report.incomplete,1);assert.equal(report.recovery[0].status,'pending');
});

test('targeted recovery of a new player preserves verified associations of the other observed players',()=>{
 const other={name:'Other Person',membershipCard:'1111111111'},all=[...players,other];
 const before=compactFitpLinks(result([{...row,participants:[...row.participants,{name:other.name,membershipCard:other.membershipCard}]}]),all);
 const targeted=compactFitpLinks(result([{...row,participants:[]}]),[other],before,all);
 assert.deepEqual(targeted.draws[0].playerCards,[players[0].membershipCard,other.membershipCard].sort());
});

test('live retains verified links and reports legacy-only uncertainty without certifying full evidence; real unread phases remain blocking',async()=>{
 const a=archive();await publishFitpLinksLite(target,players,a,{load:async()=>result()});
 const extra={id:'new',name:'New Observed',membershipCard:'2222222222'},scope={...target,cards:[...target.cards,extra.membershipCard]},all=[...players,extra];
 const legacy={...row,participantsLoaded:false,participantsReused:false,legacyEvidenceMissing:true,unresolvedCards:target.cards};
 const load=async()=>({...result([legacy]),participantsComplete:false});
 const live=await publishFitpLinksLite(scope,all,a,{load,liveMonitoring:true});assert.equal(live.complete,false);assert.equal(live.liveStatus,'awaiting_player_draw');assert.equal(live.links,1);assert.deepEqual(live.missingCards,[extra.membershipCard]);
 const history=await publishFitpLinksLite(scope,all,a,{load});assert.equal(history.liveStatus,null);
 const broken=await publishFitpLinksLite(scope,all,a,{liveMonitoring:true,load:async()=>({...result([{...legacy,legacyEvidenceMissing:false}]),participantsComplete:false})});assert.equal(broken.liveStatus,null);
 const report=await runFitpLinksLite({targets:[scope],players:all,archive:a,now:new Date('2099-01-01'),publish:async()=>live});assert.equal(report.nonBlockingLive,1);assert.equal(report.incomplete,1);assert.equal(report.tournaments[0].status,'awaiting_player_draw');
});
