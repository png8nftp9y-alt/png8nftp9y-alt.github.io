// D1_READ_ONLY: guarded. This stage never changes readers, headers or D1 content.
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
const sha=text=>createHash('sha256').update(text).digest('hex');
export const ITF_DRAW_ARCHIVE_CHECKPOINT='itf/draw-documents/v1/progress/archive.json';
export function drawArchiveKey(drawKey,hash){
 if(typeof drawKey!=='string'||!drawKey||drawKey.length>512||!/^[a-f0-9]{64}$/.test(hash))throw Error('itf_archive_invalid_identity');
 return 'itf/draw-documents/v1/'+hash+'/'+encodeURIComponent(drawKey)+'.json';
}
function verifyObject(object,drawKey,hash,text){
 if(object?.version!==1||object.drawKey!==drawKey||object.sha256!==hash||object.encoding!=='gzip-base64'||typeof object.encoded!=='string'||!Number.isSafeInteger(object.bytes)||object.bytes<1)throw Error('itf_archive_object_identity');
 const decoded=gunzipSync(Buffer.from(object.encoded,'base64')).toString('utf8');
 if(Buffer.byteLength(decoded)!==object.bytes||sha(decoded)!==hash||decoded!==text)throw Error('itf_archive_object_integrity');
 JSON.parse(decoded);return object;
}
export async function archiveDrawVersion({query,archive,drawKey,hash}){
 const key=drawArchiveKey(drawKey,hash),chunks=[];
 for(;;){
  const page=await query('SELECT chunk_index,content FROM itf_draw_document_chunks WHERE draw_key=? AND content_sha256=? AND chunk_index>=? ORDER BY chunk_index LIMIT 8',[drawKey,hash,chunks.length]);
  if(page.length>8||page.some((r,i)=>Number(r.chunk_index)!==chunks.length+i||typeof r.content!=='string'))throw Error('itf_archive_chunks_incomplete');
  chunks.push(...page);if(page.length<8)break;
 }
 const text=chunks.map(r=>r.content).join('');
 if(!chunks.length||sha(text)!==hash)throw Error('itf_archive_source_integrity');
 JSON.parse(text);
 const headers=await query('SELECT chunk_count,content_bytes FROM itf_draw_documents WHERE draw_key=? AND content_sha256=? UNION ALL SELECT chunk_count,content_bytes FROM itf_draw_unverified_documents WHERE draw_key=? AND content_sha256=?',[drawKey,hash,drawKey,hash]);
 if(headers.some(r=>Number(r.chunk_count)!==chunks.length||Number(r.content_bytes)!==Buffer.byteLength(text)))throw Error('itf_archive_header_mismatch');
 const prior=await archive.get(key);let copied=false;
 if(prior)verifyObject(await prior.json(),drawKey,hash,text);
 else{
  const object={version:1,drawKey,sha256:hash,bytes:Buffer.byteLength(text),encoding:'gzip-base64',encoded:gzipSync(Buffer.from(text)).toString('base64'),archivedAt:new Date().toISOString()};
  await archive.put(key,JSON.stringify(object));copied=true;
  const saved=await archive.get(key);if(!saved)throw Error('itf_archive_readback_missing');
  verifyObject(await saved.json(),drawKey,hash,text);
 }
 return {copied,bytes:Buffer.byteLength(text),withoutHeader:headers.length===0};
}
export async function archiveDrawBatch({query,archive,cursor=['',''],limit=10}){
 if(!Array.isArray(cursor)||cursor.length!==2||cursor.some(x=>typeof x!=='string')||!Number.isSafeInteger(limit)||limit<1||limit>20)throw Error('itf_archive_invalid_cursor');
 const versions=await query('SELECT draw_key,content_sha256 FROM itf_draw_document_chunks WHERE (draw_key,content_sha256)>(?,?) GROUP BY draw_key,content_sha256 ORDER BY draw_key,content_sha256 LIMIT ?',[...cursor,limit]);
 let copied=0,bytes=0,withoutHeader=0;
 for(const row of versions){const result=await archiveDrawVersion({query,archive,drawKey:row.draw_key,hash:row.content_sha256});copied+=Number(result.copied);bytes+=result.bytes;withoutHeader+=Number(result.withoutHeader);}
 const last=versions.at(-1);
 return{cursor:last?[last.draw_key,last.content_sha256]:cursor,examined:versions.length,copied,bytes,withoutHeader,done:versions.length<limit};
}
export async function archiveDrawProgress(query,cursor){
 const rows=await query('SELECT COUNT(*) AS total,COALESCE(SUM((draw_key,content_sha256)<=(?,?)),0) AS completed FROM (SELECT draw_key,content_sha256 FROM itf_draw_document_chunks GROUP BY draw_key,content_sha256)',cursor);
 const total=Number(rows[0]?.total),completed=Number(rows[0]?.completed);
 if(!Number.isSafeInteger(total)||!Number.isSafeInteger(completed)||completed<0||completed>total)throw Error('itf_archive_invalid_progress');
 return{total,completed,remaining:total-completed,percent:total?Number((100*completed/total).toFixed(2)):100};
}
