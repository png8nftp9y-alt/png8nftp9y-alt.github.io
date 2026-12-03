// Headers in D1 select the immutable version. R2 carries only its verified content.
export function itfDrawObjectKey(drawKey,hash){
 if(typeof drawKey!=='string'||!drawKey||drawKey.length>512||!/^[a-f0-9]{64}$/.test(hash))throw Error('itf_draw_r2_invalid_identity');
 return 'itf/draw-documents/v1/'+hash+'/'+encodeURIComponent(drawKey)+'.json';
}
const defaultErrors={chunks:'draw_document_incomplete',integrity:'draw_document_integrity'};
export async function readItfDrawText(db,version,{archive,errors={},onStorage}={}){
 const codes={...defaultErrors,...errors},expectedChunks=Number(version.chunk_count),expectedBytes=Number(version.content_bytes);
 if(!Number.isSafeInteger(expectedChunks)||expectedChunks<1)throw Error(codes.chunks);
 if(!Number.isSafeInteger(expectedBytes)||expectedBytes<1)throw Error(codes.integrity);
 let bytes,storage='d1';
 if(archive){
  const object=await archive.get(itfDrawObjectKey(version.draw_key,version.content_sha256));
  if(object){
   const value=await object.json();
   if(value?.version!==1||value.drawKey!==version.draw_key||value.sha256!==version.content_sha256||value.bytes!==expectedBytes||value.encoding!=='gzip-base64'||typeof value.encoded!=='string')throw Error('itf_draw_r2_object_identity');
   const binary=atob(value.encoded),compressed=Uint8Array.from(binary,c=>c.charCodeAt(0));
   bytes=new Uint8Array(await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
   storage='r2';
  }
 }
 // Missing R2 is allowed only while new acquisitions still publish to D1.
 // R2 access/corruption failures must never fall back or hide missing evidence.
 if(!bytes){
  const chunks=[];
  for(;;){
   const page=(await db.prepare('SELECT chunk_index,content FROM itf_draw_document_chunks WHERE draw_key=? AND content_sha256=? AND chunk_index>=? ORDER BY chunk_index LIMIT 8').bind(version.draw_key,version.content_sha256,chunks.length).all()).results||[];
   if(page.length>8||chunks.length+page.length>expectedChunks||page.some((x,i)=>Number(x.chunk_index)!==chunks.length+i||typeof x.content!=='string'))throw Error(codes.chunks);
   chunks.push(...page);if(page.length<8)break;
  }
  if(chunks.length!==expectedChunks)throw Error(codes.chunks);
  bytes=new TextEncoder().encode(chunks.map(x=>x.content).join(''));
 }
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
 if(bytes.length!==expectedBytes||hash!==version.content_sha256)throw Error(codes.integrity);
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);JSON.parse(text);
 onStorage?.(storage);return text;
}
