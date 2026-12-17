// Mirrors FITP's published puc-sgat-competition_v1.17.js success handler:
// null or an empty result displays "Il dettaglio della competizione non e'
// al momento disponibile". It means unavailable now, NOT cancelled/deleted.
export const FITP_DETAIL_UNAVAILABLE_MESSAGE="Il dettaglio della competizione non e' al momento disponibile";
export const fitpSourceAbsent = error => [404,410].includes(error?.status);
export function requireAvailableFitpDetail(detail){
 if(detail==null||(Array.isArray(detail)&&detail.length===0)){
  throw Object.assign(Error('fitp_detail_currently_unavailable'),{code:'FITP_DETAIL_CURRENTLY_UNAVAILABLE',officialMessage:FITP_DETAIL_UNAVAILABLE_MESSAGE});
 }
 return detail;
}
export async function fitpParticipantFailure(error,competitionId){
 if(error?.code!=='FITP_DETAIL_CURRENTLY_UNAVAILABLE'&&!fitpSourceAbsent(error))return null;
 return {
  sourceUrl:'https://www.fitp.it/Tornei/Dettaglio-Competizione?competitionId='+encodeURIComponent(competitionId),
  reason:error.code==='FITP_DETAIL_CURRENTLY_UNAVAILABLE'?'official_detail_currently_unavailable':'official_http_absence',
  ...(error.officialMessage?{officialMessage:error.officialMessage}:{}),
  ...(error.status?{httpStatus:error.status}:{})
 };
}
