// Immutable content first, verified readback second, conditional D1 headers last.
// D1_WRITE_POLICY: incremental. documentSQL keeps existing immutable insert semantics.
import {gzipSync} from 'node:zlib';
import {documentSQL,verifyDocumentText} from '../../../src/v3/itf-draw-document-d1.mjs';
import {readItfDrawText,itfDrawObjectKey} from './itf-draw-document-reader.mjs';
import {privateR2Client} from './private-r2-client.mjs';
export function itfDrawStorageMode(value=process.env.ITF_DRAW_STORAGE||'d1'){
 if(!['d1','r2-v1'].includes(value))throw Error('itf_draw_storage_mode_invalid');return value;
}
export function itfDrawVersion(row){return{draw_key:row.drawKey,content_sha256:row.sha256,competition_id:row.competitionId,event:row.event,chunk_count:row.chunkCount,content_bytes:row.bytes,player_count:row.playerCount,match_count:row.matchCount};}
export async function publishItfDraw(row,archive=privateR2Client()){
 const text=row.chunks.join(''),version=itfDrawVersion(row);
 if(row.chunks.length!==row.chunkCount)throw Error('itf_draw_r2_source_chunks_missing');
 verifyDocumentText(row,version,text);
 const key=itfDrawObjectKey(row.drawKey,row.sha256),existing=await archive.get(key);
 let object=existing,copied=false;
 if(!object){
  await archive.put(key,JSON.stringify({version:1,drawKey:row.drawKey,sha256:row.sha256,bytes:row.bytes,encoding:'gzip-base64',encoded:gzipSync(Buffer.from(text)).toString('base64'),archivedAt:new Date().toISOString()}));
  object=await archive.get(key);copied=true;
 }
 if(!object)throw Error('itf_draw_r2_readback_missing');
 const read=await readItfDrawText({prepare(){throw Error('itf_draw_r2_readback_must_not_fall_back_to_d1')}},version,{archive:{get:async()=>object}});
 if(read!==text)throw Error('itf_draw_r2_readback_mismatch');
 // Preserve the real chunk_count in the header, but generate no content rows.
 return{key,copied,sql:documentSQL({...row,chunks:[]})};
}
export async function itfDocumentStorageSQL(row,{mode=itfDrawStorageMode(),archive}={}){
 if(itfDrawStorageMode(mode)==='d1')return documentSQL(row);
 return(await publishItfDraw(row,archive)).sql;
}
