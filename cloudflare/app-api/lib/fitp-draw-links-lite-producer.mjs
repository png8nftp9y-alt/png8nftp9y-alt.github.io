import {readPhaseEvidence,writePhaseEvidence} from './fitp-draw-phase-evidence.mjs';
// D1_READ_ONLY: guarded. Reuse existing selections/participant cache; write links only to R2.
import {allPersonalMembershipsSql} from './player-list-group.mjs';
import {mappedProfiles} from './player-identity-lookup.mjs';
import {readOpponentProfilePayload} from './opponent-profile-r2-reader.mjs';
import {loadFitpDrawLinks} from './fitp-draw-links.mjs';
import {compactFitpLinks,validateFitpLinksLite,fitpLinksLiteKey,FITP_LINKS_LITE_STATE} from './fitp-draw-links-lite.mjs';
export const selectedFitpLinksPlayersSql=`SELECT u.courtwatch_id,COALESCE(a.payload,p.payload) AS payload FROM ${allPersonalMembershipsSql} u
 LEFT JOIN user_app_player_additions a ON a.user_id=u.user_id AND a.courtwatch_id=u.courtwatch_id
 LEFT JOIN app_players p ON p.id=u.courtwatch_id ORDER BY u.courtwatch_id LIMIT 1001`;
