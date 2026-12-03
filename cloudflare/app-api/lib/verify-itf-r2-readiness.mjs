// D1_READ_ONLY: guarded. Exercise the application reader with D1 content disabled.
import {readItfDrawText} from './itf-draw-document-reader.mjs';
export const headerTables=['itf_draw_documents','itf_draw_unverified_documents'];
export async function verifyItfR2Page({query,archive,table,cursor=['',''],limit=10}){
 if(!headerTables.includes(table)||(!Array.isArray(cursor)||cursor.length!==2||cursor.some(x=>typeof x!=='string'))||!Number.isSafeInteger(limit)||limit<1||limit>20)throw Error('itf_readiness_invalid_page');
 const rows=await query(`SELECT draw_key,content_sha256,chunk_count,content_bytes FROM ${table} WHERE (draw_key,content_sha256)>(?,?) ORDER BY draw_key,content_sha256 LIMIT ?`,[...cursor,limit]);
 const forbiddenD1={prepare(){throw Error('itf_readiness_d1_content_forbidden')}};
 let bytes=0;
 for(const row of rows){let storage='';await readItfDrawText(forbiddenD1,row,{archive,onStorage:s=>storage=s});if(storage!=='r2')throw Error('itf_readiness_requires_r2');bytes+=Number(row.content_bytes);}
 return {verified:rows.length,bytes,cursor:rows.length?[rows.at(-1).draw_key,rows.at(-1).content_sha256]:cursor,done:rows.length<limit};
}
