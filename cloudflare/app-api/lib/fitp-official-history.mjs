import {validateFitpParticipantResponse,userFitpCancellation} from '../../../src/v3/fitp-history-continuity.mjs';
export function historicalFitpParticipants(draw){
 const declared=draw.NumberOfParticipants;
 if(draw.Participants==null&&(declared===0||declared==='0'))return [];
 if(!Array.isArray(draw.Participants)||Number(declared)>draw.Participants.length)throw Error('fitp_official_history_participants_not_available');
 return draw.Participants;
}
export function completeHistoricalFitpLists(detail){
 return Array.isArray(detail.Tournaments)&&detail.Tournaments.length>0&&detail.Tournaments.every(draw=>{
  const rows=historicalFitpParticipants(draw),n=Number(draw.NumberOfParticipants);
  if(draw.NumberOfParticipants==null||!Number.isFinite(n))return false;
  return rows.length===n||(/doppio|double/i.test(draw.TournamentDescription||draw.Description||'')&&rows.length===2*n);
 });
}
export function migrateHistoricalFitpChecks(state){
 if(state.participantParserVersion===2)return 0;
 let reset=0;
 for(const [id,check]of Object.entries(state.officialChecks||{}))if(check.status==='unresolved'&&['fitp_official_history_participants_not_available','fitp_participant_response_invalid'].includes(check.reason)){delete state.officialChecks[id];reset++;}
 state.participantParserVersion=2;return reset;
}
export function historicalFitpAuditTargets(catalogue,today,priority=new Set()){
 if(catalogue.coverageFrom!=='2025-12-18'||!Array.isArray(catalogue.tournaments)||!/^\d{4}-\d{2}-\d{2}$/.test(today))throw Error('fitp_history_catalogue_unverified');
 return catalogue.tournaments.filter(t=>/^\d{4}-\d{2}-\d{2}$/.test(t.endDate||'')&&t.endDate<today&&t.endDate>='2025-12-18'&&!/A SQUADRE|TEAM CHAMPIONSHIP/i.test(t.tournamentName||t.name||''))
  .sort((a,b)=>Number(priority.has(String(b.competitionId).toUpperCase()))-Number(priority.has(String(a.competitionId).toUpperCase()))||String(a.endDate).localeCompare(String(b.endDate)));
}
// Registration evidence is linked only by the actual membership card, never
// by a similar name or a draw-local number in a different identity namespace.
export function officialFitpHistoricalPresences(detail,competitionId,cards,checkedAt){
 validateFitpParticipantResponse(detail,competitionId);
 const startDate=String(detail.From||'').slice(0,10),endDate=String(detail.To||'').slice(0,10),today=checkedAt.slice(0,10);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(startDate)||!/^\d{4}-\d{2}-\d{2}$/.test(endDate)||startDate>today||endDate<'2025-12-18')throw Error('fitp_official_history_date');
 if(userFitpCancellation({competitionId})||/annullat|cancelled|canceled/i.test(String(detail.Status||'')))return [];
 const found=new Map();
 for(const draw of detail.Tournaments){
  for(const person of historicalFitpParticipants(draw)){
   const card=String(person.MembershipCard||person.Tessera||'').replace(/\D/g,'');
   if(!cards.has(card))continue;
   const row=found.get(card)||{card,tournament:{competitionId,name:detail.Description||'Torneo FITP',location:[detail.Municipality,detail.Province].filter(Boolean).join(' '),venueName:detail.TennisClub||'',address:detail.Address||'',startDate,endDate,entryStatus:'iscritto',sourceUrl:'https://www.fitp.it/Tornei/Dettaglio-Competizione?competitionId='+encodeURIComponent(competitionId),confirmationSource:'official_puc_detail_membership_card',participantSnapshotAt:checkedAt,draws:[]}};
   const category=draw.TournamentDescription||draw.Description||'';
   if(category&&!row.tournament.draws.includes(category))row.tournament.draws.push(category);
   found.set(card,row);
  }
 }
 return [...found.values()];
}
