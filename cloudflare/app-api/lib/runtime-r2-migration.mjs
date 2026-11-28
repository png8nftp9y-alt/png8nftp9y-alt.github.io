// D1_WRITE_POLICY: incremental. Only exact verified immutable versions may be removed.
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {RUNTIME_DOCUMENT_FILES,releasePlan} from './runtime-document-plan.mjs';
import {runtimeDocumentReader} from './runtime-document-reader.mjs';
import {ensureRuntimeR2Version,verifyRuntimeR2Object} from './runtime-r2-publish.mjs';
import {buildIncrementalSyncPlan} from './d1-incremental-sync.mjs';
const quote=x=>"'"+String(x).replaceAll("'","''")+"'";
export async function activateRuntimeR2({query,db,archive,workerCapability}){
 if(workerCapability!=='r2-v1')throw Error('runtime_r2_worker_not_ready');
 const reader=runtimeDocumentReader(db,archive),release=await reader.release(),documents=[];
 for(const r of release.documents){
  const value=await reader.get(r.path),json=JSON.stringify(value),hash=createHash('sha256').update(json).digest('hex');
  if(hash!==r.hash)throw Error('runtime_r2_activation_content_changed');
  // Reuse source compression; R2 object identity is the uncompressed SHA-256.
  const {encodeDocument}=await import('./runtime-document-plan.mjs');const document=encodeDocument(r.path,value);
  await ensureRuntimeR2Version(archive,document);documents.push(document);
 }
 // Retain the old full release manifest privately for a deliberate rollback.
 const old=(await query("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'"))[0]?.value;
 if(!old||JSON.parse(old).fingerprint!==release.fingerprint)throw Error('runtime_r2_activation_release_changed');
 await archive.put('runtime/documents/v1/releases/'+release.fingerprint+'.json',old);
 const plan=releasePlan(documents,release.sourceCommit,old,{storage:'r2'});
 for(const sql of plan.sql)await query(sql);
 const expected=plan.changed?plan.value:old;
 if((await query("SELECT value FROM app_state WHERE key='runtimeDocumentRelease'"))[0]?.value!==expected)throw Error('runtime_r2_activation_pointer_conflict');
 const current=(await query("SELECT value FROM app_state WHERE key='runtimeDocumentStorage'"))[0]?.value;
 const changes=buildIncrementalSyncPlan({current:current?[{key:'runtimeDocumentStorage',value:current}]:[],incoming:[{key:'runtimeDocumentStorage',value:'r2-v1'}],keyOf:r=>r.key,sourceComplete:true});
 if(changes.inserts.length||changes.updates.length)await query("INSERT INTO app_state(key,value,updated_at) VALUES('runtimeDocumentStorage','r2-v1',datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE value IS NOT excluded.value");
 return{documents:documents.length,storage:'r2',previousRelease:release.fingerprint};
}
export async function archiveRuntimeBatch({query,archive,cursor=['',''],limit=20,prune=false,now=Date.now(),graceMs=24*60*60*1000}){
 if(!Array.isArray(cursor)||cursor.length!==2||!Number.isInteger(limit)||limit<1||limit>100||graceMs<24*60*60*1000)throw Error('runtime_archive_arguments');
 const versions=await query('SELECT path,content_hash FROM runtime_document_chunks WHERE (path,content_hash)>(?,?) GROUP BY path,content_hash ORDER BY path,content_hash LIMIT ?',[...cursor,limit]);
 let copied=0;const candidates=[];
 for(const r of versions){
  if(!RUNTIME_DOCUMENT_FILES.includes(r.path))throw Error('runtime_archive_unknown_document');
  const rows=[];for(;;){const page=await query('SELECT seq,data FROM runtime_document_chunks WHERE path=? AND content_hash=? AND seq>=? ORDER BY seq LIMIT 16',[r.path,r.content_hash,rows.length]);if(page.some((x,i)=>x.seq!==rows.length+i))throw Error('runtime_archive_chunk_gap');rows.push(...page);if(page.length<16)break;}
  if(!rows.length)throw Error('runtime_archive_version_disappeared');
  const text=gunzipSync(Buffer.from(rows.map(x=>x.data).join(''),'base64'));
  if(createHash('sha256').update(text).digest('hex')!==r.content_hash)throw Error('runtime_archive_hash_mismatch');
  JSON.parse(text.toString('utf8'));
  const doc={path:r.path,hash:r.content_hash,bytes:text.length,chunks:rows.map(x=>x.data)};
  if(await ensureRuntimeR2Version(archive,doc))copied++;
  const verified=await verifyRuntimeR2Object(archive,doc);
  if(!verified)throw Error('runtime_archive_readback_missing');
  if(prune&&Number.isFinite(Date.parse(verified.archivedAt))&&now-Date.parse(verified.archivedAt)>=graceMs){
   candidates.push({path:r.path,hash:r.content_hash,chunks:rows.length,encodedBytes:rows.reduce((n,x)=>n+Buffer.byteLength(x.data),0),archivedAt:verified.archivedAt});
  }
 }
 return{cursor:versions.length?[versions.at(-1).path,versions.at(-1).content_hash]:cursor,done:versions.length<limit,examined:versions.length,copied,candidates};
}

