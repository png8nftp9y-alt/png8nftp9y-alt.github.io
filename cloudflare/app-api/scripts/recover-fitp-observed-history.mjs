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
  collect(m[2],profile.tournaments,provedRow.updated_at);state.versions++;
 }
 state.pages++;
 if(page.IsTruncated){if(!page.NextContinuationToken||page.NextContinuationToken===state.cursor)throw Error('fitp_history_listing_cursor');state.cursor=page.NextContinuationToken;}
 else {state.listingDone=true;state.cursor='';}
 await archive.put(CHECKPOINT,JSON.stringify(state));
 console.log('FITP_HISTORY_SCAN='+JSON.stringify({pages:state.pages,versions:state.versions,done:state.listingDone}));
}
await archive.put(CHECKPOINT,JSON.stringify(state));
if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,`scan_done=${state.listingDone}\n`);
if(process.env.FITP_HISTORY_SCAN_ONLY==='1'){console.log(JSON.stringify({status:'scan_checkpoint_saved',done:state.listingDone,pages:state.pages,versions:state.versions}));process.exit(0);}
const report={generatedAt:new Date().toISOString(),status:state.listingDone?'archive_scan_complete':'archive_scan_in_progress',scope:'TCL and Altri, verified membership cards',observedPlayers:membership.length,fitpCards:cards.size,unresolvedIdentities:unresolved,pages:state.pages,archivedVersions:state.versions,players:[],knownCases:[],sourceReads:0};
// Writes use the existing Cloudflare token. Reads above remain SELECT-only.
async function write(sql,params){
 const account=process.env.CLOUDFLARE_ACCOUNT_ID,dbid=process.env.CLOUDFLARE_D1_DATABASE_ID;
 const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${dbid}/query`,{method:'POST',headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({sql,params}),signal:AbortSignal.timeout(30000)});
 const data=await response.json();if(!response.ok||!data.success||!data.result?.every(r=>r.success))throw Error('fitp_history_write_failed');return data.result;
}
for(const [card,selected] of cards){
 const current=(await query("SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE circuit='fitp' AND source_player_id=?",[card]))[0];
 const {tournaments,additions,previous}=await restoreFitpHistoryProfile({card,name:selected.players[0].name,historical:state.histories[card]||[],current,archive,today:TODAY,
  write:async(row,expected)=>{const plan=buildIncrementalSyncPlan({current:expected?[{...row,payload:expected}]:[],incoming:[row],keyOf:r=>r.circuit+'|'+r.source_player_id,sourceComplete:row.circuit==='fitp'&&row.source_player_id===card});if(plan.writes!==1||plan.deletes.length)throw Error('fitp_history_incremental_plan');return write(`INSERT INTO opponent_entry_profiles(circuit,source_player_id,normalized_name,display_name,payload,updated_at) VALUES(?,?,?,?,?,?)
   ON CONFLICT(circuit,source_player_id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at WHERE opponent_entry_profiles.payload=?`,[row.circuit,card,row.normalized_name,row.display_name,row.payload,row.updated_at,expected]);},
  readback:async()=>(await query("SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE circuit='fitp' AND source_player_id=?",[card]))[0]
 });
 for(const e of seed.entries||[]){const c=String(e.membershipCard||configured.find(p=>p.id===e.playerId)?.membershipCard||'');if(c===card)report.knownCases.push({name:selected.players[0].name+' / '+(e.tournamentName||e.competitionId),competitionId:e.competitionId,present:tournaments.some(t=>String(t.competitionId).toUpperCase()===String(e.competitionId).toUpperCase())});}
 report.players.push({...selected,previous,current:tournaments.length,recovered:additions.map(t=>({competitionId:t.competitionId,name:t.name||t.tournamentName,startDate:t.startDate,endDate:t.endDate}))});
 if(selected.players.some(p=>normalized(p.name)==='camilla frigerio'))report.knownCases.push({name:'Camilla Frigerio / Master Kinder',present:tournaments.some(t=>String(t.competitionId).toUpperCase()==='FBC44DC9-348A-4005-B8F9-54721F7EFA03'||/kinder/i.test(t.name||t.tournamentName||'')&&/master|finale/i.test(t.name||t.tournamentName||''))});
}
report.recoveredPresences=report.players.reduce((n,p)=>n+p.recovered.length,0);
report.recoveredTournaments=new Set(report.players.flatMap(p=>p.recovered.map(t=>t.competitionId))).size;
report.complete=state.listingDone&&report.knownCases.every(c=>c.present);
report.limitation='Archive recovery verifies saved evidence; it does not certify every tournament ever published by FITP.';
await fs.mkdir('../../reports',{recursive:true});await fs.writeFile('../../reports/fitp-observed-history-recovery.json',JSON.stringify(report,null,2)+'\n');
if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,`scan_done=${state.listingDone}\n`);
console.log(JSON.stringify({status:report.status,players:report.players.length,recoveredPresences:report.recoveredPresences,recoveredTournaments:report.recoveredTournaments,knownCases:report.knownCases}));
if(state.listingDone&&report.knownCases.some(c=>!c.present))throw Error('fitp_history_known_case_not_recovered');
