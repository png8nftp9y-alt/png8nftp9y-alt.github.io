import {userFitpCancellation} from '../../../src/v3/fitp-history-continuity.mjs';
import {readOpponentProfilePayload} from './opponent-profile-r2-reader.mjs';
import {parseProfileReference} from './opponent-profile-r2-format.mjs';
import {profileSourceText,profileReference} from './opponent-profile-r2-format.mjs';
import {archiveOpponentProfile} from './opponent-profile-r2-archive.mjs';
import {createHash} from 'node:crypto';
const day=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''));
const id=t=>String(t.competitionId||'').toUpperCase();
const terminal=t=>userFitpCancellation(t)||t.cancelled===true||t.canceled===true||/withdrawn|removed|excluded|cancelled|canceled|ritirat|annullat/i.test([t.status,t.entryStatus,t.acceptanceList].join(' '));
export const retainedFitpTournament=(t,today)=>Boolean(id(t)&&day(t.startDate)&&day(t.endDate)&&t.endDate<today&&t.endDate>='2025-12-18'&&!terminal(t));
export function mergeFitpRecoveryEvidence(previous=[],times={},incoming=[],observedAt,today){
 if(!Number.isFinite(Date.parse(observedAt))||!day(today))throw Error('fitp_recovery_evidence_date');
 const result=new Map(previous.map(t=>[id(t),t])),evidence={...times};
 for(const t of incoming){
  if(!id(t)||!day(t.startDate)||!day(t.endDate)||t.endDate>=today||t.endDate<'2025-12-18')continue;
  if(Date.parse(observedAt)<Date.parse(evidence[id(t)]||'1970-01-01'))continue;
  result.set(id(t),t);evidence[id(t)]=observedAt;
 }
 return {tournaments:[...result.values()],times:evidence};
}
export function mergeFitpProfileHistory(previous=[],incoming=[],today=new Date().toISOString().slice(0,10)){
 if(!day(today))throw Error('fitp_history_invalid_date');
 const result=new Map(previous.filter(t=>retainedFitpTournament(t,today)).map(t=>[id(t),t]));
 for(const t of incoming){
  if(!id(t))continue;
  if(terminal(t)){result.delete(id(t));continue;}
  const old=result.get(id(t));
  result.set(id(t),{...old,...t,...(!t.startDate&&old?.startDate?{startDate:old.startDate}:{}),...(!t.endDate&&old?.endDate?{endDate:old.endDate}:{})});
 }
 return [...result.values()].sort((a,b)=>String(b.startDate).localeCompare(String(a.startDate))||id(a).localeCompare(id(b)));
}
// Only changed FITP references need hydration. The caller has already compared
// identical versions, so unchanged profiles retain the existing zero-R2-read path.
export async function preserveFitpProfileHistory(remote,incoming,{archive,today,fitpSnapshotTimes={}}={}){
 const byId=new Map(incoming.filter(r=>r.circuit==='fitp').map(r=>[r.sourcePlayerId,r]));
 const hydrated=[];
 for(const row of remote){
  if(row.circuit!=='fitp'){hydrated.push(row);continue;}
  const text=parseProfileReference(row.payload)?await readOpponentProfilePayload(row,{archive}):row.payload;
  const prior=JSON.parse(text),next=byId.get(row.source_player_id);
  if(prior.circuit!=='fitp'||String(prior.sourcePlayerId)!==row.source_player_id)throw Error('fitp_history_profile_identity');
  const withdrawn=new Map((prior.withdrawnTournaments||[]).map(t=>[id(t),t]));
  const latest=(next?.tournaments||[]).filter(t=>{
   const old=withdrawn.get(id(t));if(!old)return true;
   if(Date.parse(fitpSnapshotTimes[id(t)]||'')>Date.parse(old.withdrawnAt||'')){withdrawn.delete(id(t));return true;}
   return false;
  });
  const tournaments=mergeFitpProfileHistory(prior.tournaments,latest,today).filter(t=>!withdrawn.has(id(t)));
  if(next&&withdrawn.size)next.withdrawnTournaments=[...withdrawn.values()];
  if(next)next.tournaments=tournaments;
  else if(tournaments.length||withdrawn.size){
   const recovered={circuit:'fitp',sourcePlayerId:row.source_player_id,displayName:row.display_name,normalizedName:row.normalized_name,tournaments,...(withdrawn.size?{withdrawnTournaments:[...withdrawn.values()]}:{})};
   incoming.push(recovered);byId.set(row.source_player_id,recovered);
  }
  hydrated.push({...row,payload:text});
 }
 return hydrated;
}

export async function restoreFitpHistoryProfile({card,name,historical=[],current,archive,write,readback,today,currentChecks={}}){
 const text=current?await readOpponentProfilePayload(current,{archive}):null;
 const prior=text?JSON.parse(text):{circuit:'fitp',sourcePlayerId:card,displayName:name,normalizedName:String(name).toLowerCase(),tournaments:[]};
 if(prior.circuit!=='fitp'||String(prior.sourcePlayerId)!==card)throw Error('fitp_history_current_identity');
 const oldIds=new Set((prior.tournaments||[]).map(id));
 const withdrawn=new Map((prior.withdrawnTournaments||[]).map(t=>[id(t),t]));
 const active=[];
 for(const t of prior.tournaments||[]){
  const check=currentChecks[id(t)];
  if(check?.status==='verified'&&check.checkedCards?.includes(card)){
   if(!check.presentCards.includes(card)&&!(t.drawConfirmed===true||/official_draw|draw_confirmed/i.test(t.entryStatus||''))){withdrawn.set(id(t),{...t,status:'withdrawn',entryStatus:'withdrawn',withdrawnAt:check.checkedAt,sourceUrl:check.sourceUrl});continue;}
   withdrawn.delete(id(t));
  }
  active.push(t);
 }
 for(const check of Object.values(currentChecks)){
  if(check.status!=='verified'||!check.checkedCards?.includes(card)||!check.presentCards?.includes(card)||!check.registration)continue;
  withdrawn.delete(id(check.registration));
  if(!active.some(t=>id(t)===id(check.registration)))active.push(check.registration);
 }
 const tournaments=mergeFitpProfileHistory([...historical,...withdrawn.values()],active,today).filter(t=>!withdrawn.has(id(t)));
 const withdrawals=[...withdrawn.values()];
 const additions=tournaments.filter(t=>!oldIds.has(id(t)));
 if(additions.length||JSON.stringify(withdrawals)!==JSON.stringify(prior.withdrawnTournaments||[])){
  const {withdrawnTournaments:_oldWithdrawals,...kept}=prior;
  const row={circuit:'fitp',source_player_id:card,normalized_name:current?.normalized_name||prior.normalizedName,display_name:current?.display_name||prior.displayName,payload:JSON.stringify({...kept,tournaments,...(withdrawals.length?{withdrawnTournaments:withdrawals}:{})}),updated_at:new Date().toISOString()};
  const proof=await archiveOpponentProfile({archive,row});
  const sha=createHash('sha256').update(profileSourceText(row)).digest('hex');
  const ref=profileReference(row,sha,proof.bytes);
  await write({...row,payload:ref},current?.payload||'');
  const saved=await readback();
  if(!saved||saved.payload!==ref)throw Error('fitp_history_concurrent_update_not_overwritten');
  const checked=JSON.parse(await readOpponentProfilePayload(saved,{archive,requireR2:true}));
  const ids=new Set(checked.tournaments.map(id));
  if(additions.some(t=>!ids.has(id(t))))throw Error('fitp_history_readback_missing');
 }
 return {tournaments,additions,withdrawals,previous:(prior.tournaments||[]).length};
}
