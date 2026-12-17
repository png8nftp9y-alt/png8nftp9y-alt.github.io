// R2-only publication of the exact literal rows in an already generated import plan.
import {createHash} from 'node:crypto';
import {MATCH_TABLES,archiveMatchDataPack,matchDataRowText,readMatchDataPack} from './match-data-r2-archive.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
export const MATCH_LIVE_HEAD='match-data/v3/live/head.json';
const receiptKey=id=>`match-data/v3/live/receipts/${id}.json`;
// SQL strings can contain quotes, semicolons and comments. Never split them with a regex.
export function* matchImportStatements(sql){
 let start=0,quote=false,line=false,block=false;
 for(let i=0;i<sql.length;i++){
  const c=sql[i],n=sql[i+1];
  if(line){if(c==='\n')line=false;continue;}
  if(block){if(c==='*'&&n==='/'){block=false;i++;}continue;}
  if(quote){if(c==="'"){if(n==="'")i++;else quote=false;}continue;}
  if(c==="'"){quote=true;continue;}
  if(c==='-'&&n==='-'){line=true;i++;continue;}
  if(c==='/'&&n==='*'){block=true;i++;continue;}
  if(c===';'){yield sql.slice(start,i);start=i+1;}
 }
 if(quote||block)throw Error('match_live_sql_incomplete');
 if(sql.slice(start).trim())yield sql.slice(start);
}
export function matchImportTokens(sql){
 const out=[];let i=0;
 while(i<sql.length){
  if(/\s/.test(sql[i])){i++;continue;}
  if(sql.startsWith('--',i)){const end=sql.indexOf('\n',i);i=end<0?sql.length:end+1;continue;}
  if(sql.startsWith('/*',i)){const end=sql.indexOf('*/',i+2);if(end<0)throw Error('match_live_sql_comment');i=end+2;continue;}
  if(sql[i]==="'"){const start=i;let value='',closed=false;i++;while(i<sql.length){if(sql[i]==="'"){if(sql[i+1]==="'"){value+="'";i+=2;continue;}i++;closed=true;break;}value+=sql[i++];}if(!closed)throw Error('match_live_sql_string');out.push({type:'string',value,start,end:i});continue;}
  const m=sql.slice(i).match(/^(?:[A-Za-z_][A-Za-z_0-9]*|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/);
  if(m){out.push({type:/^-?\d/.test(m[0])?'number':'word',value:m[0],start:i,end:i+m[0].length});i+=m[0].length;}else {out.push({type:'symbol',value:sql[i],start:i,end:i+1});i++;}
 }
 return out;
}
export function rowsFromMatchImport(sql,{onRow}={}){
 const rows=[];
 for(const statement of matchImportStatements(sql)){
  const t=matchImportTokens(statement),v=i=>t[i]?.value?.toLowerCase();let i=0;
  if(!['insert','replace','update','delete'].includes(v(0)))continue;
  if(v(0)==='delete')continue; // Deletes do not publish a new payload version.
  const mutation=v(i++);
  if(v(i)==='or')i+=2;
  if(v(i)==='into')i++;
  if(['\"','`','['].includes(v(i)))throw Error('match_live_quoted_target_unsupported');
  const table=v(i++);if(v(i)==='.')throw Error('match_live_qualified_target_unsupported');if(!Object.hasOwn(MATCH_TABLES,table))continue;
  if(!['insert','replace'].includes(mutation))throw Error('match_live_unsupported_mutation:'+table);
  if(v(i++)!=='(')throw Error('match_live_columns_required');
  const columns=[];
  do{if(t[i]?.type!=='word')throw Error('match_live_column');columns.push(v(i++));if(v(i)===')'){i++;break;}if(v(i++)!==',')throw Error('match_live_column');}while(i<t.length);
  const expected=MATCH_TABLES[table].columns;
  if(columns.length!==expected.length||new Set(columns).size!==columns.length||columns.some(c=>!expected.includes(c)))throw Error('match_live_column_set:'+table);
  const kind=v(i++);if(!['values','select'].includes(kind))throw Error('match_live_literals_required');
  if(kind==='values'&&v(i++)!=='(')throw Error('match_live_values');
  const row={};let payloadToken;
  for(let n=0;n<columns.length;n++){
   const token=t[i++];if(columns[n]==='payload')payloadToken=token;if(token?.type==='string')row[columns[n]]=token.value;
   else if(token?.type==='number'&&Number.isFinite(Number(token.value)))row[columns[n]]=Number(token.value);
   else if(token?.type==='word'&&token.value.toLowerCase()==='null')row[columns[n]]=null;
   else throw Error('match_live_nonliteral:'+table);
   if(n<columns.length-1&&v(i++)!==',')throw Error('match_live_value_count');
  }
  if(kind==='values'){if(v(i++)!==')'||v(i)===',')throw Error('match_live_multirow_unsupported');}
  else if(!['where','on',undefined].includes(v(i)))throw Error('match_live_select_expression');
  // Validates keys, complete scalar projection, JSON payload and size before any PUT.
  matchDataRowText(table,row);onRow?.({statement,table,row,payloadToken});rows.push({table,row});
 }
 return rows;
}
function validateReceipt(value,id){
 if(value?.version!==3||!Array.isArray(value.packs)||!Number.isSafeInteger(value.rows)||value.rows<1||!(value.previous===null||/^[a-f0-9]{64}$/.test(value.previous||'')))throw Error('match_live_receipt');
 const {id:stored,...content}=value;if(stored!==id||sha(JSON.stringify(content))!==id)throw Error('match_live_receipt_integrity');
 for(const p of value.packs)if(!Object.hasOwn(MATCH_TABLES,p.table)||!new RegExp('^match-data/v2/packs/'+p.table+'/[a-f0-9]{64}\\.json$').test(p.key||''))throw Error('match_live_receipt_pack');
 return value;
}
async function readHead(archive){const object=await archive.get(MATCH_LIVE_HEAD);if(!object)return null;const value=await object.json();if(value?.version!==3||!/^[a-f0-9]{64}$/.test(value.id||''))throw Error('match_live_head');return value.id;}
// All production importers share courtwatch-d1-writes, so the head update is serialized.
export async function publishMatchImport({sqlTexts,archive,onArchivedRow}){
 const groups=new Map(Object.keys(MATCH_TABLES).map(t=>[t,new Map()]));
 for(const sql of sqlTexts)for(const {table,row} of rowsFromMatchImport(sql)){const text=matchDataRowText(table,row);groups.get(table).set(text,row);}
 const count=[...groups.values()].reduce((n,g)=>n+g.size,0);
 if(!count)return{rows:0,packs:0,packsWritten:0};
 const previous=await readHead(archive),packs=[];let packsWritten=0;
 for(const [table,group] of groups){
  // Deterministic independent packs: unchanged chunks are GET-only, including retries.
  const texts=[...group.keys()].sort();let batch=[],ids=new Set(),bytes=0;
  const flush=async()=>{if(!batch.length)return;const p=await archiveMatchDataPack({table,rowTexts:batch,previous:null,archive});packs.push({table,key:p.key});packsWritten+=Number(p.copied);for(const item of p.rows)await onArchivedRow?.({table,row:item.row,pack:p.key});batch=[];ids=new Set();bytes=0;};
  for(const text of texts){const row=group.get(text),id=JSON.stringify(MATCH_TABLES[table].keys.map(k=>row[k]));if(batch.length>=50||bytes+Buffer.byteLength(text)>1024*1024||ids.has(id))await flush();batch.push(text);ids.add(id);bytes+=Buffer.byteLength(text);}
  await flush();
 }
 // An identical last plan needs no receipt/head PUT. Packs were still read and verified.
 if(previous){const object=await archive.get(receiptKey(previous));if(!object)throw Error('match_live_receipt_missing');const old=validateReceipt(await object.json(),previous);if(JSON.stringify(old.packs)===JSON.stringify(packs)&&old.rows===count)return{rows:count,packs:packs.length,packsWritten,reused:true};}
 const content={version:3,previous,packs,rows:count},id=sha(JSON.stringify(content)),value={...content,id};
 await archive.put(receiptKey(id),JSON.stringify(value));const stored=await archive.get(receiptKey(id));if(!stored)throw Error('match_live_receipt_missing');validateReceipt(await stored.json(),id);
 await archive.put(MATCH_LIVE_HEAD,JSON.stringify({version:3,id}));if(await readHead(archive)!==id)throw Error('match_live_head_readback');
 return{rows:count,packs:packs.length,packsWritten,receipt:id};
}
export async function liveMatchHashes({archive,table}){
 const hashes=new Set(),seen=new Set(),seenPacks=new Set();let id=await readHead(archive);
 while(id){if(seen.has(id))throw Error('match_live_receipt_cycle');seen.add(id);const object=await archive.get(receiptKey(id));if(!object)throw Error('match_live_receipt_missing');const value=validateReceipt(await object.json(),id);
  for(const pack of value.packs)if(pack.table===table&&!seenPacks.has(pack.key)){seenPacks.add(pack.key);const proof=await readMatchDataPack({archive,table,key:pack.key});for(const row of proof.rows)hashes.add(row.sha256);}
  id=value.previous;
 }
 return hashes;
}