export async function selectedFitpLinksPlayers(client){
 const rows=await client.query(selectedFitpLinksPlayersSql);if(rows.length>1000)throw Error('fitp_links_selection_limit');
 const all=rows.map(r=>{let p;try{p=JSON.parse(r.payload)}catch{throw Error('fitp_links_selection_invalid')}if(!p?.name||p.id!==r.courtwatch_id)throw Error('fitp_links_selection_invalid');return p;});
 const profiles=await mappedProfiles(client.db,all),result=[];
 for(const p of all){const candidates=new Set([p.membershipCard,...(profiles.get(p)||p.circuitProfiles||[]).filter(l=>l.circuit==='fitp').map(l=>l.profileId||l.officialId)].filter(c=>/^\d{6,12}$/.test(String(c||''))).map(String));
  if(candidates.size>1)throw Error('fitp_links_ambiguous_card');if(candidates.size===1)result.push({id:p.id,membershipCard:[...candidates][0],name:p.name,aliases:p.aliases||[]});
 }
 return result;
}
export async function selectedFitpLinksHistory(client,players,archive){
 const cards=[...new Set(players.map(p=>String(p.membershipCard)))];if(!cards.length)return [];
 // Keep the selected-card list outermost so SQLite seeks the complete native key.
 const rows=await client.query(`SELECT p.circuit,p.source_player_id,p.normalized_name,p.display_name,p.payload,p.updated_at FROM json_each(?) selected CROSS JOIN opponent_entry_profiles p ON p.circuit='fitp' AND p.source_player_id=CAST(selected.value AS TEXT)`,[JSON.stringify(cards)]);
 const byCard=new Map(players.map(p=>[String(p.membershipCard),p.id])),entries=[];
 for(const row of rows){
  if(row.circuit!=='fitp'||!byCard.has(String(row.source_player_id)))throw Error('fitp_links_history_identity');
  const payload=JSON.parse(await readOpponentProfilePayload(row,{archive}));
  if(payload.circuit!=='fitp'||String(payload.sourcePlayerId)!==String(row.source_player_id)||!Array.isArray(payload.tournaments))throw Error('fitp_links_history_invalid');
  for(const tournament of payload.tournaments)entries.push({...tournament,circuit:'fitp',playerId:byCard.get(String(row.source_player_id))});
 }
 return entries;
}
export function fitpLinksTargets(cache,players,historyEntries=[]){
 if(!cache?.tournaments||typeof cache.tournaments!=='object'||Array.isArray(cache.tournaments))throw Error('fitp_links_cache_invalid');
 const cards=new Set(players.map(p=>String(p.membershipCard))),targets=new Map();
 for(const [key,s] of Object.entries(cache.tournaments)){
  if(!s||!Array.isArray(s.participants))throw Error('fitp_links_cache_invalid');
  const hit=new Set(s.participants.map(p=>String(p.membershipCard||'')).filter(c=>cards.has(c)));if(!hit.size)continue;
  const native=String(s.sourceCompetitionId||s.competitionId||key).toUpperCase(),alias=String(s.competitionId||key).toUpperCase();fitpLinksLiteKey(native);fitpLinksLiteKey(alias);
  const t=targets.get(native)||{competitionId:native,aliases:[],cards:[],startDate:s.startDate||'',endDate:s.endDate||''};t.cards=[...new Set([...t.cards,...hit])].sort();if(alias!==native&&!t.aliases.includes(alias))t.aliases.push(alias);targets.set(native,t);
 }
 if(!Array.isArray(historyEntries))throw Error('fitp_links_history_invalid');
 const byPlayer=new Map(players.filter(p=>p.id).map(p=>[p.id,String(p.membershipCard)]));
 for(const row of historyEntries){
  if(row.circuit!=='fitp'||!byPlayer.has(row.playerId))continue;
  if(row.endDate&&row.endDate<'2025-12-18')continue;
  const alias=String(row.competitionId||'').toUpperCase(),native=String(row.sourceCompetitionId||alias).toUpperCase();
  fitpLinksLiteKey(native);fitpLinksLiteKey(alias);
  const existing=[...targets.values()].find(t=>t.competitionId===native||t.competitionId===alias||t.aliases.includes(alias));
  const t=existing||{competitionId:native,aliases:[],cards:[],startDate:row.startDate||'',endDate:row.endDate||''};
  t.cards=[...new Set([...t.cards,byPlayer.get(row.playerId)])].sort();
  if(alias!==t.competitionId&&!t.aliases.includes(alias))t.aliases.push(alias);
  if(row.startDate)t.startDate=t.startDate&&t.startDate<row.startDate?t.startDate:row.startDate;
  if(row.endDate)t.endDate=t.endDate&&t.endDate>row.endDate?t.endDate:row.endDate;
  targets.set(t.competitionId,t);
 }
 return [...targets.values()];
}
export const FITP_LINKS_RECOVERY_VERSION='2026-12-13-missing-links-v1';
export const FITP_LINKS_RECOVERY_EXCLUSIONS=new Set(['13267468-DCCF-44C3-BA20-ED3606039646','78C364D2-E640-430E-B318-0C8205EDCEA0']);
export function requiresFitpLinksRecovery(t){return !!t.endDate&&t.endDate<'2026-12-13'&&!FITP_LINKS_RECOVERY_EXCLUSIONS.has(t.competitionId);}
export function planFitpLinksLite(targets,state,now=new Date(),limit=120){
 const today=now.toISOString().slice(0,10),recent=new Date(+now-2*864e5).toISOString().slice(0,10);
 const pending=targets.filter(t=>{const s=state[t.competitionId],scope=JSON.stringify([t.cards,t.aliases.slice().sort()]);return !s?.complete||s.scope!==scope||!s.checkedAt||(!t.endDate||t.endDate>=today)&&+now-Date.parse(s.checkedAt)>=30*60000;});
 const age=t=>Date.parse(state[t.competitionId]?.attemptedAt||'')||0,ongoing=t=>(!t.endDate||t.endDate>=recent)&&(!t.startDate||t.startDate<=new Date(+now+45*864e5).toISOString().slice(0,10)),distance=t=>t.startDate>today?Date.parse(t.startDate)-+now:t.endDate<today?+now-Date.parse(t.endDate):0;
 const order=(a,b)=>age(a)-age(b)||distance(a)-distance(b)||a.competitionId.localeCompare(b.competitionId),a=pending.filter(ongoing).sort(order),b=pending.filter(t=>!ongoing(t)).sort(order),quota=Math.ceil(limit*2/3),selected=a.slice(0,quota).concat(b.slice(0,limit-Math.min(a.length,quota)));if(selected.length<limit)selected.push(...a.slice(quota,quota+limit-selected.length));return{selected,pending:pending.length-selected.length};
}
// Only fixed error classes and transport codes are logged; never raw messages/bodies.
export function fitpLinksFailureEvidence(error){
 const stages=new Set(['previous_r2_read','previous_validation','official_load','compact','r2_write','r2_readback']);
 const stage=stages.has(error?.fitpLinksStage)?error.fitpLinksStage:'unknown';
 const message=String(error?.message||'');
 const reason=/^fitp_[a-z_]+(?:http_\d{3})?$/.test(message)?message:
  /^runtime_private_r2_failed:(GET|PUT):http_\d{3}$/.test(message)?'fitp_links_r2_http_'+message.match(/http_(\d{3})$/)[1]:
  message==='runtime_private_r2_credentials_missing'?'fitp_links_r2_credentials_missing':
  error?.name==='TypeError'?'fitp_links_type_error':error?.name==='SyntaxError'?'fitp_links_json_parse_failed':
  ['TimeoutError','AbortError'].includes(error?.name)?'fitp_links_timeout':'fitp_links_acquisition_failed';
 const codes=new Set(['ECONNRESET','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE']);
 const code=codes.has(error?.cause?.code)?error.cause.code:codes.has(error?.code)?error.code:undefined;
 const marker=/aliases.*iterable/.test(message)?'aliases_not_iterable':/Participants.*iterable/.test(message)?'participants_not_iterable':/fetch failed/.test(message)?'fetch_failed':undefined;
 const retained=stage==='official_load'&&Number.isInteger(error?.fitpSavedLinks)&&error.fitpSavedLinks>0?{savedLinks:error.fitpSavedLinks,selectedPlayersCovered:error.fitpSelectedPlayersCovered===true,status:'catalogue_check_failed_links_retained'}:{};
 return {reason,stage,...retained,...(code?{code}:{}),...(marker?{marker}:{})};
}
export async function publishFitpLinksLite(target,players,archive,{load=loadFitpDrawLinks,fetcher=fetch,recoverLegacyEvidence=false,liveMonitoring=false}={}){
 let stage='previous_r2_read',previous=null;
 try{
 const key=fitpLinksLiteKey(target.competitionId),object=await archive.get(key);
 stage='previous_validation';
 previous=object?validateFitpLinksLite(await object.json(),target.competitionId):null;
 stage='official_load';
 const result=await load(target.competitionId,fetcher,{withParticipants:true,recoverLegacyEvidence,knownDraws:previous?.draws||[],checkedPhases:target.checkedPhases||{},selectedCards:target.cards,selectedPlayers:players,readEvidence:row=>readPhaseEvidence(archive,target.competitionId,row),writeEvidence:(row,participants)=>writePhaseEvidence(archive,target.competitionId,row,participants)});if(result.competitionId!==target.competitionId)throw Error('fitp_links_wrong_competition');
 stage='compact';
 const doc=compactFitpLinks(result,players.filter(p=>target.cards.includes(String(p.membershipCard))),previous,players),text=JSON.stringify(doc);
 if(new TextEncoder().encode(text).length>1024*1024)throw Error('fitp_links_lite_too_large');
 const oldUrls=new Set((previous?.draws||[]).map(row=>row.url)),oldAssociations=new Set((previous?.draws||[]).flatMap(row=>row.playerCards.map(card=>row.url+'|'+card)));
 const addedLinks=doc.draws.filter(row=>!oldUrls.has(row.url)).length,addedAssociations=doc.draws.reduce((n,row)=>n+row.playerCards.filter(card=>!oldAssociations.has(row.url+'|'+card)).length,0);
 const checkedPhases=Object.fromEntries(result.draws.filter(row=>row.participantsLoaded===true||row.participantsReused===true).map(row=>[row.url,[...target.cards]]));
 const legacyEvidenceGaps=result.draws.filter(row=>row.legacyEvidenceMissing&&row.unresolvedCards?.length).map(row=>({url:row.url,cards:row.unresolvedCards}));
 const missingCards=target.cards.filter(card=>!doc.draws.some(row=>row.playerCards.includes(card)));
 // A retained verified link is usable even when older phase-wide evidence is absent.
 // Only legacy evidence gaps for already linked players are non-blocking in live mode.
 const linked=new Set(doc.draws.flatMap(row=>row.playerCards));
 const legacyOnly=!doc.complete&&result.draws.length>0&&result.draws.every(row=>row.participantsLoaded===true||row.participantsReused===true||row.legacyEvidenceMissing===true&&(row.unresolvedCards||[]).every(card=>linked.has(String(card))));
 const liveStatus=liveMonitoring&&legacyOnly?(missingCards.length?'awaiting_player_draw':'links_present_evidence_partial'):null;

 let writtenBytes=0;
 // A new check time alone must not rewrite the saved link object.
 if(previous&&previous.complete===doc.complete&&JSON.stringify(previous.draws)===JSON.stringify(doc.draws)){
  let aliasesPresent=true;
  for(const id of target.aliases){const object=await archive.get(fitpLinksLiteKey(id));
   if(!object){aliasesPresent=false;break;}
   const alias=validateFitpLinksLite(await object.json(),id);
   if(alias.complete!==doc.complete||JSON.stringify(alias.draws)!==JSON.stringify(doc.draws)){aliasesPresent=false;break;}
  }
  if(aliasesPresent)return{complete:doc.complete,liveStatus,links:doc.draws.length,associations:doc.draws.reduce((n,r)=>n+r.playerCards.length,0),bytes:0,missingCards,checkedPhases,addedLinks,addedAssociations,legacyEvidenceGaps,checkedAt:doc.checkedAt};
 }

 for(const id of [target.competitionId,...target.aliases]){const value={...doc,competitionId:id},savedText=JSON.stringify(value);
 stage='r2_write';await archive.put(fitpLinksLiteKey(id),savedText);
 stage='r2_readback';const copy=await archive.get(fitpLinksLiteKey(id));if(!copy||JSON.stringify(validateFitpLinksLite(await copy.json(),id))!==savedText)throw Error('fitp_links_lite_readback_failed');writtenBytes+=new TextEncoder().encode(savedText).length;}
 return{complete:doc.complete,liveStatus,links:doc.draws.length,associations:doc.draws.reduce((n,r)=>n+r.playerCards.length,0),bytes:writtenBytes,missingCards,checkedPhases,addedLinks,addedAssociations,legacyEvidenceGaps,checkedAt:doc.checkedAt};
 }catch(error){const failure=error instanceof Error?error:Error('fitp_links_acquisition_failed');failure.fitpLinksStage=stage;if(stage==='official_load'&&previous){failure.fitpSavedLinks=previous.draws.length;failure.fitpSelectedPlayersCovered=target.cards.every(card=>previous.draws.some(row=>row.playerCards.includes(card)));}throw failure;}
}

