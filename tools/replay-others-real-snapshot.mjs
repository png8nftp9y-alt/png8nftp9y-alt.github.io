// D1_READ_ONLY: guarded
import {readObservedEuropeEvidence} from './lib/europe-draw-evidence.mjs';
import {readOnlyReplayDb} from './read-only-replay-db.mjs';
import {readOnlyReplayArchive} from './read-only-replay-archive.mjs';
import worker from '../cloudflare/app-api/src/index.js';
import fs from 'node:fs/promises';
const replayGroup=process.env.COURTWATCH_REPLAY_GROUP||'others';
if(!['main','others'].includes(replayGroup))throw Error('invalid_replay_group');
const snapshotPath=process.env.COURTWATCH_OTHERS_SNAPSHOT_PATH||'/tmp/courtwatch-others-snapshot.json';
await fs.rm(snapshotPath,{force:true});
const source=await fs.readFile('cloudflare/app-api/src/index.js','utf8');
const email=source.match(/email:\s*['"]([^'"]+)['"]/)[1];
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
const base='https://api.cloudflare.com/client/v4/accounts/'+account+'/d1/database';
const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
const clean=s=>String(s).replace(/[\w.+-]+@[\w.-]+/g,'[email]').replace(/\b\d{8,}\b/g,'[id]').slice(0,600);
async function cf(url,init={}){const r=await fetch(url,{...init,headers,signal:AbortSignal.timeout(30000)}),b=await r.json();if(!r.ok||b.success===false)throw Error(clean(JSON.stringify(b.errors||b)));return b.result}
const list=await cf(base+'?name=courtwatch-app&per_page=100'),db=(Array.isArray(list)?list:[]).find(x=>x.name==='courtwatch-app');if(!db)throw Error('existing_database_not_found');
let nextRankingRead=0;
const DB=readOnlyReplayDb(async(sql,params)=>{
 if(/tennis_europe_ranking_history/i.test(sql)){
  const wait=nextRankingRead-Date.now();
  if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));
  nextRankingRead=Date.now()+1200;
 }
 const result=(await cf(base+'/'+(db.uuid||db.id)+'/query',{method:'POST',body:JSON.stringify({sql,params})}))[0];
 if(result.success===false)throw Error(clean(result.error));return result;
},{limit:1,log:row=>console.log(JSON.stringify(row))});
const start=Date.now();let result;try{const response=await worker.fetch(new Request('https://local.invalid/app/api/app-snapshot',{headers:{'Cf-Access-Authenticated-User-Email':email,'X-CourtWatch-Group':replayGroup}}),{DB,ARCHIVE:readOnlyReplayArchive({log:row=>console.log('REPLAY_R2_PROGRESS='+JSON.stringify(row))})},{});const body=await response.json();if(DB.failure)throw DB.failure;if(response.status===200&&(body.group!==replayGroup||!Array.isArray(body.players)||!Array.isArray(body.tournaments)||!Array.isArray(body.matches)))throw Error('snapshot_contract_incomplete');if(response.status===200&&process.env.COURTWATCH_AUDIT_EUROPE==='1')body.europeDrawEvidence=await readObservedEuropeEvidence(DB,body.players);if(response.status===200)await fs.writeFile(snapshotPath,JSON.stringify(body));result={status:response.status,ms:Date.now()-start,queries:DB.queries,players:body.players?.length,tournaments:body.tournaments?.length,matches:body.matches?.length,error:body.error||''};}catch(e){result={status:'diagnostic_failed',ms:Date.now()-start,queries:DB.queries,error:clean(e.message)}}
if(result.status===200){
 const snapshot=JSON.parse(await fs.readFile(snapshotPath,'utf8'));
 const fitp=snapshot.tournaments.filter(t=>String(t.circuit||t.sourceId||'').toLowerCase()==='fitp');
 const registrations=fitp.flatMap(t=>{
  const dates=[...(t.subscriptionRegistrations||[]).map(r=>({date:r.subscriptionDate,category:r.category})),...(t.subscriptionDates||[]).map(date=>({date}))];
  return dates.filter(r=>/^\d{4}-\d{2}-\d{2}/.test(String(r.date||''))).map(r=>({playerId:t.playerId,player:snapshot.players.find(p=>p.id===t.playerId)?.name||t.playerName,competitionId:t.competitionId,tournament:t.name||t.tournamentName,subscriptionDate:r.date,category:r.category||'',firstConfirmedAt:t.firstConfirmedAt||t.firstSeen||'',sourceUrl:t.sourceUrl||''}));
 });
 const unique=[...new Map(registrations.map(r=>[[r.playerId,r.competitionId,r.subscriptionDate,r.category].join('|'),r])).values()].sort((a,b)=>String(b.subscriptionDate).localeCompare(String(a.subscriptionDate)));
 console.log('FITP_LATEST_REGISTRATIONS='+JSON.stringify({group:replayGroup,players:snapshot.players.length,fitpTournamentRows:fitp.length,datedRegistrations:unique.length,latest:unique.slice(0,10)}));
 const detected=fitp.filter(t=>t.firstConfirmedAt||t.firstSeen).sort((a,b)=>String(b.firstConfirmedAt||b.firstSeen).localeCompare(String(a.firstConfirmedAt||a.firstSeen))).slice(0,5).map(t=>({playerId:t.playerId,player:snapshot.players.find(p=>p.id===t.playerId)?.name||t.playerName,tournament:t.name||t.tournamentName,firstConfirmedAt:t.firstConfirmedAt||t.firstSeen,subscriptionDates:t.subscriptionDates||[]}));
 console.log('FITP_LATEST_FIRST_CONFIRMATIONS='+JSON.stringify({group:replayGroup,latest:detected}));

 for(const player of snapshot.players.filter(p=>/\bsesti\b/i.test(p.name||''))){
  const groups=new Map();
  for(const match of snapshot.matches.filter(m=>m.playerId===player.id&&m.circuit==='tennis-europe')){
   const key=match.competitionId||match.tournamentName,rows=groups.get(key)||[];rows.push(match);groups.set(key,rows);
  }
  for(const [competitionId,matches] of groups)console.log('SESTI_RANKING_EVIDENCE='+JSON.stringify({group:replayGroup,competitionId,tournament:matches[0].tournamentName,events:[...new Set(matches.map(m=>m.event||m.draw))],matches:matches.length,ownRankings:matches.filter(m=>Number(m.playerTeRanking)>0).length,partnerRankings:matches.flatMap(m=>m.partnerTeRankings||[]).filter(r=>Number(r)>0).length,opponentRankings:matches.flatMap(m=>m.opponentTeRankings||[]).filter(r=>Number(r)>0).length,dates:[...new Set(matches.flatMap(m=>[m.playerTeRankingDate,...(m.partnerTeRankingDates||[]),...(m.opponentTeRankingDates||[])]).filter(Boolean))]}));
 }
}
console.log('OTHERS_READ_ONLY_RESULT='+JSON.stringify(result));
if(result.status!==200)process.exitCode=1;
