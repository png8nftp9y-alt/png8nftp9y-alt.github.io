import {clubProvince} from './club-provinces.mjs';
import {displayPlayerClub,playerSourceMetadata} from './personal-player-metadata.mjs';
import {playerCircuitIdentities} from './player-circuit-profiles.mjs';
import {fitpClubLocation} from './fitp-club-location.mjs';
export const FITP_METADATA_EPOCH=Date.UTC(2026,9,18);
export function fitpCycle(now=Date.now()){
 const n=Math.floor((Number(now)-FITP_METADATA_EPOCH)/1814400000);
 return new Date(FITP_METADATA_EPOCH+n*1814400000).toISOString().slice(0,10);
}
export function fitpScheduledDay(now=Date.now()){
 return new Date(Number(now)).toISOString().slice(0,10)===fitpCycle(now);
}
export function parseFitpSheet(data,card){
 if(!/^\d{6,12}$/.test(String(card)))throw Error('fitp_invalid_card');
 const p=data?.player;if(!p||typeof p!=='object'||Array.isArray(p))throw Error('fitp_profile_missing');
 const returned=String(p.MembershipCard||p.membershipCard||'');
 // The public FITP response masks the card; validate its suffix when present.
 if(returned&&(/^\d+$/.test(returned)?returned!==String(card):/[0-9]+$/.test(returned)&&!String(card).endsWith(returned.match(/[0-9]+$/)[0])))throw Error('fitp_profile_identity_mismatch');
 const rawClub=p.tennis_club_name||p.TennisClubName||p.club;
 const club=typeof rawClub==='string'?displayPlayerClub(rawClub):'';
 const raw=p.Ranking||p.ranking||p.classification||p.classifica;
 const ranking=typeof raw==='string'?raw.replace(/\s+/g,'').replace(/^([1-4])NC$/i,'$1.NC').toUpperCase():'';
 return{membership_card:String(card),club,ranking:/^(?:1\.(?:[1-9][0-9]*|NC)|[2-4]\.(?:[1-9]|NC)|NC)$/.test(ranking)?ranking:''};
}
function fitpResponseDetails(response,stage,data){
 const kind=value=>value===undefined?'unread':value===null?'null':Array.isArray(value)?'array':typeof value;
 const mime=String(response?.headers?.get?.('content-type')||'').split(';')[0].trim().toLowerCase();
 const contentType=/^(?:application|text)\/(?:json|html|plain|problem\+json)$/.test(mime)?mime:mime?'other':'unknown';
 return {stage,httpStatus:Number.isInteger(response?.status)?response.status:null,contentType,bodyKind:kind(data),playerKind:kind(data&&typeof data==='object'&&!Array.isArray(data)?data.player:undefined),...(Array.isArray(data)?{arrayLength:data.length}:{})};
}
export async function fetchFitpSheet(card,fetcher=fetch){
 let response;
 try{response=await fetcher('https://dp-fit-prod-function.azurewebsites.net/api/v6/player/sheet/simple',{
  method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json',Origin:'https://www.fitp.it',Referer:'https://www.fitp.it/Pagina-Giocatore/'},
  body:JSON.stringify({cardNumber:btoa(String(card))}),signal:AbortSignal.timeout(10000)
 });}catch(error){error.fitpResponse=fitpResponseDetails(null,'request');throw error;}
 if(response.status===404)return{membership_card:String(card),club:'',ranking:'',availability:'not_found'};
 if(!response.ok)throw Object.assign(Error('fitp_profile_http_'+response.status),{fitpResponse:fitpResponseDetails(response,'http')});
 let data;
 try{data=await response.json();}catch(error){
  const aborted=error?.name==='TimeoutError'||error?.name==='AbortError';
  throw Object.assign(aborted?error:Error('fitp_profile_invalid_response'),{fitpResponse:fitpResponseDetails(response,aborted?'body_timeout':'json_parse')});
 }
 try{
  // FITP also returns the valid JSON value "" when no profile is available.
  // Keep this distinct from malformed bodies, null, arrays and nonempty strings.
  if(data==='')throw Error('fitp_profile_missing');
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('fitp_profile_invalid_response');
  return parseFitpSheet(data,card);
 }catch(error){error.fitpResponse=fitpResponseDetails(response,'profile_parse',data);throw error;}
}
export async function fitpMetadataRows(db,players){
 const ids=new Map(players.map(p=>[p,playerCircuitIdentities(p).find(i=>i.circuit==='fitp')?.profileId]));
 const cards=[...new Set([...ids.values()].filter(Boolean))];if(!cards.length)return new Map();
 const found=new Map();
 try{for(let i=0;i<cards.length;i+=100){
  const rows=(await db.prepare(`SELECT cards.value AS membership_card,m.club,m.ranking,m.updated_at,coalesce(json_extract(o.payload,'$.club'),json_extract(o.payload,'$.tennis_club_name'),json_extract(o.payload,'$.TennisClubName'),json_extract(o.payload,'$.raw.tennis_club_name'),json_extract(o.payload,'$.raw.TennisClubName')) AS observed_club,coalesce(json_extract(o.payload,'$.birthYear'),json_extract(o.payload,'$.raw.BirthYear'),substr(json_extract(o.payload,'$.raw.BirthDate'),1,4)) AS observed_year,json_extract(o.payload,'$.fitpAgeCategory') AS observed_age,json_extract(o.payload,'$.fitpAgeCategoryYear') AS observed_age_year,json_extract(o.payload,'$.ranking') AS observed_ranking,o.last_observed_at AS observed_at,json_extract(o.payload,'$.fitpEntryRanking') AS entry_ranking FROM json_each(?) AS cards LEFT JOIN fitp_player_metadata m ON m.membership_card=cards.value LEFT JOIN observed_players o ON o.source_key='fitp|id:'||cards.value`).bind(JSON.stringify(cards.slice(i,i+100))).all()).results||[];
  for(const row of rows)found.set(row.membership_card,row);
 }}catch(error){if(/no such table: (?:main\.)?fitp_player_metadata/i.test(error.message))return found;throw error;}
 return found;
}
export async function enrichFitpMetadata(db,players,prepared){
 const ids=new Map(players.map(p=>[p,playerCircuitIdentities(p).find(i=>i.circuit==='fitp')?.profileId]));
 const found=prepared??await fitpMetadataRows(db,players);
 for(const p of players){const m=found.get(ids.get(p));if(!m)continue;
  if(m.club)p.club=m.club;
  else if(!p.club&&typeof m.observed_club==='string')p.club=displayPlayerClub(m.observed_club);
  if(!p.club&&typeof p.raw?.TennisClubName==='string')p.club=displayPlayerClub(p.raw.TennisClubName);
  if(!p.club&&typeof p.raw?.tennis_club_name==='string')p.club=displayPlayerClub(p.raw.tennis_club_name);
  if(!p.birthYear&&!p.birthDate&&!p.dateOfBirth&&p.birthYearStatus!=='conflict'){
   const years=new Set([playerSourceMetadata(p).birthYear,playerSourceMetadata({birthYear:m.observed_year}).birthYear].filter(Boolean));
   if(years.size===1)p.birthYear=[...years][0];
  }
  if(!p.fitpAgeCategory&&Number(m.observed_age_year)===new Date().getUTCFullYear()&&typeof m.observed_age==='string'){
   p.fitpAgeCategory=m.observed_age;p.fitpAgeCategoryYear=Number(m.observed_age_year);
  }
  if(m.ranking){p.fitpRanking=m.ranking;p.ranking=m.ranking;}
  const entry=typeof m.entry_ranking==='string'?JSON.parse(m.entry_ranking):m.entry_ranking;
  const latest=entry||p.fitpEntryRanking;
  if(latest?.ranking){p.fitpEntryRanking=latest;p.fitpRanking=latest.ranking;p.ranking=latest.ranking;}
  if(!p.fitpRanking&&!p.ranking&&typeof m.observed_ranking==='string'){
   const archived=m.observed_ranking.replace(/\s+/g,'').toUpperCase();
   if(/^(?:1\.(?:[1-9][0-9]*|NC)|[2-4]\.(?:[1-9]|NC)|NC)$/.test(archived)){
    p.fitpRanking=archived;p.ranking=archived;
    p.fitpRankingSource='observed';p.fitpRankingObservedAt=m.observed_at||null;
   }
  }
  p.fitpMetadataUpdatedAt=m.updated_at;
 }
 for(const p of players){
  delete p.fitpClubCity;delete p.fitpClubRegion;delete p.fitpClubProvince;
  if(!ids.get(p))continue;
  const place=fitpClubLocation(p.club);
  if(place){p.fitpClubCity=place.city;p.fitpClubRegion=place.region;p.fitpClubProvince=clubProvince(place.city,place.region);}
 }
 return players;
}
