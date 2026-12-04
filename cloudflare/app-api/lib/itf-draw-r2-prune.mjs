// D1_WRITE_POLICY: incremental. Exact verified ITF content only; headers never mutate.
import {buildIncrementalSyncPlan} from './d1-incremental-sync.mjs';
import {readItfDrawText} from './itf-draw-document-reader.mjs';
export const ITF_PRUNE_DATABASE='cc3b23ac-7f90-4a4d-9ec3-44f0f22e6fda';
const forbiddenD1={prepare(){throw Error('itf_prune_r2_content_required')}};
export const MAX_PRUNE_PAYLOAD=750000;
export async function planItfDrawRemoval({query,archive,drawKey,hash}){
 const headers=await query('SELECT chunk_count,content_bytes FROM itf_draw_documents WHERE draw_key=? AND content_sha256=? UNION ALL SELECT chunk_count,content_bytes FROM itf_draw_unverified_documents WHERE draw_key=? AND content_sha256=?',[drawKey,hash,drawKey,hash]);
 if(!headers.length)return {skip:'missing_header'};
 const version={draw_key:drawKey,content_sha256:hash,...headers[0]};
 if(headers.some(h=>Number(h.chunk_count)!==Number(version.chunk_count)||Number(h.content_bytes)!==Number(version.content_bytes)))throw Error('itf_prune_header_conflict');
 const text=await readItfDrawText(forbiddenD1,version,{archive});
 const chunks=[];
 for(;;){const page=await query('SELECT chunk_index,content FROM itf_draw_document_chunks WHERE draw_key=? AND content_sha256=? AND chunk_index>=? ORDER BY chunk_index LIMIT 8',[drawKey,hash,chunks.length]);
  if(page.some((r,i)=>Number(r.chunk_index)!==chunks.length+i||typeof r.content!=='string'))throw Error('itf_prune_chunk_gap');
  chunks.push(...page);if(page.length<8)break;
 }
 if(chunks.length!==Number(version.chunk_count)||chunks.map(c=>c.content).join('')!==text)throw Error('itf_prune_source_changed_or_incomplete');
 const candidate={drawKey,hash,bytes:Number(version.content_bytes),lengths:chunks.map(c=>c.content.length)};
 candidate.payloadBytes=Buffer.byteLength(JSON.stringify({...candidate,chunks:chunks.map(c=>c.content)}))+64;
 if(candidate.payloadBytes>MAX_PRUNE_PAYLOAD)return{skip:'oversized_version'};
 return {candidate};
}
export function assertItfPrunePlan(plan,{now=Date.now(),runId}={}){
 if(plan?.version!==1||plan.databaseId!==ITF_PRUNE_DATABASE||!Array.isArray(plan.candidates)||plan.complete!==true||!Number.isFinite(Date.parse(plan.verifiedAt))||Date.parse(plan.verifiedAt)>now||now-Date.parse(plan.verifiedAt)>6*60*60*1000||!runId||plan.runId!==runId)throw Error('itf_prune_invalid_or_stale_plan');
 for(const c of plan.candidates){
  if(typeof c.drawKey!=='string'||!c.drawKey||c.drawKey.length>512||!/^[a-f0-9]{64}$/.test(c.hash)||!Number.isSafeInteger(c.bytes)||c.bytes<1||!Number.isSafeInteger(c.payloadBytes)||c.payloadBytes<1||c.payloadBytes>MAX_PRUNE_PAYLOAD||!Array.isArray(c.lengths)||!c.lengths.length||c.lengths.some(n=>!Number.isSafeInteger(n)||n<0)||c.lengths.reduce((a,b)=>a+b,0)>c.bytes)throw Error('itf_prune_invalid_candidate');
 }
 buildIncrementalSyncPlan({current:[],incoming:plan.candidates,keyOf:c=>JSON.stringify([c.drawKey,c.hash]),sourceComplete:true});
}
export async function hydrateItfPruneCandidate(candidate,archive){
 const text=await readItfDrawText(forbiddenD1,{draw_key:candidate.drawKey,content_sha256:candidate.hash,content_bytes:candidate.bytes,chunk_count:candidate.lengths.length},{archive});
 const chunks=[];let offset=0;
 for(const length of candidate.lengths){chunks.push(text.slice(offset,offset+length));offset+=length;}
 if(offset!==text.length)throw Error('itf_prune_chunk_lengths_changed');
 return {...candidate,chunks};
}
// MATERIALIZED eligibility freezes the complete version before any row is removed.
// Compare every exact chunk, not merely its count or the SHA written in the key.
export const ITF_PRUNE_DELETE_SQL=`WITH wanted AS MATERIALIZED (
 SELECT json_extract(value,'$.drawKey') AS draw_key,json_extract(value,'$.hash') AS hash,
 json_extract(value,'$.bytes') AS bytes,json_extract(value,'$.chunks') AS chunks FROM json_each(?)
),eligible AS MATERIALIZED (
 SELECT w.draw_key,w.hash FROM wanted w
 WHERE (EXISTS(SELECT 1 FROM itf_draw_documents d WHERE d.draw_key=w.draw_key AND d.content_sha256=w.hash AND d.content_bytes=w.bytes AND d.chunk_count=json_array_length(w.chunks))
 OR EXISTS(SELECT 1 FROM itf_draw_unverified_documents d WHERE d.draw_key=w.draw_key AND d.content_sha256=w.hash AND d.content_bytes=w.bytes AND d.chunk_count=json_array_length(w.chunks)))
 AND NOT EXISTS(SELECT 1 FROM itf_draw_documents d WHERE d.draw_key=w.draw_key AND d.content_sha256=w.hash AND (d.content_bytes<>w.bytes OR d.chunk_count<>json_array_length(w.chunks)))
 AND NOT EXISTS(SELECT 1 FROM itf_draw_unverified_documents d WHERE d.draw_key=w.draw_key AND d.content_sha256=w.hash AND (d.content_bytes<>w.bytes OR d.chunk_count<>json_array_length(w.chunks)))
 AND json_array_length(w.chunks)=(SELECT COUNT(*) FROM itf_draw_document_chunks c WHERE c.draw_key=w.draw_key AND c.content_sha256=w.hash)
 AND NOT EXISTS(SELECT 1 FROM json_each(w.chunks) j LEFT JOIN itf_draw_document_chunks c ON c.draw_key=w.draw_key AND c.content_sha256=w.hash AND c.chunk_index=CAST(j.key AS INTEGER) WHERE c.content IS NOT j.value)
)
DELETE FROM itf_draw_document_chunks WHERE (draw_key,content_sha256) IN (SELECT draw_key,hash FROM eligible)
RETURNING draw_key,content_sha256,chunk_index`;
export async function removeItfDrawBatch({query,archive,candidates}){
 if(!Array.isArray(candidates)||candidates.length>10)throw Error('itf_prune_invalid_batch');
 const plan=buildIncrementalSyncPlan({current:candidates,incoming:[],keyOf:c=>JSON.stringify([c.drawKey,c.hash]),sourceComplete:true,maxDeleted:10,maxDeletedRatio:1});
 if(!plan.deletes.length)return{removedVersions:0,removedContentBytes:0,blocked:[]};
 const hydrated=[];for(const c of plan.deletes)hydrated.push(await hydrateItfPruneCandidate(c,archive));
 const payload=JSON.stringify(hydrated);
 if(Buffer.byteLength(payload)>MAX_PRUNE_PAYLOAD)throw Error('itf_prune_payload_too_large');
 const deleted=await query(ITF_PRUNE_DELETE_SQL,[payload]);
 let removedVersions=0,removedContentBytes=0;const blocked=[];
 for(const c of hydrated){const rows=deleted.filter(r=>r.draw_key===c.drawKey&&r.content_sha256===c.hash);
  if(rows.length===c.chunks.length){removedVersions++;removedContentBytes+=c.bytes;}else{if(rows.length)throw Error('itf_prune_partial_version');blocked.push({drawKey:c.drawKey,hash:c.hash});}}
 return{removedVersions,removedContentBytes,blocked};
}
