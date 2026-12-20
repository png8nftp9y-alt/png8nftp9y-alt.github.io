import {verifiedFitpCurrentRegistration} from '../lib/fitp-current-registration.mjs';
import {fitpOfficialCliFetch} from '../lib/fitp-official-cli-fetch.mjs';
import {officialFitpHistoricalPresences,historicalFitpAuditTargets,historicalFitpParticipants,completeHistoricalFitpLists,migrateHistoricalFitpChecks} from '../lib/fitp-official-history.mjs';
import {buildIncrementalSyncPlan} from '../lib/d1-incremental-sync.mjs';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {openReadOnlyD1} from '../lib/read-only-d1-client.mjs';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {readOpponentProfilePayload} from '../lib/opponent-profile-r2-reader.mjs';
import {allPersonalMembershipsSql} from '../lib/player-list-group.mjs';
import {hydratePersonalCircuitIdentity} from '../lib/courtwatch-player-additions.mjs';
import {restoreFitpHistoryProfile,mergeFitpRecoveryEvidence} from '../lib/fitp-profile-history.mjs';
// D1_WRITE_POLICY: incremental. Exact native identity, historical additions only;
// immutable R2 readback before compare-and-swap updates; no DELETE statements.
const JOB_STARTED=Date.now();
const CHECKPOINT='fitp/history-recovery/v1/checkpoint.json',TODAY=new Date().toISOString().slice(0,10);
const hash=s=>createHash('sha256').update(s).digest('hex');
const normalized=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const aws=(args)=>JSON.parse(execFileSync('aws',['--endpoint-url',`https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,...args],{encoding:'utf8',maxBuffer:32*1024*1024,timeout:60000}));
const archive=privateR2Client();
const {query,db}=await openReadOnlyD1({hydrateProfiles:false,hydrateMatches:false});
const membership=await query(`SELECT DISTINCT u.courtwatch_id,COALESCE(a.payload,p.payload) AS payload FROM ${allPersonalMembershipsSql} u
 LEFT JOIN user_app_player_additions a ON a.user_id=u.user_id AND a.courtwatch_id=u.courtwatch_id
 LEFT JOIN app_players p ON p.id=u.courtwatch_id`);
const cards=new Map(),unresolved=[];
for(const row of membership){
 const p=await hydratePersonalCircuitIdentity(db,JSON.parse(row.payload||'{}'));
 const card=String(p.membershipCard||'').replace(/\D/g,'');
 if(!/^\d{6,12}$/.test(card)){unresolved.push({playerId:row.courtwatch_id,name:p.name||'',reason:'no_verified_fitp_card'});continue;}
 const selected=cards.get(card)||{card,players:[]};selected.players.push({id:row.courtwatch_id,name:p.name||''});cards.set(card,selected);
}
if(!cards.size)throw Error('fitp_history_no_observed_fitp_identities');
const scopeHash=hash(JSON.stringify([...cards.keys()].sort())),object=await archive.get(CHECKPOINT);
let state=object?await object.json():null;
if(state&&(state.version!==1||typeof state.scopeHash!=='string'||typeof state.listingDone!=='boolean'||!state.histories||typeof state.histories!=='object'))throw Error('fitp_history_checkpoint_invalid');
if(process.env.FITP_HISTORY_APPLY_ONLY==='1'&&(!state||state.scopeHash!==scopeHash))throw Error('fitp_history_scope_changed');
if(!state||state.scopeHash!==scopeHash)state={version:1,scopeHash,startedAt:new Date().toISOString(),cursor:'',listingDone:false,pages:0,versions:0,histories:{}};
function collect(card,tournaments,observedAt='1970-01-01T00:00:00Z'){
 if(!cards.has(card))return;
 state.evidence??={};
 const merged=mergeFitpRecoveryEvidence(state.histories[card]||[],state.evidence[card]||{},tournaments||[],observedAt,TODAY);
 state.histories[card]=merged.tournaments;state.evidence[card]=merged.times;
}
// Promote all previously verified configured-player recovery evidence to the
// same card-keyed history used by both lists; never associate by name alone.
const seed=JSON.parse(await fs.readFile('../../history/fitp-confirmed-history-recovery.json','utf8'));
const configured=JSON.parse(await fs.readFile('../../players.json','utf8')).players||[];
for(const e of seed.entries||[]){
 const configuredCard=String(configured.find(p=>p.id===e.playerId)?.membershipCard||'');
 if(e.membershipCard&&configuredCard&&String(e.membershipCard)!==configuredCard)continue;
 collect(String(e.membershipCard||configuredCard),[{...e,name:e.tournamentName||e.name}],e.participantSnapshotAt||'2026-11-25T00:00:00Z');
}
const nativeEvidence=JSON.parse(await fs.readFile('../../history/fitp-verified-participant-recovery.json','utf8'));
if(nativeEvidence.version!==1||nativeEvidence.source!=='official_puc_detail_membership_card'||!Array.isArray(nativeEvidence.entries))throw Error('fitp_verified_recovery_invalid');
for(const entry of nativeEvidence.entries)collect(String(entry.card),[entry.tournament],nativeEvidence.checkedAt);
const budget=Number(process.env.FITP_HISTORY_MAX_PAGES||100);
if(!Number.isInteger(budget)||budget<1||budget>200)throw Error('fitp_history_invalid_page_budget');
for(let n=0;n<budget&&!state.listingDone&&process.env.FITP_HISTORY_APPLY_ONLY!=='1';n++){
 const args=['s3api','list-objects-v2','--bucket',process.env.R2_BUCKET,'--prefix','opponent-profiles/v1/','--max-keys','1000','--no-paginate','--output','json'];
 if(state.cursor)args.push('--continuation-token',state.cursor);
 const page=aws(args);
 for(const item of page.Contents||[]){
  const m=String(item.Key||'').match(/^opponent-profiles\/v1\/([a-f0-9]{64})\/fitp\/(\d{6,12})\.json$/);
  if(!m||!cards.has(m[2])||Date.parse(item.LastModified)>Date.parse(state.startedAt))continue;
  const stored=await archive.get(item.Key);if(!stored)throw Error('fitp_history_archived_version_missing');
  const envelope=await stored.json();
  const ref=JSON.stringify({$courtwatchProfileR2:1,circuit:'fitp',source_player_id:m[2],sha256:m[1],bytes:envelope.bytes});
  const payload=await readOpponentProfilePayload({circuit:'fitp',source_player_id:m[2],payload:ref},{archive:{get:async key=>key===item.Key?{json:async()=>envelope}:null},requireR2:true});
  const profile=JSON.parse(payload);
  if(profile.circuit!=='fitp'||String(profile.sourcePlayerId)!==m[2])throw Error('fitp_history_archived_identity');
  const provedRow=JSON.parse(gunzipSync(Buffer.from(envelope.encoded,'base64')).toString('utf8'));
  collect(m[2],[...(profile.tournaments||[]),...(profile.withdrawnTournaments||[])],provedRow.updated_at);state.versions++;
 }
 state.pages++;
 if(page.IsTruncated){if(!page.NextContinuationToken||page.NextContinuationToken===state.cursor)throw Error('fitp_history_listing_cursor');state.cursor=page.NextContinuationToken;}
 else {state.listingDone=true;state.cursor='';}
 await archive.put(CHECKPOINT,JSON.stringify(state));
 console.log('FITP_HISTORY_SCAN='+JSON.stringify({pages:state.pages,versions:state.versions,done:state.listingDone}));
}
// Reconcile every observed current/future association against complete live
// lists. Historical archive recovery must never revive a cancelled registration.
const sourceDeadline=Math.min(Date.now()+8*60*1000,JOB_STARTED+22*60*1000);
state.currentChecks??={};state.currentTargets??={};state.currentAuditStartedAt??=new Date().toISOString();
const verifiedCurrent=JSON.parse(await fs.readFile('../../history/fitp-verified-current-registrations.json','utf8'));
if(verifiedCurrent.version!==1||verifiedCurrent.source!=='official_complete_puc_lists'||!Array.isArray(verifiedCurrent.checks))throw Error('fitp_verified_current_invalid');
for(const check of verifiedCurrent.checks){if(check.status!=='verified')throw Error('fitp_verified_current_invalid');const old=state.currentChecks[check.competitionId];if(!old||Date.parse(check.checkedAt)>Date.parse(old.checkedAt))state.currentChecks[check.competitionId]=check;}

if(process.env.FITP_HISTORY_APPLY_ONLY!=='1'){
 const profiles=await query("SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE circuit='fitp' AND source_player_id IN (SELECT value FROM json_each(?))",[JSON.stringify([...cards.keys()])]);
 for(const row of profiles){const data=JSON.parse(await readOpponentProfilePayload(row,{archive}));for(const t of [...(data.tournaments||[]),...(data.withdrawnTournaments||[])]){
  if(/^\d{4}-\d{2}-\d{2}$/.test(t.endDate||'')&&t.endDate>=TODAY&&t.competitionId)state.currentTargets[String(t.competitionId).toUpperCase()]={competitionId:String(t.competitionId).toUpperCase(),startDate:t.startDate||'',endDate:t.endDate};
 }}
 const targets=Object.values(state.currentTargets).filter(t=>t.endDate>=TODAY).sort((a,b)=>(a.startDate>TODAY)-(b.startDate>TODAY)||a.startDate.localeCompare(b.startDate));
 let remaining=48;
 for(const t of targets){
  const old=state.currentChecks[t.competitionId];
  if(old?.status==='verified'&&Date.parse(old.checkedAt)>=Date.parse(state.currentAuditStartedAt)&&[...cards.keys()].every(c=>old.checkedCards.includes(c)))continue;
  if(!remaining--||Date.now()>sourceDeadline)break;
  if(old?.attempts>=3)continue;
  const checkedAt=new Date().toISOString();
  try{
   const response=await fitpOfficialCliFetch()('https://dp-myfit-test-function-v2.azurewebsites.net/api/v3/puc/competizione/dettaglio',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://www.fitp.it',Referer:'https://www.fitp.it/Tornei/Ricerca-tornei'},body:JSON.stringify({competitionUid:t.competitionId}),signal:AbortSignal.timeout(25000)});
   if(!response.ok)throw Error('official_current_http_'+response.status);
   const text=await response.text();if(!text.trim())throw Error('official_current_unavailable');
   state.currentChecks[t.competitionId]=verifiedFitpCurrentRegistration(JSON.parse(text),t.competitionId,new Set(cards.keys()),checkedAt);
  }catch(error){state.currentChecks[t.competitionId]=old?.status==='verified'?{...old,attempts:(old.attempts||0)+1,lastError:String(error.message||error)}:{status:'unresolved',checkedAt,attempts:(old?.attempts||0)+1,reason:String(error.message||error)};}
  await archive.put(CHECKPOINT,JSON.stringify(state));
 }
}
const pendingCurrent=Object.values(state.currentTargets).filter(t=>t.endDate>=TODAY&&!(state.currentChecks[t.competitionId]?.status==='verified'&&[...cards.keys()].every(card=>state.currentChecks[t.competitionId].checkedCards?.includes(card))));
// Exhaustive historical scope: every individual FITP tournament in the
// permanent catalog since 2025-12-18, checked once for ALL observed cards.
const tournamentArchive=JSON.parse(await fs.readFile('../../history/fitp_tournament_archive.json','utf8'));
const priority=new Set((seed.entries||[]).map(e=>String(e.competitionId).toUpperCase()));
const historicalTargets=historicalFitpAuditTargets(tournamentArchive,TODAY,priority);
state.officialChecks??={};
if(process.env.FITP_HISTORY_APPLY_ONLY!=='1')migrateHistoricalFitpChecks(state);
if(process.env.FITP_HISTORY_APPLY_ONLY!=='1'){
 const officialFetch=fitpOfficialCliFetch();
 const queue=historicalTargets.filter(t=>state.officialChecks[String(t.competitionId).toUpperCase()]?.status!=='verified'&&state.officialChecks[String(t.competitionId).toUpperCase()]?.status!=='officially_unavailable'&&(state.officialChecks[String(t.competitionId).toUpperCase()]?.attempts||0)<3).slice(0,240);
 let cursor=0,dirty=0;
 let saving=Promise.resolve();
 const save=()=>{saving=saving.then(()=>archive.put(CHECKPOINT,JSON.stringify(state)));return saving;};
 async function worker(){while(cursor<queue.length&&Date.now()<sourceDeadline){
  const t=queue[cursor++],competitionId=String(t.competitionId).toUpperCase(),officialId=String(t.sourceCompetitionId||t.competitionId).toUpperCase(),old=state.officialChecks[competitionId];
  try{
   state.officialRequests=(state.officialRequests||0)+1;
   const response=await officialFetch('https://dp-myfit-test-function-v2.azurewebsites.net/api/v3/puc/competizione/dettaglio',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://www.fitp.it',Referer:'https://www.fitp.it/Tornei/Ricerca-tornei'},body:JSON.stringify({competitionUid:officialId}),signal:AbortSignal.timeout(25000)});
   if(!response.ok)throw Error('official_http_'+response.status);
   const text=await response.text();if(!text.trim())throw Error('official_detail_unavailable');
   const body=JSON.parse(text);if(body==null||(Array.isArray(body)&&body.length===0))throw Error('official_detail_unavailable');
   if(String(body.CompetitionUid||'').toUpperCase()===officialId&&Object.hasOwn(body,'Tournaments')&&body.Tournaments===null)throw Error('official_detail_unavailable');
   if(Array.isArray(body.Tournaments)&&(!body.Tournaments.length||body.Tournaments.every(t=>Array.isArray(t.Participants)&&t.Participants.length===0&&Number(t.NumberOfParticipants)===0)))throw Error('official_detail_unavailable');
   const checkedAt=new Date().toISOString(),evidence=officialFitpHistoricalPresences(body,officialId,new Set(cards.keys()),checkedAt);
   for(const e of evidence)collect(e.card,[{...e.tournament,competitionId}],checkedAt);
   const completeLists=completeHistoricalFitpLists(body)&&body.Tournaments.reduce((n,t)=>n+historicalFitpParticipants(t).length,0)>0;
   state.officialChecks[competitionId]={status:'verified',competitionId,checkedAt,observedPlayers:evidence.length,...(completeLists?{checkedCards:[...cards.keys()],presentCards:evidence.map(e=>e.card),sourceUrl:'https://www.fitp.it/Tornei/Dettaglio-Competizione?competitionId='+encodeURIComponent(officialId)}:{})};
  }catch(error){state.officialChecks[competitionId]={status:/official_detail_unavailable|official_http_(404|410)$/.test(String(error.message))?'officially_unavailable':'unresolved',checkedAt:new Date().toISOString(),attempts:(old?.attempts||0)+1,reason:String(error.message||error)};}
  if(++dirty%10===0)await save();
  await new Promise(resolve=>setTimeout(resolve,500));
 }}
 await Promise.all([worker(),worker()]);await save();await saving;
}
const pendingHistorical=historicalTargets.filter(t=>!['verified','officially_unavailable'].includes(state.officialChecks[String(t.competitionId).toUpperCase()]?.status));
const moreHistory=pendingHistorical.some(t=>(state.officialChecks[String(t.competitionId).toUpperCase()]?.attempts||0)<3);
const scanDone=state.listingDone&&pendingCurrent.length===0&&pendingHistorical.length===0;
await archive.put(CHECKPOINT,JSON.stringify(state));
if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,`scan_done=${scanDone}\n`);
if(process.env.FITP_HISTORY_SCAN_ONLY==='1'){console.log(JSON.stringify({status:'scan_checkpoint_saved',done:state.listingDone,pages:state.pages,versions:state.versions}));process.exit(0);}
const report={generatedAt:new Date().toISOString(),status:scanDone?'official_and_archive_scan_complete':'official_and_archive_scan_in_progress',scope:'TCL and Altri, verified membership cards',observedPlayers:membership.length,fitpCards:cards.size,unresolvedIdentities:unresolved,pages:state.pages,archivedVersions:state.versions,players:[],knownCases:[],sourceReads:state.officialRequests||0,officialChecks:state.officialChecks,currentRegistrationChecks:state.currentChecks,pendingCurrentChecks:pendingCurrent,historicalTournaments:historicalTargets.length,verifiedHistoricalTournaments:historicalTargets.filter(t=>state.officialChecks[String(t.competitionId).toUpperCase()]?.status==='verified').length,officiallyUnavailableHistorical:historicalTargets.filter(t=>state.officialChecks[String(t.competitionId).toUpperCase()]?.status==='officially_unavailable').map(t=>({competitionId:t.competitionId,name:t.tournamentName||t.name})),pendingHistoricalChecks:pendingHistorical.map(t=>({competitionId:t.competitionId,name:t.tournamentName||t.name,...state.officialChecks[String(t.competitionId).toUpperCase()]}))};
// Writes use the existing Cloudflare token. Reads above remain SELECT-only.
async function write(sql,params){
 const account=process.env.CLOUDFLARE_ACCOUNT_ID,dbid=process.env.CLOUDFLARE_D1_DATABASE_ID;
 const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${dbid}/query`,{method:'POST',headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({sql,params}),signal:AbortSignal.timeout(30000)});
 const data=await response.json();if(!response.ok||!data.success||!data.result?.every(r=>r.success))throw Error('fitp_history_write_failed');return data.result;
}
const registrationChecks={...state.currentChecks};
for(const [id,check] of Object.entries(state.officialChecks))if(check.status==='verified'&&Array.isArray(check.checkedCards)&&(!registrationChecks[id]||Date.parse(check.checkedAt)>Date.parse(registrationChecks[id].checkedAt)))registrationChecks[id]=check;
for(const [card,selected] of cards){
 const current=(await query("SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE circuit='fitp' AND source_player_id=?",[card]))[0];
 const {tournaments,additions,withdrawals,previous}=await restoreFitpHistoryProfile({card,name:selected.players[0].name,historical:state.histories[card]||[],current,archive,today:TODAY,currentChecks:registrationChecks,
  write:async(row,expected)=>{const plan=buildIncrementalSyncPlan({current:expected?[{...row,payload:expected}]:[],incoming:[row],keyOf:r=>r.circuit+'|'+r.source_player_id,sourceComplete:row.circuit==='fitp'&&row.source_player_id===card});if(plan.writes!==1||plan.deletes.length)throw Error('fitp_history_incremental_plan');return write(`INSERT INTO opponent_entry_profiles(circuit,source_player_id,normalized_name,display_name,payload,updated_at) VALUES(?,?,?,?,?,?)
   ON CONFLICT(circuit,source_player_id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at WHERE opponent_entry_profiles.payload=?`,[row.circuit,card,row.normalized_name,row.display_name,row.payload,row.updated_at,expected]);},
  readback:async()=>(await query("SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE circuit='fitp' AND source_player_id=?",[card]))[0]
 });
 for(const e of seed.entries||[]){const c=String(e.membershipCard||configured.find(p=>p.id===e.playerId)?.membershipCard||'');if(c===card)report.knownCases.push({name:selected.players[0].name+' / '+(e.tournamentName||e.competitionId),competitionId:e.competitionId,present:tournaments.some(t=>String(t.competitionId).toUpperCase()===String(e.competitionId).toUpperCase())});}
 report.players.push({...selected,previous,current:tournaments.length,withdrawn:withdrawals.map(t=>({competitionId:t.competitionId,name:t.name,checkedAt:t.withdrawnAt})),recovered:additions.map(t=>({competitionId:t.competitionId,name:t.name||t.tournamentName,startDate:t.startDate,endDate:t.endDate}))});
 for(const person of selected.players.filter(p=>/\b(zanaga|pirovano)\b/i.test(p.name)))report.knownCases.push({name:person.name+' / Brallo',present:tournaments.some(t=>/brallo/i.test(t.name||t.tournamentName||''))});
 if(selected.players.some(p=>normalized(p.name)==='camilla frigerio'))report.knownCases.push({name:'Camilla Frigerio / Master Kinder',present:tournaments.some(t=>String(t.competitionId).toUpperCase()==='FBC44DC9-348A-4005-B8F9-54721F7EFA03'||/kinder/i.test(t.name||t.tournamentName||'')&&/master|finale/i.test(t.name||t.tournamentName||''))});
}
report.recoveredPresences=report.players.reduce((n,p)=>n+p.recovered.length,0);
report.recoveredTournaments=new Set(report.players.flatMap(p=>p.recovered.map(t=>t.competitionId))).size;
report.complete=scanDone&&report.knownCases.every(c=>c.present);
report.limitation='Archive recovery verifies saved evidence; it does not certify every tournament ever published by FITP.';
await fs.mkdir('../../reports',{recursive:true});await fs.writeFile('../../reports/fitp-observed-history-recovery.json',JSON.stringify(report,null,2)+'\n');
if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,`scan_done=${scanDone}\n`);
console.log(JSON.stringify({status:report.status,players:report.players.length,recoveredPresences:report.recoveredPresences,recoveredTournaments:report.recoveredTournaments,knownCases:report.knownCases}));
if(scanDone&&report.knownCases.some(c=>!c.present))throw Error('fitp_history_known_case_not_recovered');

if(pendingHistorical.length&&!moreHistory)throw Error('fitp_historical_participant_check_unresolved');
if(pendingCurrent.length&&pendingCurrent.every(t=>state.currentChecks[t.competitionId]?.attempts>=3))throw Error('fitp_current_registration_check_unresolved');
