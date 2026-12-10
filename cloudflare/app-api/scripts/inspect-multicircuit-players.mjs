import {openReadOnlyD1} from '../lib/read-only-d1-client.mjs';
// Read-only production diagnosis including verification after the current-ranking category fix.
import worker from '../src/index.js';
import {privateR2Client} from '../lib/private-r2-client.mjs';
const privateArchive=privateR2Client();
const ARCHIVE=Object.freeze({get:key=>privateArchive.get(key)});
// D1_READ_ONLY: guarded
const {query,db:DB}=await openReadOnlyD1();
const parse=v=>{try{return JSON.parse(v||'{}')}catch{return {}}};
const circuitCounts=rows=>Object.fromEntries(['fitp','tennis-europe','itf'].map(c=>[c,rows.filter(t=>t.circuit===c).length]));
async function api(path){const r=await worker.fetch(new Request('https://diagnostic.invalid/app/api/'+path,{headers:{'Cf-Access-Authenticated-User-Email':'federico181099@gmail.com'}}),{DB,ARCHIVE});if(!r.ok)throw Error('diagnostic_api_failed:'+r.status);return r.json();}
const snapshot=await api('app-snapshot'),report=[];
for(const surname of ['Pizzi','Arginelli']){
 const search=await api('player-search?q='+surname);
 for(const person of search.results||[]){
  if(!person.name?.toUpperCase().split(/\s+/).includes(surname.toUpperCase()))continue;
  const identity=person.sourceKey||person.identity||person.courtwatchId,opponent=await api('opponent-profile?name='+encodeURIComponent(person.name)+'&profileId='+encodeURIComponent(identity));
  const own=snapshot.players.filter(p=>p.id===person.courtwatchId||p.sourceKey===person.sourceKey||p.name?.toUpperCase()===person.name.toUpperCase());
  const variants=[person.name.toLowerCase(),person.name.toLowerCase().split(' ').reverse().join(' ')];
  const entries=(await query('SELECT circuit,source_player_id,normalized_name,payload FROM opponent_entry_profiles WHERE normalized_name IN (?,?)',variants)).map(row=>({...row,tournaments:JSON.parse(row.payload).tournaments?.length||0,tournament_payload:JSON.stringify(JSON.parse(row.payload).tournaments||[])}));
  const links=await query('SELECT circuit,official_id,canonical_id FROM player_circuit_identities WHERE name_key=?',[person.name.toUpperCase().split(' ').sort().join(' ')]);
  const projection=own.map(p=>({sourceCircuit:p.sourceCircuit,hasClub:Boolean(p.club),hasFitpCard:Boolean(p.membershipCard),circuits:p.circuitProfiles?.map(l=>l.circuit)||[],entryCounts:circuitCounts(snapshot.tournaments.filter(t=>t.playerId===p.id)),matchCounts:circuitCounts(snapshot.matches.filter(t=>t.playerId===p.id))}));
  report.push({caseNumber:['Pizzi','Arginelli'].indexOf(surname)+1,searchHasClub:Boolean(person.club),searchCircuits:person.circuitProfiles?.map(l=>l.circuit)||[],canonicalGroupCount:new Set(links.map(l=>l.canonical_id)).size,linkedCircuits:[...new Set(links.map(l=>l.circuit))],jersixIndexed:entries.some(e=>e.circuit==='fitp'&&(parse(e.tournament_payload).some?.(t=>/jersix/i.test(t.name||''))||false)),jersixObserved:own.some(p=>snapshot.tournaments.some(t=>t.playerId===p.id&&t.circuit==='fitp'&&/jersix/i.test(t.name||''))),entryProfiles:entries.map(e=>({circuit:e.circuit,tournaments:e.tournaments,datedTournaments:(parse(e.tournament_payload).filter?.(t=>/^20\d{2}-\d{2}-\d{2}$/.test(t.startDate||''))||[]).length,hasExactNativeLink:links.some(l=>l.circuit===e.circuit&&String(l.official_id).toLowerCase()===String(e.source_player_id).toLowerCase())})),opponent:{circuits:opponent.circuitProfiles?.map(l=>l.circuit)||[],tournamentCounts:circuitCounts(opponent.tournaments)},observed:projection});
 }
}
console.log('MULTICIRCUIT_DIAGNOSIS='+JSON.stringify({checkedAt:new Date().toISOString(),players:report}));

const ghiselli=await api('player-search?q=Ghiselli');
const rankingReport=[];
for(const person of ghiselli.results||[]){
 if(!person.name?.toUpperCase().split(/\s+/).includes('GHISELLI'))continue;
 const own=snapshot.players.filter(p=>(person.courtwatchId&&p.id===person.courtwatchId)||(person.sourceKey&&p.sourceKey===person.sourceKey)||p.name?.toUpperCase()===person.name.toUpperCase());
 if(!own.length)continue;
 for(const player of own){
  const current=await api('player-ranking?playerId='+encodeURIComponent(player.id)+'&name='+encodeURIComponent(player.name));
  const categories=current.rankings||[],u14=categories.filter(r=>/14$/.test(r.category)),u16=categories.filter(r=>/16$/.test(r.category));
  const latest=(rows)=>rows.map(r=>r.ranking_date||'').sort().at(-1)||'';
  rankingReport.push({caseNumber:3,hasKnownBirthYear:Boolean(player.birthYear),olderThanU14:Boolean(player.birthYear&&new Date().getUTCFullYear()-player.birthYear>14),hasU14Ranking:u14.length>0,hasU16Ranking:u16.length>0,u14OlderThanU16:Boolean(u14.length&&u16.length&&latest(u14)<latest(u16)),u14FromPreviousYear:Boolean(u14.length&&latest(u14).slice(0,4)<String(new Date().getUTCFullYear())),preparedHasU14:Boolean(player.tennisEuropeRankings?.u14)});
 }
}
console.log('RANKING_DIAGNOSIS='+JSON.stringify({players:rankingReport}));
