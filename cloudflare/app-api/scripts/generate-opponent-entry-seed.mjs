import {preserveFitpProfileHistory} from '../lib/fitp-profile-history.mjs';
import {referenceComparableRows} from '../lib/opponent-entry-reference-comparison.mjs';
import {profileReference,profileSourceText} from '../lib/opponent-profile-r2-format.mjs';
import {publishOpponentProfileChanges} from '../lib/opponent-profile-r2-publish.mjs';
import {privateR2Client,privateR2OperationTotals} from '../lib/private-r2-client.mjs';
import {immutableReplayCache} from '../../../tools/lib/immutable-replay-cache.mjs';
import {hydrateChangedOpponentReferences,reuseUnchangedOpponentContent} from '../lib/opponent-entry-content-delta.mjs';
import {readOpponentEntryStateFile} from '../lib/opponent-entry-state-file.mjs';
import {mergeItfDrawPresences} from '../../../src/v3/itf-draw-presence-registry.mjs';
import {itfAlternateDrawDecision} from '../lib/itf-alternate-draw-decision.mjs';
import {bucketKey,entryBucket} from '../lib/opponent-entry-buckets.mjs';
import {fitpSubscriptionDates,mergeFitpSubscriptionDates,fitpSubscriptionRegistrations,mergeFitpSubscriptionRegistrations} from '../../../src/v3/fitp-subscription-dates.mjs';
import fs from 'node:fs/promises';
import {cachedItfDrawEntries,mergeItfDrawTournament} from '../lib/itf-cached-draw-entries.mjs';
import crypto from 'node:crypto';
import {gunzipSync} from 'node:zlib';
// D1_WRITE_POLICY: incremental
import {buildIncrementalSyncPlan} from '../lib/d1-incremental-sync.mjs';
import {retainedNativeNameAliases} from '../lib/opponent-entry-native-aliases.mjs';