export async function runFitpLinksLite({targets,players,archive,publish=publishFitpLinksLite,now=new Date(),limit=120,maxDurationMs=240000,concurrency=4,onProgress=()=>{}}){
 const object=await archive.get(FITP_LINKS_LITE_STATE),state=object?await object.json():{version:1,tournaments:{}};if(state?.version!==1||!state.tournaments||typeof state.tournaments!=='object'||Array.isArray(state.tournaments))throw Error('fitp_links_lite_state_invalid');
 const previousStateText=JSON.stringify(state);
 // Repair stale failed checkpoints from the verified saved object, without querying FITP.
 // Completed, closed tournaments with an unchanged selection must never be polled.
 let reusedClosed=0;
 for(const t of targets){
  if(!t.endDate||t.endDate>=now.toISOString().slice(0,10))continue;
  const old=state.tournaments[t.competitionId]||{},scope=JSON.stringify([t.cards,t.aliases.slice().sort()]);
  if(old.complete&&old.scope===scope&&old.checkedAt){reusedClosed++;continue;}
  const savedObject=await archive.get(fitpLinksLiteKey(t.competitionId));if(!savedObject)continue;
  const saved=validateFitpLinksLite(await savedObject.json(),t.competitionId);
  if(saved.complete&&t.cards.length&&t.cards.every(card=>saved.draws.some(row=>row.playerCards.includes(card)))){
   state.tournaments[t.competitionId]={...old,complete:true,scope,checkedAt:saved.checkedAt,finalChecked:true,missingCards:[],recoveryVersion:FITP_LINKS_RECOVERY_VERSION};reusedClosed++;
  }
 }

 const plan=planFitpLinksLite(targets,state.tournaments,now,limit),started=Date.now(),report={targets:targets.length,selected:plan.selected.length,pending:plan.pending,processed:0,complete:0,incomplete:0,nonBlockingLive:0,failed:0,links:0,associations:0,writtenBytes:0,addedLinks:0,addedAssociations:0,reusedClosed,errors:[],tournaments:[]};let cursor=0;
 async function worker(){while(cursor<plan.selected.length&&Date.now()-started<maxDurationMs){const t=plan.selected[cursor++],old=state.tournaments[t.competitionId]||{};
  onProgress({event:'start',competitionId:t.competitionId});
  try{const r=await publish({...t,checkedPhases:old.checkedPhases||{}},players,archive);state.tournaments[t.competitionId]={checkedAt:r.checkedAt,attemptedAt:now.toISOString(),complete:r.complete,finalChecked:!!(r.complete&&t.endDate&&t.endDate<now.toISOString().slice(0,10)),scope:JSON.stringify([t.cards,t.aliases.slice().sort()]),...(r.complete&&requiresFitpLinksRecovery(t)?{recoveryVersion:FITP_LINKS_RECOVERY_VERSION}:{}),missingCards:r.missingCards||[],checkedPhases:{...(old.checkedPhases||{}),...(r.checkedPhases||{})}};report.tournaments.push({competitionId:t.competitionId,complete:r.complete,links:r.links,addedLinks:r.addedLinks||0,addedAssociations:r.addedAssociations||0,missingCards:r.missingCards||[],legacyEvidenceGaps:r.legacyEvidenceGaps||[],status:r.liveStatus||(!r.complete?'incomplete':r.missingCards?.length?'players_not_found':'links_present')});report[r.complete?'complete':'incomplete']++;if(!r.complete&&r.liveStatus)report.nonBlockingLive++;report.addedLinks+=r.addedLinks||0;report.addedAssociations+=r.addedAssociations||0;report.links+=r.links;report.associations+=r.associations;report.writtenBytes+=r.bytes;onProgress({event:r.complete?'complete':'incomplete',competitionId:t.competitionId,links:r.links,associations:r.associations,addedLinks:r.addedLinks||0,addedAssociations:r.addedAssociations||0});}
  catch(error){state.tournaments[t.competitionId]={...old,attemptedAt:now.toISOString(),complete:false};report.failed++;report.errors.push({competitionId:t.competitionId,...fitpLinksFailureEvidence(error)});onProgress({event:'failed',competitionId:t.competitionId,...fitpLinksFailureEvidence(error)});}report.processed++;
 }}
 await Promise.all(Array.from({length:Math.max(1,Math.min(4,concurrency))},worker));report.deferred=plan.selected.length-report.processed;
 report.recovery=targets.filter(t=>requiresFitpLinksRecovery(t)).map(t=>{
  const saved=state.tournaments[t.competitionId];return{competitionId:t.competitionId,checkedAt:saved?.checkedAt||null,
   status:!saved?.complete?'pending':saved.missingCards?.length?'players_not_found':'links_present',missingCards:saved?.missingCards||[]};
 });
 if(JSON.stringify(state)===previousStateText){report.stateWritten=false;return report;}
 report.stateWritten=true;await archive.put(FITP_LINKS_LITE_STATE,JSON.stringify(state));const saved=await archive.get(FITP_LINKS_LITE_STATE);if(!saved||JSON.stringify(await saved.json())!==JSON.stringify(state))throw Error('fitp_links_lite_state_readback_failed');return report;
}
