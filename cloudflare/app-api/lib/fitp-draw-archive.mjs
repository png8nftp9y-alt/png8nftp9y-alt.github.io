// Private R2 snapshots of official FITP draw catalogues; no live upstream calls in app requests.
const GUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function fitpDrawArchiveKey(value){
 const id=String(value||'').trim().toUpperCase();
 if(!GUID.test(id)){const error=Error('invalid_fitp_competition_id');error.status=400;throw error;}
 return 'fitp/draw-links/v1/'+id+'.json';
}
export function validateFitpDrawArchive(doc,id){
 fitpDrawArchiveKey(id);id=id.toUpperCase();
 if(doc?.version!==1||doc.circuit!=='fitp'||doc.competitionId!==id||!Number.isFinite(Date.parse(doc.checkedAt))||typeof doc.participantsComplete!=='boolean'||!Array.isArray(doc.draws)||doc.draws.length>256)throw Error('fitp_draw_archive_invalid');
 const keys=new Set();
 for(const row of doc.draws){
  const expected='https://www.fitp.it/Tornei/Areas/Federtennis/Scripts/Puc/Tabellone_v3?tournamentId='+row.tournamentId+'&phaseId='+row.phaseId;
  if(!/^\d+$/.test(row.tournamentId)||!GUID.test(row.phaseId)||row.url!==expected||typeof row.label!=='string'||typeof row.category!=='string'||typeof row.categoryCode!=='string')throw Error('fitp_draw_archive_invalid_row');
  const key=row.tournamentId+'|'+row.phaseId;if(keys.has(key))throw Error('fitp_draw_archive_duplicate');keys.add(key);
  if(row.participantsLoaded===true&&(!Array.isArray(row.participants)||row.participants.length>20000||row.participants.some(p=>typeof p.name!=='string'||typeof p.membershipCard!=='string'||p.membershipCardComparable!==false||typeof p.nameAmbiguous!=='boolean')))throw Error('fitp_draw_archive_invalid_participants');
  if(doc.participantsComplete&&row.participantsLoaded!==true)throw Error('fitp_draw_archive_incomplete');
 }
 return doc;
}
export async function readFitpDrawArchive(archive,competitionId,{withParticipants=false}={}){
 const key=fitpDrawArchiveKey(competitionId),id=String(competitionId).trim().toUpperCase();
 if(!archive?.get)throw Error('fitp_draw_archive_unavailable');
 const object=await archive.get(key);
 if(!object)throw Error('fitp_draw_archive_missing');
 if(object.size>4*1024*1024)throw Error('fitp_draw_archive_too_large');
 const doc=validateFitpDrawArchive(await object.json(),id);
 return{competitionId:id,checkedAt:doc.checkedAt,participantsComplete:withParticipants&&doc.participantsComplete,draws:doc.draws.map(row=>{
  if(withParticipants)return row;
  const {participants,participantsLoaded,...rest}=row;return rest;
 })};
}
// Retain verified evidence for an unchanged native phase when only that phase fails.
export function mergeFitpDrawArchive(current,previous){
 const old=new Map((previous?.draws||[]).map(r=>[r.tournamentId+'|'+r.phaseId,r]));
 return{version:1,circuit:'fitp',...current,draws:current.draws.map(row=>{
  const saved=old.get(row.tournamentId+'|'+row.phaseId);
  return row.participantsLoaded===true||saved?.participantsLoaded!==true?row:{...row,participants:saved.participants,participantsLoaded:true,participantsStale:true};
 })};
}