// All network/object verification happens outside the writer queue. This short
// indexed DELETE rechecks the current release and target chunk counts in D1.
export function assertArchivedRuntimeCandidates(candidates,now=Date.now()){
 if(!Array.isArray(candidates))throw Error('runtime_prune_batch_invalid');
 for(const r of candidates){
  if(!RUNTIME_DOCUMENT_FILES.includes(r.path)||! /^[a-f0-9]{64}$/.test(r.hash)||!Number.isSafeInteger(r.chunks)||r.chunks<1||!Number.isSafeInteger(r.encodedBytes)||r.encodedBytes<1||!Number.isFinite(Date.parse(r.archivedAt))||now-Date.parse(r.archivedAt)<24*60*60*1000)throw Error('runtime_prune_unverified_or_too_recent');
 }
}
export async function removeArchivedRuntimeBatch({query,candidates,now=Date.now()}){
 assertArchivedRuntimeCandidates(candidates,now);
 if(candidates.length>20)throw Error('runtime_prune_batch_invalid');
 const plan=buildIncrementalSyncPlan({current:candidates,incoming:[],keyOf:r=>r.path+'|'+r.hash,sourceComplete:true,maxDeleted:20,maxDeletedRatio:1});
 if(!plan.deletes.length)return{removedVersions:0,removedContentBytes:0};
 const values=plan.deletes.map(()=>'(?,?,?)').join(','),params=plan.deletes.flatMap(r=>[r.path,r.hash,r.chunks]);
 const wanted='WITH wanted(path,hash,chunks) AS (VALUES '+values+') ';
 const counts=wanted+'SELECT w.path,w.hash,COUNT(c.seq) AS chunks FROM wanted w LEFT JOIN runtime_document_chunks c ON c.path=w.path AND c.content_hash=w.hash GROUP BY w.path,w.hash';
 const before=await query(counts,params);
 const sql=wanted+`DELETE FROM runtime_document_chunks WHERE (path,content_hash) IN (
 SELECT w.path,w.hash FROM wanted w WHERE w.chunks=(SELECT COUNT(*) FROM runtime_document_chunks c WHERE c.path=w.path AND c.content_hash=w.hash))
 AND NOT EXISTS(SELECT 1 FROM app_state s,json_each(s.value,'$.documents') d WHERE s.key='runtimeDocumentRelease' AND json_extract(d.value,'$.path')=runtime_document_chunks.path AND json_extract(d.value,'$.hash')=runtime_document_chunks.content_hash)
 AND EXISTS(SELECT 1 FROM app_state WHERE key='runtimeDocumentStorage' AND value='r2-v1')
 AND EXISTS(SELECT 1 FROM app_state WHERE key='runtimeDocumentRelease' AND json_type(value,'$.documents')='array' AND json_array_length(value,'$.documents')=23)`;
 await query(sql,params);
 const after=await query(counts,params);let removedVersions=0,removedContentBytes=0;
 for(const r of plan.deletes){const old=before.find(x=>x.path===r.path&&x.hash===r.hash),left=after.find(x=>x.path===r.path&&x.hash===r.hash);if(old?.chunks===r.chunks&&left?.chunks===0){removedVersions++;removedContentBytes+=r.encodedBytes;}}
 return{removedVersions,removedContentBytes};
}
