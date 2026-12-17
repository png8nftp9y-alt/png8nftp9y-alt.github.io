import data from './tournament-time-zone-data.mjs';
import {agendaSourceDate,agendaLocalMinutes,agendaMinutesClock,agendaTimingInput} from '../../../src/v3/agenda-time.mjs';
export const zoneNormalize=value=>String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
const formatters=new Map();
function parts(ms,zone){let f=formatters.get(zone);if(!f){f=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});formatters.set(zone,f);}return Object.fromEntries(f.formatToParts(new Date(ms)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));}
function stamp(p){return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute);}
export function sourceLocalInstant(date,minutes,zone){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(minutes)||minutes<0||minutes>=1440)return null;
 const midnight=Date.parse(date+'T00:00:00Z');if(!Number.isFinite(midnight)||new Date(midnight).toISOString().slice(0,10)!==date)return null;
 const wall=midnight+minutes*60000,offsets=new Set();
 try{for(const shift of [-36,0,36]){const t=wall+shift*3600000;offsets.add(stamp(parts(t,zone))-t);}}catch{return null;}
 const matches=[...offsets].map(offset=>wall-offset).filter(t=>stamp(parts(t,zone))===wall);
 return matches.length===1?matches[0]:null; // reject a DST gap or ambiguous fold
}
const aliases={...data.aliases};for(const [k,v]of Object.entries(data.aliases))aliases[k.replaceAll(' ','')]=v;
const adminNames={};for(const [key,names]of Object.entries(data.admins))for(const name of names)adminNames[key.split('.')[0]+'|'+name]=key.split('.')[1];
function sourceStrings(t){return ['city','location','venue','venueName','address','name','tournamentName','state','stateCode','country','hostNation'].map(k=>String(t[k]||'')).filter(Boolean);}
function country(t){
 for(const v of [t.countryCode,t.hostNationCode,t.nationCode,t.country,t.hostNation])if(aliases[zoneNormalize(v)])return aliases[zoneNormalize(v)];
 const comp=String(t.competitionId||'').match(/^J-[^-]+-([A-Z]{3})-/i);if(comp&&aliases[zoneNormalize(comp[1])])return aliases[zoneNormalize(comp[1])];
 try{const c=new URL(t.sourceUrl).pathname.match(/\/tournament\/[^/]+\/([a-z]{3})\//i)?.[1];if(c&&aliases[zoneNormalize(c)])return aliases[zoneNormalize(c)];}catch{}
 for(const text of sourceStrings(t))for(const piece of text.split(',').reverse()){const n=zoneNormalize(piece);if(aliases[n])return aliases[n];}
 return '';
}
function ngrams(value){const words=zoneNormalize(value).split(' '),out=[];for(let size=Math.min(words.length,6);size>0;size--)for(let i=0;i+size<=words.length;i++)out.push(words.slice(i,i+size).join(' '));return out;}
export function tournamentZoneChoices(t){
 const explicit=t.timeZone||t.timezone||t.ianaTimeZone;if(explicit){try{parts(Date.now(),explicit);return {zones:[explicit],status:'official_zone'};}catch{return {zones:[],status:'invalid_official_zone'};}}
 const cc=country(t),countryZones=(data.countries[cc]||[]).map(i=>data.zones[i]);if(!cc||!countryZones.length)return {zones:[],status:'country_missing'};
 if(countryZones.length===1)return {zones:countryZones,status:'country_single_zone',country:cc};
 const strings=sourceStrings(t),regions=new Set(),hits=[];
 for(const text of strings)for(const n of ngrams(text)){if(adminNames[cc+'|'+n])regions.add(adminNames[cc+'|'+n]);}
 if(t.stateCode)regions.add(String(t.stateCode).toUpperCase());
 if(cc==='US')for(const s of strings)for(const match of s.matchAll(/,\s*([A-Z]{2})(?:\s+\d{5})?\b/g))regions.add(match[1]);
 for(const text of [t.city,...String(t.location||'').split(',')].filter(Boolean)){const key=zoneNormalize(text),rows=data.cities[cc+'|'+key];if(rows)hits.push({key,rows,exact:true});}
 if(!hits.length)for(const text of strings)for(const key of ngrams(text)){const rows=data.cities[cc+'|'+key];if(rows)hits.push({key,rows});}
 const width=Math.max(0,...hits.map(h=>h.key.length));let rows=hits.filter(h=>h.exact||h.key.length===width).flatMap(h=>h.rows);
 if(regions.size){const scoped=rows.filter(r=>regions.has(r[1]));if(scoped.length)rows=scoped;}
 if(!rows.length&&regions.size)rows=[...regions].flatMap(region=>(data.adminZones?.[cc+'.'+region]||[]).map(z=>[z,region]));
 const zones=[...new Set(rows.map(r=>data.zones[r[0]]))];
 return {zones:zones.length?zones:countryZones,status:zones.length===1?'geonames_city':zones.length?'ambiguous_city':'country_zone_candidates',country:cc};
}
export function annotateAgendaTimeZones(tournaments,matches){
 const map=new Map(),choices=new Map(),instants=new Map();
 for(const t of tournaments){const key=(t.circuit||'')+'|'+String(t.competitionId||'').toUpperCase(),choice=tournamentZoneChoices(t);map.set(key,t);choices.set(key,choice);if(choice.zones.length===1){t.timeZone=choice.zones[0];t.timeZoneSource=choice.status;}}
 for(const m of matches){
  if(m.manualEvent||!['itf','tennis-europe'].includes(m.circuit))continue;
  const date=agendaSourceDate(m.date),minutes=agendaLocalMinutes(m),key=m.circuit+'|'+String(m.competitionId||'').toUpperCase();
  const choice=choices.get(key)||tournamentZoneChoices({...m,...m.tournament}),zones=choice.zones;
  Object.assign(m,{agendaTimeAnnotated:true,agendaTimingKey:agendaTimingInput(m),italianDate:'',italianTime:'',italianTimeDifferent:false,agendaTimeZone:'',agendaTimeStatus:choice.status});
  if(!Number.isFinite(minutes)||!zones.length)continue;
  const stamps=zones.map(zone=>{const k=zone+'|'+date+'|'+minutes;if(!instants.has(k))instants.set(k,sourceLocalInstant(date,minutes,zone));return instants.get(k);});
  if(stamps.some(s=>s===null)||new Set(stamps).size!==1){m.agendaTimeStatus='unresolved_local_zone_or_dst';continue;}
  const p=parts(stamps[0],'Europe/Rome'),day=`${p.year}-${p.month}-${p.day}`,time=`${p.hour}:${p.minute}`;
  Object.assign(m,{italianDate:day,italianTime:time,italianTimeDifferent:day!==date||time!==agendaMinutesClock(minutes),agendaTimeZone:zones[0],agendaTimeStatus:zones.length>1?'country_equivalent_at_match_time':choice.status});
 }
 return matches;
}
