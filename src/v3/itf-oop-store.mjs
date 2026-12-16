import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ITF_OOP_PREFIX,oopBucket,oopBucketKey} from '../../cloudflare/app-api/lib/itf-oop.mjs';
const exec=promisify(execFile);
export const contentHash=value=>createHash('sha256').update(JSON.stringify(value,(key,v)=>key==='observedAt'?undefined:v)).digest('hex');
export function awsOopStore(env=process.env){
 for(const name of ['R2_ACCOUNT_ID','R2_BUCKET','AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY'])if(!env[name])throw Error('Missing '+name);
 const base=['--endpoint-url',`https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,'s3api'];
 return {
  async get(key){
   const dir=await fs.mkdtemp(path.join(os.tmpdir(),'itf-oop-')),file=path.join(dir,'object');
   try{await exec('aws',[...base,'get-object','--bucket',env.R2_BUCKET,'--key',key,file],{env,maxBuffer:2e6});return JSON.parse(await fs.readFile(file,'utf8'));}
   catch(error){if(/NoSuchKey|\(404\)/.test(error.stderr||''))return null;throw error;}
   finally{await fs.rm(dir,{recursive:true,force:true});}
  },
  async put(key,value){
   const dir=await fs.mkdtemp(path.join(os.tmpdir(),'itf-oop-')),file=path.join(dir,'object');
   try{await fs.writeFile(file,JSON.stringify(value));await exec('aws',[...base,'put-object','--bucket',env.R2_BUCKET,'--key',key,'--body',file,'--content-type','application/json'],{env,maxBuffer:2e6});}
   finally{await fs.rm(dir,{recursive:true,force:true});}
  }
 };
}
export class OopPublisher{
 constructor(store,mode,state,{defer=false}={}){this.store=store;this.mode=mode;this.state=state||{version:1,competitions:{}};if(this.state.version!==1||!this.state.competitions)throw Error('itf_oop_invalid_checkpoint');this.cache=new Map();this.dirty=new Set();this.defer=defer;this.writes=0;}
 async bucket(id){if(!this.cache.has(id))this.cache.set(id,await this.store.get(oopBucketKey(this.mode,id))||{version:1,players:{}});const doc=this.cache.get(id);if(doc.version!==1||!doc.players)throw Error('itf_oop_invalid_player_bucket');return doc;}
 // A live window replaces only positively reread native matches. Preserve older
 // days, blocked days and ambiguous omissions; do not erase them as the window rolls.
 async publishWindow(snapshot){
  const previous=this.state.competitions[snapshot.competitionId],rows=new Map();
  const windowHashes={...previous?.windowHashes};
  for(const day of snapshot.days)windowHashes[day.id]=contentHash(snapshot.matches.filter(m=>m.orderOfPlayDayId===day.id));
  if(previous&&snapshot.days.every(day=>previous.windowHashes?.[day.id]===windowHashes[day.id]))return {changed:false,omitted:(previous.windowOmissions||[]).filter(r=>snapshot.days.some(d=>d.date===r.date))};
  for(const b of previous?.buckets||[]){const doc=await this.bucket(b);for(const list of Object.values(doc.players))for(const row of list)if(row.competitionId===snapshot.competitionId)rows.set(row.sourceMatchId,row);}
  const incoming=new Set(snapshot.matches.map(m=>m.sourceMatchId)),readDates=new Set(snapshot.days.map(d=>d.date));
  const omitted=[...rows.values()].filter(r=>readDates.has(r.date)&&!incoming.has(r.sourceMatchId)).map(r=>({sourceMatchId:r.sourceMatchId,date:r.date,orderOfPlayDayId:r.orderOfPlayDayId}));
  for(const row of snapshot.matches){const old=rows.get(row.sourceMatchId);if(!old||row.date>=old.date)rows.set(row.sourceMatchId,row);}
  const changed=await this.publish({competitionId:snapshot.competitionId,days:[...new Set([...(previous?.days||[]),...snapshot.days.map(d=>d.id)])].sort().map(id=>({id})),matches:[...rows.values()].sort((a,b)=>a.sourceMatchId.localeCompare(b.sourceMatchId))});
  this.state.competitions[snapshot.competitionId]={...this.state.competitions[snapshot.competitionId],windowHashes,windowOmissions:omitted};
  return {changed,omitted};
 }
 async publish(snapshot){
  const id=snapshot.competitionId,previous=this.state.competitions[id],hash=contentHash(snapshot);
  if(previous?.hash===hash)return false;
  if(previous?.matches>0&&!snapshot.matches.length)throw Error('itf_oop_nonempty_snapshot_disappeared');
  const removed=(previous?.matchIds||[]).filter(mid=>!snapshot.matches.some(m=>m.sourceMatchId===mid));
  // A changing schedule may move a match, but loss of a source match is ambiguous.
  // Preserve last good data and make the discrepancy visible for review.
  if(removed.length)throw Error('itf_oop_matches_disappeared:'+removed.join(','));
  const affected=new Set(previous?.buckets||[]);
  for(const row of snapshot.matches)for(const team of row.teams)for(const p of team.players)if(p.officialId)affected.add(oopBucket(p.officialId));
  const byPlayer=new Map();for(const row of snapshot.matches)for(const player of new Set(row.teams.flatMap(t=>t.players.map(p=>p.officialId)).filter(Boolean))){const list=byPlayer.get(player)||[];list.push(row);byPlayer.set(player,list);}
  const bucketHashes={};for(const b of affected)bucketHashes[b]=contentHash([...byPlayer].filter(([id])=>oopBucket(id)===b).sort(([a],[b])=>a.localeCompare(b)));
  const changed=[...affected].filter(b=>previous?.bucketHashes?.[b]!==bucketHashes[b]).sort((a,b)=>a-b);
  for(let i=0;i<changed.length;i+=8)await Promise.all(changed.slice(i,i+8).map(b=>this.bucket(b)));
  for(const b of changed)for(const rows of Object.values(this.cache.get(b).players))for(const old of rows){
   if(old.competitionId!==id||old.status!=='completed')continue;
   const next=snapshot.matches.find(m=>m.sourceMatchId===old.sourceMatchId);if(next&&next.status!=='completed')throw Error('itf_oop_completed_result_disappeared');
  }
  for(const b of changed){
   const current=await this.bucket(b),next={version:1,players:{}};
   for(const [player,rows] of Object.entries(current.players)){const keep=rows.filter(row=>row.competitionId!==id);if(keep.length)next.players[player]=keep;}
   for(const [player,rows] of byPlayer)if(oopBucket(player)===b)next.players[player]=[...(next.players[player]||[]),...rows];
   if(contentHash(current)!==contentHash(next)){
    this.cache.set(b,next);this.dirty.add(b);
   }
  }
  this.state.competitions[id]={hash,status:snapshot.days.length?'complete':'unpublished',days:snapshot.days.map(d=>d.id),matches:snapshot.matches.length,matchIds:snapshot.matches.map(m=>m.sourceMatchId),buckets:[...affected].sort((a,b)=>a-b),bucketHashes};
  if(!this.defer)await this.flush();return true;
 }
 async flush(){const ids=[...this.dirty];for(let i=0;i<ids.length;i+=8)await Promise.all(ids.slice(i,i+8).map(async b=>{const next=this.cache.get(b);await this.store.put(oopBucketKey(this.mode,b),next);this.writes++;const verified=await this.store.get(oopBucketKey(this.mode,b));if(contentHash(verified)!==contentHash(next))throw Error('itf_oop_r2_readback_failed');}));this.dirty.clear();}
 async checkpoint(){await this.flush();const key=`${ITF_OOP_PREFIX}/${this.mode}/checkpoint.json`,previous=await this.store.get(key);if(contentHash(previous)!==contentHash(this.state)){await this.store.put(key,this.state);this.writes++;}}
}
