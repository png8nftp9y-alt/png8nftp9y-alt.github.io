import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {VERSION,SOURCE_POLICY,isExcludedTeam} from './tennis-europe-designation-archive.mjs';
import {reconcileDesignations} from './tennis-europe-designation-reconciliation.mjs';
const PREFIX='tennis-europe/oop-designations/v2';
const hash=b=>createHash('sha256').update(b).digest('hex');
export async function publishLiveDesignations(report,{read,write}){
 if(report?.status!=='green'||report.sourcePolicy!==SOURCE_POLICY||!Array.isArray(report.tournaments))throw Error('live_designations_not_green');
 const snapshots=report.tournaments;
 // Validate the entire batch before making any writes.
 const ids=new Set();
 for(const snapshot of snapshots){
  if(!/^[A-F0-9-]{36}$/i.test(snapshot.competitionId||'')||ids.has(snapshot.competitionId)||isExcludedTeam(snapshot)||snapshot.version!==VERSION||snapshot.status!=='captured'||snapshot.sourcePolicy!==SOURCE_POLICY||reconcileDesignations(snapshot).status!=='verified')throw Error('live_designation_snapshot_unverified');
  ids.add(snapshot.competitionId);
 }
 const records=[];
 for(const snapshot of snapshots){
  const {checkedAt,...content}=snapshot,body=gzipSync(JSON.stringify(content)),sha256=hash(body),key=`${PREFIX}/objects/${snapshot.competitionId}/${sha256}.json.gz`;
  // Dedicated live pointers never replace historical shard indexes or delete archives.
  const pointerKey=`${PREFIX}/live/tournaments/${snapshot.competitionId}.json`;
  const old=await read(pointerKey);
  if(!old||JSON.parse(old).sha256!==sha256){
   await write(key,body);const stored=await read(key);
   if(!stored||hash(stored)!==sha256)throw Error('live_designation_object_readback_mismatch');
  }
  const record={version:VERSION,sourcePolicy:SOURCE_POLICY,competitionId:snapshot.competitionId,evaluatedOn:report.evaluatedOn,checkedAt,key,sha256,reconciliation:snapshot.reconciliation};
  const pointer=Buffer.from(JSON.stringify(record));await write(pointerKey,pointer);
  const verified=await read(pointerKey);if(!verified||hash(verified)!==hash(pointer))throw Error('live_designation_pointer_readback_mismatch');
  records.push(record);
 }
 return {status:'verified',sourcePolicy:SOURCE_POLICY,evaluatedOn:report.evaluatedOn,tournaments:records.length,records};
}
async function main(){
 const account=process.env.R2_ACCOUNT_ID,bucket=process.env.R2_BUCKET;if(!account||!bucket)throw Error('R2 configuration missing');
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'te-live-labels-'));
 const aws=args=>execFileSync('aws',['--endpoint-url',`https://${account}.r2.cloudflarestorage.com`,...args],{stdio:['ignore','pipe','pipe'],timeout:120000});
 try{
  const store={read:async key=>{const file=path.join(temp,'read');try{aws(['s3','cp',`s3://${bucket}/${key}`,file,'--only-show-errors']);return await fs.readFile(file);}catch(error){if(/404|NoSuchKey|does not exist|Not Found/.test(String(error.stderr||error.message)))return null;throw error;}},write:async(key,body)=>{const file=path.join(temp,'write');await fs.writeFile(file,body);aws(['s3','cp',file,`s3://${bucket}/${key}`,'--only-show-errors']);}};
  const report=JSON.parse(await fs.readFile('dist/v3/tennis_europe_oop_live_designations.json','utf8'));
  const result=await publishLiveDesignations(report,store);
  await fs.writeFile('dist/v3/tennis_europe_oop_live_designations_archive.json',JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({...result,records:undefined}));
 }finally{await fs.rm(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
