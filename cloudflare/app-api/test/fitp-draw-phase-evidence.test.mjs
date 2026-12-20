import test from 'node:test';import assert from 'node:assert/strict';
import {buildPhaseEvidence,phaseEvidenceCards,readPhaseEvidence,writePhaseEvidence,phaseEvidenceKey} from '../lib/fitp-draw-phase-evidence.mjs';
import {loadFitpDrawLinks} from '../lib/fitp-draw-links.mjs';import {compactFitpLinks} from '../lib/fitp-draw-links-lite.mjs';
const id='A62D829E-687A-4DC8-A2F8-FBEFEB690167',phase='CFE780A3-8CF2-4684-A51D-B1B3B0EECA0C',next='EDAC2D97-1957-4081-852F-3D490CF411A3';
const row={tournamentId:'987654321',phaseId:phase},one={name:'Carlo Example',membershipCard:'1111111111'},newPlayer={name:'Nuovo Osservato',membershipCard:'2222222222'};
const people=[{name:'Example Carlo',membershipCardComparable:false},{name:'Osservato Nuovo',membershipCardComparable:false}];
const archive=()=>{const map=new Map();return {map,get:async key=>map.has(key)?{json:async()=>JSON.parse(map.get(key))}:null,put:async(key,text)=>map.set(key,text)}};
const detail=(extra=false)=>({CompetitionUid:id,Tournaments:[{TournamentId:row.tournamentId,TournamentDescription:'Singolare Maschile Under 14',Gender:'M',IsDoubleTournament:false,Sections:[{SectionCode:phase,CompetitionId:id,SectionDescription:'Finale'},...(extra?[{SectionCode:next,CompetitionId:id,SectionDescription:'Nuova fase'}]:[])]}]});
test('presence evidence resolves a later observed player without persisting bracket bodies, names or raw cards',async()=>{
 const evidence=await buildPhaseEvidence(id,row,people);assert.deepEqual(await phaseEvidenceCards(evidence,[one,newPlayer]),[one.membershipCard,newPlayer.membershipCard]);
 assert.doesNotMatch(JSON.stringify(evidence),/Carlo|Osservato|1111111111|2222222222|participants|results/i);
});
test('same name for different selected identities and ambiguous source names cannot create a link',async()=>{
 const evidence=await buildPhaseEvidence(id,row,[...people,{name:'Ambiguous Person',nameAmbiguous:true}]);assert.deepEqual(await phaseEvidenceCards(evidence,[one,{...one,membershipCard:'3333333333'}]),[]);
 assert.deepEqual(await phaseEvidenceCards(evidence,[{name:'Ambiguous Person',membershipCard:'4444444444'}]),[]);
 const native=await buildPhaseEvidence(id,row,[{name:'Wrong Name',membershipCard:newPlayer.membershipCard,membershipCardComparable:true}]);assert.deepEqual(await phaseEvidenceCards(native,[newPlayer]),[newPlayer.membershipCard]);
});
test('saved evidence is read back and identity mismatches or failed persistence remain blocking',async()=>{
 const a=archive();await writePhaseEvidence(a,id,row,people);assert.ok(await readPhaseEvidence(a,id,row));
 const value=JSON.parse(a.map.get(phaseEvidenceKey(id,row)));value.phaseId=next;a.map.set(phaseEvidenceKey(id,row),JSON.stringify(value));await assert.rejects(readPhaseEvidence(a,id,row),/evidence_invalid/);
 await assert.rejects(writePhaseEvidence({get:async()=>null,put:async()=>{}},id,row,people),/readback/);
});
test('second run and a newly observed player use R2 only for old phases; a new phase alone generates a new phase request',async()=>{
 const a=archive();let requests=0,expanded=false;
 const fetcher=async url=>url.endsWith('/dettaglio')?Response.json(detail(expanded)):(requests++,Response.json({Results:[{Partite:[{Nome1:'Example Carlo',Nome2:'Osservato Nuovo'}]}]}));
 const options=players=>({withParticipants:true,selectedCards:players.map(p=>p.membershipCard),selectedPlayers:players,readEvidence:row=>readPhaseEvidence(a,id,row),writeEvidence:(row,p)=>writePhaseEvidence(a,id,row,p)});
 const first=await loadFitpDrawLinks(id,fetcher,options([one]));assert.equal(requests,1);assert.equal(first.participantsComplete,true);
 const second=await loadFitpDrawLinks(id,fetcher,options([one,newPlayer]));assert.equal(requests,1);assert.equal(second.participantsComplete,true);
 const doc=compactFitpLinks(second,[one,newPlayer]);assert.deepEqual(doc.draws[0].playerCards,[one.membershipCard,newPlayer.membershipCard]);
 expanded=true;await loadFitpDrawLinks(id,fetcher,options([one,newPlayer]));assert.equal(requests,2);
});
test('empty bodies are not acquired evidence and legacy links never trigger an implicit phase download',async()=>{
 let requests=0;const a=archive(),emptyDetail=detail();emptyDetail.Tournaments[0].TournamentId='987654322';const fetcher=async url=>url.endsWith('/dettaglio')?Response.json(emptyDetail):(requests++,Response.json({Results:[]}));
 const first=await loadFitpDrawLinks(id,fetcher,{withParticipants:true,selectedCards:[one.membershipCard],selectedPlayers:[one],readEvidence:row=>readPhaseEvidence(a,id,row),writeEvidence:(row,p)=>writePhaseEvidence(a,id,row,p)});
 assert.equal(first.participantsComplete,false);assert.equal(a.map.size,0);
 const saved={...first.draws[0],playerCards:[one.membershipCard]};
 const second=await loadFitpDrawLinks(id,fetcher,{withParticipants:true,knownDraws:[saved],selectedCards:[one.membershipCard,newPlayer.membershipCard],selectedPlayers:[one,newPlayer]});assert.equal(requests,1);assert.equal(second.participantsComplete,false);assert.ok(second.draws[0].legacyEvidenceMissing);
});

