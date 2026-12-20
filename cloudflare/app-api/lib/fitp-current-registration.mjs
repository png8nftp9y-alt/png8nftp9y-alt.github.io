import {validateFitpParticipantResponse} from '../../../src/v3/fitp-history-continuity.mjs';
export function verifiedFitpCurrentRegistration(detail,competitionId,cards,checkedAt){
 validateFitpParticipantResponse(detail,competitionId);
 const today=checkedAt.slice(0,10),endDate=String(detail.To||'').slice(0,10);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(endDate)||endDate<today||!detail.Tournaments.length)throw Error('fitp_current_scope_invalid');
 const present=new Set();
 for(const draw of detail.Tournaments){
  if(!Array.isArray(draw.Participants)||Number(draw.NumberOfParticipants)>draw.Participants.length)throw Error('fitp_current_lists_incomplete');
  for(const p of draw.Participants){const card=String(p.MembershipCard||'').replace(/\D/g,'');if(cards.has(card))present.add(card);}
 }
 const sourceUrl='https://www.fitp.it/Tornei/Dettaglio-Competizione?competitionId='+encodeURIComponent(competitionId);
 return {status:'verified',competitionId,checkedAt,checkedCards:[...cards],presentCards:[...present],sourceUrl,registration:{competitionId,name:detail.Description||'Torneo FITP',startDate:String(detail.From||'').slice(0,10),endDate,entryStatus:'iscritto',sourceUrl}};
}
