import {readItfDrawText} from './itf-draw-document-reader.mjs';
import {sqlString} from '../../../src/v3/itf-draw-document-d1.mjs';
// Existing CLI transports accept literal SQL; bind only this fixed indexed SELECT.
export function readCliItfDrawText(query,version,options={}){
 const db={prepare(sql){return{bind(...params){return{all:async()=>{
  let i=0;const literal=sql.replace(/\?/g,()=>{const v=params[i++];if(typeof v==='number'){if(!Number.isSafeInteger(v)||v<0)throw Error('invalid_draw_offset');return String(v)}return sqlString(v)});
  if(i!==params.length)throw Error('invalid_draw_parameters');
  return{results:await query(literal)};
 }}}}}};
 return readItfDrawText(db,version,{...options,errors:{integrity:'D1 content hash/size mismatch',...options.errors}});
}