test('corrupt but well-shaped evidence cannot silently associate a new observed player',async()=>{
 const a=archive();await writePhaseEvidence(a,id,row,people);const key=phaseEvidenceKey(id,row),value=JSON.parse(a.map.get(key));value.names[0]='0'.repeat(64);a.map.set(key,JSON.stringify(value));await assert.rejects(readPhaseEvidence(a,id,row),/evidence_integrity/);
});

test('explicit historical recovery proves a new player in an old phase once and preserves the previous player',async()=>{
 const a=archive();let requests=0;const local={...row,tournamentId:'665544332'},native=detail();native.Tournaments[0].TournamentId=local.tournamentId;
 const fetcher=async url=>url.endsWith('/dettaglio')?Response.json(native):(requests++,Response.json({Results:[{Partite:[{Nome1:'Example Carlo',Nome2:'Osservato Nuovo'}]}]}));
 const saved={...local,url:`https://www.fitp.it/Tornei/Areas/Federtennis/Scripts/Puc/Tabellone_v3?tournamentId=${local.tournamentId}&phaseId=${local.phaseId}`,playerCards:[one.membershipCard]};
 const options={withParticipants:true,recoverLegacyEvidence:true,knownDraws:[saved],selectedCards:[one.membershipCard,newPlayer.membershipCard],selectedPlayers:[one,newPlayer],readEvidence:r=>readPhaseEvidence(a,id,r),writeEvidence:(r,p)=>writePhaseEvidence(a,id,r,p)};
 const first=await loadFitpDrawLinks(id,fetcher,options);assert.equal(requests,1);assert.equal(first.participantsComplete,true);assert.deepEqual(first.draws[0].playerCards||first.draws[0].participants.map(p=>p.name),['Example Carlo','Osservato Nuovo']);
 const second=await loadFitpDrawLinks(id,fetcher,options);assert.equal(requests,1);assert.deepEqual(second.draws[0].playerCards,[one.membershipCard,newPlayer.membershipCard]);
});
