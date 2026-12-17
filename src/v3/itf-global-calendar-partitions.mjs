import {createHash} from 'node:crypto';
export function partitionGlobalItfCalendar(doc,{region,regionFor,regions,coverageFrom,coverageUntil}){
 if(!regions.includes(region))throw Error('itf_global_partition_unknown_region');
 if(doc?.version!==1||doc.shard!=='global'||doc.status!=='itf_tournament_global_calendar_complete'||!Array.isArray(doc.errors)||doc.errors.length||doc.globalCalendar?.allNations!==true||!Array.isArray(doc.tournaments)||!Number.isSafeInteger(doc.globalCalendar.totalItems)||doc.globalCalendar.totalItems<0||doc.globalCalendar.totalItems!==doc.globalCalendar.receivedItems||doc.globalCalendar.totalItems!==doc.tournaments.length||doc.tournamentsFound!==doc.tournaments.length)throw Error('itf_global_calendar_not_complete');
 if(doc.coverageFrom!==coverageFrom||doc.coverageUntil!==coverageUntil)throw Error('itf_global_calendar_wrong_window');
 const ids=new Set();for(const t of doc.tournaments){
  if(!t.competitionId||ids.has(t.competitionId)||t.region!==regionFor(t.hostNationCode)||!regions.includes(t.region)||!t.startDate||!t.endDate||t.startDate>t.endDate||t.endDate<coverageFrom||t.startDate>coverageUntil)throw Error('itf_global_calendar_invalid_record');
  ids.add(t.competitionId);
 }
 const tournaments=doc.tournaments.filter(t=>t.region===region);
 return {...doc,shard:region,status:'itf_tournament_region_shard_complete',sourceCalendarSha256:createHash('sha256').update(JSON.stringify(doc)).digest('hex'),partitionedLocally:true,tournamentsFound:tournaments.length,tournaments};
}