const INPUT='tmp/opponent-entries',OUTPUT='seed-opponent-entries',FROM='2025-12-18';
const readGz=async file=>JSON.parse(gunzipSync(await fs.readFile(`${INPUT}/${file}`)));
const norm=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const clean=value=>String(value||'').replace(/\s+/g,' ').trim();
const card=value=>String(value||'').replace(/\D+/g,'');
const iso=value=>{const match=String(value||'').match(/^(20\d{2}-\d{2}-\d{2})/);return match?match[1]:''};
const esc=value=>`'${String(value??'').replaceAll("'","''")}'`;
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>!['fetchedAt','observedAt','generatedAt','lastSeenAt'].includes(key)).map(([key,item])=>[key,stable(item)])):value;
async function desiredState(){
const fitp=await readGz('fitp_participant_cache.json.gz'),itf=await readGz('itf_participant_cache.json.gz'),te=await readGz('tennis_europe_participant_cache.json.gz'),profiles=new Map();
function add(circuit,officialId,name,tournament){const displayName=clean(name),normalizedName=norm(displayName);if(!normalizedName)return;const id=clean(officialId)||`name:${normalizedName}`,key=`${circuit}|${id}`,profile=profiles.get(key)||{circuit,sourcePlayerId:id,normalizedName,displayName,tournaments:new Map()};const tournamentKey=String(tournament.competitionId||'').toUpperCase();if(tournamentKey){const previous=profile.tournaments.get(tournamentKey);profile.tournaments.set(tournamentKey,circuit==='fitp'?{...tournament,subscriptionDates:mergeFitpSubscriptionDates(previous,tournament),subscriptionRegistrations:mergeFitpSubscriptionRegistrations(previous,tournament)}:tournament);}profiles.set(key,profile)}
for(const snapshot of Object.values(fitp.tournaments||{})){const startDate=iso(snapshot.startDate),endDate=iso(snapshot.endDate);if(endDate&&endDate<FROM)continue;const tournament={competitionId:String(snapshot.competitionId||'').toUpperCase(),name:snapshot.tournamentName||'Torneo FITP',location:snapshot.location||'',venueName:snapshot.venueName||'',address:snapshot.address||'',startDate,endDate,sourceUrl:snapshot.sourceUrl||'',entryStatus:'iscritto'};for(const player of snapshot.participants||[])add('fitp',card(player.membershipCard),player.full1||player.full2,{...tournament,draw:player.draw||'',ranking:player.ranking||'',subscriptionDates:fitpSubscriptionDates(player),subscriptionRegistrations:fitpSubscriptionRegistrations(player)})}
const officialDraws=JSON.parse(await fs.readFile(`${INPUT}/itf_draw_target_db.json`,'utf8'));
for(const player of itf.participants||[]){const startDate=iso(player.startDate),endDate=iso(player.endDate);if(endDate&&endDate<FROM)continue;add('itf',player.worldTennisId||player.id||player.playerId||player.worldTennisNumber,[player.name||player.playerName,[player.firstName,player.lastName].filter(Boolean).join(' ')].find(Boolean),{competitionId:String(player.competitionId||'').toUpperCase(),name:player.tournamentName||player.competitionName||'Torneo ITF',location:player.location||player.city||'',startDate,endDate,sourceUrl:player.sourceUrl||player.tournamentUrl||'',entryStatus:player.entryStatus||player.acceptanceCode||'iscritto',acceptanceCode:player.acceptanceCode||'',acceptancePosition:player.acceptancePosition??null,event:player.event||player.category||'',...itfAlternateDrawDecision(player,officialDraws.tournaments?.[String(player.competitionId||'').toUpperCase()])})}
const permanentDraws=JSON.parse(gunzipSync(await fs.readFile(process.env.ITF_CONFIRMED_DRAW_REGISTRY_FILE||'../../history/itf-confirmed-draw-presences.json.gz')));
const liveDrawRows=cachedItfDrawEntries(officialDraws,{from:FROM});
const begunRows=mergeItfDrawPresences(liveDrawRows,permanentDraws.entries||[]);
const confirmedDrawRows=[...new Map([...liveDrawRows,...begunRows].map(e=>[e.id+'|'+e.tournament.competitionId,e])).values()];
for(const entry of confirmedDrawRows){
 const previous=profiles.get('itf|'+entry.id)?.tournaments.get(entry.tournament.competitionId);
 add('itf',entry.id,entry.name,mergeItfDrawTournament(previous,entry.tournament));
}
for(const snapshot of Object.values(te.tournaments||{})){const startDate=iso(snapshot.startDate),endDate=iso(snapshot.endDate);if(endDate&&endDate<FROM)continue;const tournament={competitionId:String(snapshot.competitionId||'').toUpperCase(),name:snapshot.tournamentName||'Torneo Tennis Europe',location:snapshot.location||'',startDate,endDate,sourceUrl:snapshot.acceptanceListUrl||'',entryStatus:'confirmed_on_acceptance_list'};for(const player of snapshot.participants||[])add('tennis-europe',player.participantId,player.playerName,{...tournament,acceptanceCode:player.code||'',acceptancePosition:player.position??null,event:player.event||''})}
const tournamentOrder=(a,b)=>String(b.startDate).localeCompare(String(a.startDate))||String(a.competitionId||"").localeCompare(String(b.competitionId||""))||JSON.stringify(stable(a)).localeCompare(JSON.stringify(stable(b)));const rows=[...profiles.values()].map(profile=>({...profile,tournaments:[...profile.tournaments.values()].sort(tournamentOrder)})).sort((a,b)=>a.circuit.localeCompare(b.circuit)||a.sourcePlayerId.localeCompare(b.sourcePlayerId));
return {rows,fitpSnapshotTimes:Object.fromEntries(Object.values(fitp.tournaments||{}).map(t=>[String(t.competitionId||'').toUpperCase(),t.fetchedAt||''])),complete:te.status==='tennis_europe_participant_cache_complete'&&['fitp','itf','tennis-europe'].every(c=>rows.some(r=>r.circuit===c))};
}
const preparedPath='tmp/opponent-entry-desired.json';
const fromPrepared=process.argv.includes('--from-prepared');
const {rows,complete,fitpSnapshotTimes={}}=fromPrepared?JSON.parse(await fs.readFile(preparedPath,'utf8')):await desiredState();
if(!complete||!Array.isArray(rows)||!['fitp','itf','tennis-europe'].every(c=>rows.some(r=>r.circuit===c)))throw Error('Opponent entry source incomplete');
const desiredHash=crypto.createHash('sha256').update(JSON.stringify({version:'fitp-ended-history-v2',rows:stable(rows)})).digest('hex');
if(fromPrepared){const saved=JSON.parse(await fs.readFile(preparedPath,'utf8'));if(saved.hash!==desiredHash)throw Error('Prepared opponent entry state checksum mismatch');}
if(process.argv.includes('--prepare')){
 await fs.mkdir('tmp',{recursive:true});await fs.writeFile(preparedPath,JSON.stringify({rows,complete,fitpSnapshotTimes,hash:desiredHash}));
 await fs.rm(OUTPUT,{recursive:true,force:true});await fs.mkdir(OUTPUT,{recursive:true});await fs.writeFile(`${OUTPUT}/hash.txt`,desiredHash+'\n');
 console.log(JSON.stringify({status:'opponent_entry_prepared',profiles:rows.length,hash:desiredHash}));
 process.exit(0);
}
const remoteState=await readOpponentEntryStateFile('tmp/opponent-entry-remote.json');
const scope=remoteState.scopeBuckets&&new Set(remoteState.scopeBuckets.map(r=>bucketKey(r.circuit,r.bucket)));
const comparison=referenceComparableRows(remoteState.rows||[],rows);
console.log('OPPONENT_ENTRY_REFERENCE_COMPARISON='+JSON.stringify(comparison.metrics));
const historyCacheMetrics={hit:0,miss:0,network:0,coalesced:0,write_failed:0};
const historyArchive=immutableReplayCache(privateR2Client(),{directory:process.env.COURTWATCH_R2_REPLAY_CACHE_DIR||'',onMetrics:kind=>{historyCacheMetrics[kind]=(historyCacheMetrics[kind]||0)+1;}});
const hydrated=await hydrateChangedOpponentReferences(comparison.rows,rows,{archive:historyArchive});
const remote=await preserveFitpProfileHistory(hydrated,rows,{archive:historyArchive,today:new Date().toISOString().slice(0,10),fitpSnapshotTimes}),sql=['PRAGMA foreign_keys=ON;'],now=new Date().toISOString();
const aliases=retainedNativeNameAliases(remote,rows,{sourceComplete:complete});
const current=remote.map(r=>({circuit:r.circuit,sourcePlayerId:r.source_player_id,normalizedName:r.normalized_name,displayName:r.display_name,payload:r.payload}));
const incoming=rows.filter(r=>!scope||scope.has(bucketKey(r.circuit,entryBucket(r.sourcePlayerId)))).map(r=>({circuit:r.circuit,sourcePlayerId:r.sourcePlayerId,normalizedName:r.normalizedName,displayName:r.displayName,payload:JSON.stringify({circuit:r.circuit,sourcePlayerId:r.sourcePlayerId,normalizedName:r.normalizedName,displayName:r.displayName,tournaments:r.tournaments,...(r.withdrawnTournaments?.length?{withdrawnTournaments:r.withdrawnTournaments}:{})})}));
const retainedKeys=new Set(aliases.map(r=>r.circuit+'|'+r.source_player_id));
incoming.push(...current.filter(r=>retainedKeys.has(r.circuit+'|'+r.sourcePlayerId)||!['fitp','itf','tennis-europe'].includes(r.circuit)));
const contentDelta=reuseUnchangedOpponentContent(current,incoming);
console.log('OPPONENT_ENTRY_CONTENT_REUSE='+JSON.stringify({technicalOrOrderOnlyChanges:contentDelta.reused}));
const plan=buildIncrementalSyncPlan({current,incoming:contentDelta.rows,keyOf:r=>r.circuit+'|'+r.sourcePlayerId,sourceComplete:complete});
const inserted=plan.inserts.length,changed=plan.updates.length,deleted=plan.deletes.length,delta=plan.writes,maxDelta=remote.length?Math.max(1,Math.min(500,Math.ceil(remote.length*.02))):Number.POSITIVE_INFINITY;
console.log(JSON.stringify({status:'opponent_entry_delta_checked',remoteProfiles:remote.length,desiredProfiles:rows.length,retainedLegacyAliases:aliases.length,fitp:rows.filter(r=>r.circuit==='fitp').length,itf:rows.filter(r=>r.circuit==='itf').length,inserted,changed,deleted,delta,riskyDelta:deleted,maxDelta:Number.isFinite(maxDelta)?maxDelta:null}));
if(process.env.OPPONENT_PROFILE_R2_WRITE==='1'){
 const changedRows=[...plan.inserts,...plan.updates.map(u=>u.after)].map(row=>({circuit:row.circuit,source_player_id:row.sourcePlayerId,normalized_name:row.normalizedName,display_name:row.displayName,payload:row.payload,updated_at:now}));
 const publicationArchive=privateR2Client();
 const proof=await publishOpponentProfileChanges(changedRows,{archive:publicationArchive,onProgress:progress=>console.log('OPPONENT_PROFILE_R2_PROGRESS='+JSON.stringify(progress))});
 console.log('OPPONENT_PROFILE_R2_PUBLISH='+JSON.stringify(proof));
 console.log('R2_OPERATIONS='+JSON.stringify({scope:'opponent-profile-publication',...publicationArchive.metrics()}));
}
const compactMode=remoteState.profileStorageMode==='r2-reference-v1';
const compactIds=new Set(remote.filter(r=>r._opponentR2Reference).map(r=>r.circuit+'|'+r.source_player_id));
function storedPayload(row){
 if(!compactMode&&!compactIds.has(row.circuit+'|'+row.sourcePlayerId))return row.payload;
 if(process.env.OPPONENT_PROFILE_R2_WRITE!=='1')throw Error('opponent_reference_publish_required');
 const full={circuit:row.circuit,source_player_id:row.sourcePlayerId,normalized_name:row.normalizedName,display_name:row.displayName,payload:row.payload,updated_at:now},text=profileSourceText(full);
 return profileReference(full,crypto.createHash('sha256').update(text).digest('hex'),Buffer.byteLength(text));
}
for(const row of [...plan.inserts,...plan.updates.map(u=>u.after)])sql.push(`INSERT INTO opponent_entry_profiles(circuit,source_player_id,normalized_name,display_name,payload,updated_at) VALUES(${esc(row.circuit)},${esc(row.sourcePlayerId)},${esc(row.normalizedName)},${esc(row.displayName)},${esc(storedPayload(row))},${esc(now)}) ON CONFLICT(circuit,source_player_id) DO UPDATE SET normalized_name=excluded.normalized_name,display_name=excluded.display_name,payload=excluded.payload,updated_at=excluded.updated_at WHERE normalized_name IS NOT excluded.normalized_name OR display_name IS NOT excluded.display_name OR payload IS NOT excluded.payload;`);
for(const row of plan.deletes)sql.push(`DELETE FROM opponent_entry_profiles WHERE circuit=${esc(row.circuit)} AND source_player_id=${esc(row.sourcePlayerId)};`);
for(const bucket of remoteState.scopeBuckets||[])sql.push(`INSERT INTO opponent_entry_bucket_checks(circuit,bucket,digest) VALUES(${esc(bucket.circuit)},${bucket.bucket},${esc(bucket.hash)}) ON CONFLICT(circuit,bucket) DO UPDATE SET digest=excluded.digest WHERE digest IS NOT excluded.digest;`);
const hash=desiredHash;
sql.push(`INSERT INTO app_state(key,value,updated_at) VALUES('opponentEntryHash',${esc(hash)},${esc(now)}) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE value IS NOT excluded.value;`);
await fs.rm(OUTPUT,{recursive:true,force:true});await fs.mkdir(OUTPUT,{recursive:true});await fs.writeFile(`${OUTPUT}/hash.txt`,hash+'\n');const chunk=400;for(let start=0,index=0;start<sql.length;start+=chunk,index++)await fs.writeFile(`${OUTPUT}/${String(index).padStart(3,'0')}.sql`,sql.slice(start,start+chunk).join('\n')+'\n');
console.log(JSON.stringify({status:'opponent_entry_profiles_ready',profiles:rows.length,fitp:rows.filter(row=>row.circuit==='fitp').length,itf:rows.filter(row=>row.circuit==='itf').length,inserted,changed,deleted,delta,maxDelta:Number.isFinite(maxDelta)?maxDelta:null,hash}));
console.log('R2_OPERATIONS='+JSON.stringify({scope:'opponent-entry-preparation-and-publication',...privateR2OperationTotals()}));
console.log('OPPONENT_HISTORY_R2_CACHE='+JSON.stringify(historyCacheMetrics));
