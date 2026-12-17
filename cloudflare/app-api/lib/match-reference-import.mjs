// SQL preparation only: immutable R2 readback precedes any reference transport.
import {createHash} from 'node:crypto';
import {publishMatchImport,rowsFromMatchImport,matchImportStatements,matchImportTokens} from './match-data-live-r2.mjs';
import {matchReference} from './match-data-r2-reader.mjs';
import {matchDataRowText} from './match-data-r2-format.mjs';
export const payloadHash=value=>createHash('sha256').update(value).digest('hex');
const esc=value=>"'"+value.replaceAll("'","''")+"'";
export async function referencePayload(table,row,pack){
 const value=JSON.parse(row.payload);
 if(!value||Array.isArray(value)||typeof value!=='object'||Object.hasOwn(value,'__cwMatchR2')||value.kind==='courtwatch-match-r2')throw Error('match_reference_source_payload');
 // Keep scalar SQL filters/freshness fields. ITF repair queries also seek native IDs in teams.
 const projected=Object.fromEntries(Object.entries(value).filter(([,v])=>v===null||typeof v!=='object'));
 if(Array.isArray(value.teams))projected.teams=value.teams.map(team=>({players:(team.players||[]).map(p=>Object.fromEntries(['id','playerId'].filter(k=>Object.hasOwn(p,k)).map(k=>[k,p[k]])))}));
 projected.__cwMatchR2={reference:await matchReference(table,row,{pack}),payloadSha256:payloadHash(row.payload)};
 return JSON.stringify(projected);
}
function transform(sql,references){
 let out='';
 for(const statement of matchImportStatements(sql)){
  const edits=[],rows=rowsFromMatchImport(statement),t=matchImportTokens(statement),v=i=>t[i]?.value?.toLowerCase();
  rowsFromMatchImport(statement,{onRow:({table,row,payloadToken})=>{const payload=references.get(matchDataRowText(table,row));if(!payload)throw Error('match_reference_missing_proof');edits.push({start:payloadToken.start,end:payloadToken.end,text:esc(payload)});}});
  // Only match statements and TE's explicit match-change guard may change payload predicates.
  const guarded=rows.length>0||/\bINSERT\s+OR\s+IGNORE\s+INTO\s+tennis_europe_changed_matches\b/i.test(statement);
  if(guarded)for(let i=0;i<t.length;i++)if(v(i)==='payload'){
   const start=v(i-1)==='.'?i-2:i,lhs=statement.slice(t[start].start,t[i].end);
   if(v(i+1)==='is'&&v(i+2)==='not'&&v(i+3)==='excluded'&&v(i+4)==='.'&&v(i+5)==='payload'){
    const old=statement.slice(t[start].start,t[i+5].end),h=`json_extract(${lhs},'$.__cwMatchR2.payloadSha256')`,next="json_extract(excluded.payload,'$.__cwMatchR2.payloadSha256')";
    if(rows.length!==1)throw Error('match_reference_statement_rows');
    edits.push({start:t[start].start,end:t[i+5].end,text:`(${old} AND ${lhs} IS NOT ${esc(rows[0].row.payload)} AND NOT (${h} IS NOT NULL AND ${h} IS ${next}))`});i+=5;
   }else if(['=','is'].includes(v(i+1))&&t[i+2]?.type==='string'){
    // Parent acceptance guard: either legacy exact JSON or the same original payload hash.
    const literal=t[i+2],original=statement.slice(t[start].start,literal.end);
    edits.push({start:t[start].start,end:literal.end,text:`(${original} OR json_extract(${lhs},'$.__cwMatchR2.payloadSha256')=${esc(payloadHash(literal.value))})`});i+=2;
   }
  }
  edits.sort((a,b)=>a.start-b.start);let pos=0,converted='';
  for(const e of edits){if(e.start<pos)throw Error('match_reference_sql_overlap');converted+=statement.slice(pos,e.start)+e.text;pos=e.end;}
  out+=converted+statement.slice(pos)+';';
 }
 return out;
}
export async function prepareMatchReferenceImport({sqlTexts,archive}){
 // Validate all payload shapes before the first R2 operation.
 for(const sql of sqlTexts)for(const {table,row} of rowsFromMatchImport(sql)){
  const value=JSON.parse(row.payload);if(!value||Array.isArray(value)||typeof value!=='object'||Object.hasOwn(value,'__cwMatchR2')||value.kind==='courtwatch-match-r2')throw Error('match_reference_source_payload');
 }
 const references=new Map();
 const proof=await publishMatchImport({sqlTexts,archive,onArchivedRow:async({table,row,pack})=>references.set(matchDataRowText(table,row),await referencePayload(table,row,pack))});
 return{proof:{...proof,sourcePayloadBytes:[...references.keys()].reduce((n,t)=>n+Buffer.byteLength(JSON.parse(t).row.payload),0),referencePayloadBytes:[...references.values()].reduce((n,p)=>n+Buffer.byteLength(p),0)},sqlTexts:proof.rows?sqlTexts.map(sql=>transform(sql,references)):sqlTexts};
}
