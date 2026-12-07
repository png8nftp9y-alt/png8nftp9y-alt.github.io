import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gzipSync, gunzipSync} from 'node:zlib';
import {CUTOFF, VERSION, SOURCE_POLICY, isExcludedTeam, tournamentQueue, acquireTournamentDesignations} from './tennis-europe-designation-archive.mjs';
import {reconcileDesignations} from './tennis-europe-designation-reconciliation.mjs';
import {canReparseArchivedOop,cachedOopDocuments} from './tennis-europe-designation-cache.mjs';
import {resolveRecoveryDate} from './tennis-europe-designation-recovery.mjs';
import {consent, get} from './tennis-europe-designation-http.mjs';
const shard=Number(process.env.TE_LABEL_SHARD || 0), total=16, mode=process.env.TE_LABEL_MODE || 'continuous';
if (!Number.isInteger(shard) || shard < 0 || shard >= total || !['continuous','backfill'].includes(mode)) throw Error('invalid_designation_scope');
const today=resolveRecoveryDate(process.env.TE_LABEL_TARGET_DATE||'');
const prefix='tennis-europe/oop-designations/v2', indexKey=`${prefix}/shards/${shard}.json`;
const bucket=process.env.R2_BUCKET, account=process.env.R2_ACCOUNT_ID;
if(!bucket || !account)throw Error('R2 configuration missing');
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'te-labels-'));
const aws=(args)=>execFileSync('aws',['--endpoint-url',`https://${account}.r2.cloudflarestorage.com`,...args],{stdio:['ignore','pipe','pipe'],timeout:120000});
const digest=b=>createHash('sha256').update(b).digest('hex');
const read=async file=>JSON.parse(await fs.readFile(file,'utf8'));
let previous={version:VERSION, sourcePolicy:SOURCE_POLICY, tournaments:{}};
try {aws(['s3','cp',`s3://${bucket}/${indexKey}`,path.join(temp,'previous.json'),'--only-show-errors']);previous=await read(path.join(temp,'previous.json')); if(![2,3,VERSION].includes(previous.version) || previous.sourcePolicy!==SOURCE_POLICY || !previous.tournaments)throw Error('invalid_archive_index');}
catch(error){if(!/404|NoSuchKey|does not exist|Not Found/.test(String(error.stderr || error.message)))throw error;}
const catalogue=await read('history/tennis_europe_tournament_catalog.json'), map=await read('dist/v3/source_tennis_europe_tournaments_sharded.json');
const catalog={...catalogue.tournaments};for(const t of map.tournaments || [])catalog[t.competitionId]={...catalog[t.competitionId],...t};
const eligible=Object.values(catalog).filter(t=>t.endDate>=CUTOFF&&!isExcludedTeam(t));const eligibleIds=new Set(eligible.map(t=>t.competitionId));
if(!eligible.length || !eligible.some(t=>t.startDate<='2026-01-01'))throw Error('historical_catalogue_coverage_missing');
const queue=tournamentQueue(catalog,today,previous.tournaments,{mode,shard,total});
const max=Number(process.env.TE_LABEL_MAX || 12);
if(!Number.isInteger(max)||max<1)throw Error('invalid_batch_size');
const selected=queue.slice(0,max), index={...previous,version:VERSION,sourcePolicy:SOURCE_POLICY,cutoff:CUTOFF,shard,total,mode,generatedAt:new Date().toISOString(),tournaments:{...previous.tournaments}};
let consentReady;const officialGet=async url=>{consentReady??=consent();await consentReady;return get(url);};
const failures=[];
for(const tournament of selected){
 const id=tournament.competitionId;
 let snapshot,sourceReadKind='official_oop_http';const oldRecord=previous.tournaments[id];
 try {
  let source=officialGet;
  if(canReparseArchivedOop(oldRecord,tournament,today)){
   if(!/^[a-f0-9]{64}$/.test(oldRecord.sha256||'')||oldRecord.key!==`${prefix}/objects/${id}/${oldRecord.sha256}.json.gz`)throw Error('cached_oop_key_unverified');
   const cachedFile=path.join(temp,'cached.gz');aws(['s3','cp',`s3://${bucket}/${oldRecord.key}`,cachedFile,'--only-show-errors']);
   source=cachedOopDocuments(oldRecord,await fs.readFile(cachedFile),id);sourceReadKind='reparsed_original_oop';
  }
  snapshot=await acquireTournamentDesignations(tournament,source,today,{throughDate:today});snapshot.sourceReadKind=sourceReadKind;snapshot.sourceFetchedAt=sourceReadKind==='reparsed_original_oop'?oldRecord.checkedAt:snapshot.checkedAt;
 }
 catch(error){snapshot={version:VERSION,sourcePolicy:SOURCE_POLICY,competitionId:id,status:'incomplete',checkedAt:new Date().toISOString(),issues:[{reason:'tournament_acquisition_failed',error:String(error.message)}]};}
 snapshot.reconciliation=reconcileDesignations(snapshot);
 if(snapshot.status==='captured'&&snapshot.reconciliation.status!=='verified'){snapshot.status='incomplete';snapshot.issues.push({reason:'source_reconciliation_failed'});}
 const {checkedAt,sourceFetchedAt,...content}=snapshot;
 const body=gzipSync(JSON.stringify(content)), sha256=digest(body), key=`${prefix}/objects/${id}/${sha256}.json.gz`, file=path.join(temp,'snapshot.gz');
 await fs.writeFile(file,body);
 if(previous.tournaments[id]?.sha256!==sha256){
  aws(['s3','cp',file,`s3://${bucket}/${key}`,'--only-show-errors']);
  aws(['s3','cp',`s3://${bucket}/${key}`,path.join(temp,'verified.gz'),'--only-show-errors']);
  const verified=await fs.readFile(path.join(temp,'verified.gz'));
  if(digest(verified)!==sha256 || JSON.parse(gunzipSync(verified)).competitionId!==id)throw Error('archive_readback_mismatch');
 }
 const old=index.tournaments[id];
 index.tournaments[id]={version:VERSION,sourcePolicy:SOURCE_POLICY,status:snapshot.status,throughDate:snapshot.throughDate,checkedAt:snapshot.checkedAt,sourceReadKind,sourceFetchedAt:snapshot.sourceFetchedAt,startDate:tournament.startDate,endDate:tournament.endDate,key,sha256,oopDays:snapshot.pages?.length||0,oopCards:snapshot.pages?.reduce((n,p)=>n+p.cards.length,0)||0,participants:snapshot.pages?.reduce((n,p)=>n+p.cards.reduce((v,c)=>v+c.players.length,0),0)||0,issues:snapshot.issues,reconciliation:snapshot.reconciliation,lastCaptured:snapshot.status==='captured'?{key,sha256,checkedAt:snapshot.checkedAt}:old?.lastCaptured||null};
 if(snapshot.status==='incomplete')failures.push({competitionId:id,issues:snapshot.issues});
 // Each completed tournament is a durable checkpoint; a later timeout cannot erase this progress.
 const indexFile=path.join(temp,'index.json');await fs.writeFile(indexFile,JSON.stringify(index));
 aws(['s3','cp',indexFile,`s3://${bucket}/${indexKey}`,'--only-show-errors']);
 aws(['s3','cp',`s3://${bucket}/${indexKey}`,path.join(temp,'index-verified.json'),'--only-show-errors']);
 if(digest(await fs.readFile(indexFile))!==digest(await fs.readFile(path.join(temp,'index-verified.json'))))throw Error('index_readback_mismatch');
 console.log(JSON.stringify({competitionId:id,status:snapshot.status,oopDays:snapshot.pages?.length||0,issues:snapshot.issues}));
}
const remaining=tournamentQueue(catalog,today,index.tournaments,{mode:'continuous',shard,total});
const scopedRecords=Object.entries(index.tournaments).filter(([id])=>eligibleIds.has(id)).map(([,value])=>value);
const counts={eligible:eligible.length,due:queue.length,attempted:selected.length,unattemptedThisBatch:Math.max(0,queue.length-selected.length),captured:scopedRecords.filter(t=>t.version===VERSION&&t.status==='captured').length,awaitingPublication:scopedRecords.filter(t=>t.version===VERSION&&['awaiting_publication','not_published_through_target'].includes(t.status)).length,incomplete:scopedRecords.filter(t=>t.version===VERSION&&t.status==='incomplete').length,historicalOutstanding:remaining.filter(t=>t.endDate<today).length};
const report={version:VERSION,sourcePolicy:SOURCE_POLICY,targetDate:today,cutoff:CUTOFF,generatedAt:new Date().toISOString(),shard,mode,status:failures.length?'incomplete':counts.historicalOutstanding?'in_progress':'checked',counts,failures,tournaments:index.tournaments};
await fs.mkdir('dist/v3/tennis-europe-designations',{recursive:true});
await fs.writeFile(`dist/v3/tennis-europe-designations/shard-${shard}.json`,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({...report,tournaments:undefined},null,2));
await fs.rm(temp,{recursive:true,force:true});
if(failures.length)process.exitCode=2;
