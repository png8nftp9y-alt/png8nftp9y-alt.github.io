// D1_WRITE_POLICY: incremental. Four fixed targets, exact CAS, verified R2 first.
import {buildIncrementalSyncPlan} from '../../cloudflare/app-api/lib/d1-incremental-sync.mjs';
import {MATCH_TABLES,matchDataRowText,matchRowIdentity} from '../../cloudflare/app-api/lib/match-data-r2-format.mjs';
import {prepareMatchReferenceImport,payloadHash} from '../../cloudflare/app-api/lib/match-reference-import.mjs';
import {rowsFromMatchImport} from '../../cloudflare/app-api/lib/match-data-live-r2.mjs';
import {createMatchPayloadHydrator} from '../../cloudflare/app-api/lib/match-data-r2-hydration.mjs';
import {createMatchR2Reader,validateMatchReference} from '../../cloudflare/app-api/lib/match-data-r2-reader.mjs';
export const MATCH_CANARY_PLAN='match-data/v4/progress/reference-canary.json';
const tables=Object.keys(MATCH_TABLES),esc=x=>x===null?'NULL':typeof x==='number'?String(x):"'"+x.replaceAll("'","''")+"'";
const tagged=row=>{const p=JSON.parse(row.payload);return p?.kind==='courtwatch-match-r2'||p&&Object.hasOwn(p,'__cwMatchR2');};
const key=(table,row)=>table+'|'+JSON.stringify(matchRowIdentity(table,row));
function validatePlan(plan){
 if(plan?.version!==1||!Array.isArray(plan.targets)||plan.targets.length!==4)throw Error('match_canary_plan');
 const seen=new Set();for(const t of plan.targets){if(!tables.includes(t.table)||seen.has(t.table)||!t.reference)throw Error('match_canary_plan');validateMatchReference(t.reference);if(t.reference.table!==t.table)throw Error('match_canary_plan');seen.add(t.table);}return plan;
}
export async function runMatchReferenceCanary({query,archive,applicationProbe,onProgress=()=>{}}){
 const hydrate=createMatchPayloadHydrator(archive),reader=createMatchR2Reader(archive),report={status:'running',limit:4,selected:0,converted:0,verified:0,reconciled:0,rolledBack:0,tables:{}};
 const one=async(table,keys)=>{const d=MATCH_TABLES[table],rows=await query(`SELECT ${d.columns.join(',')} FROM ${table} WHERE ${d.keys.map(k=>k+' IS ?').join(' AND ')} LIMIT 1`,keys);if(rows.length!==1)throw Error('match_canary_current_row_missing');return rows[0];};
 async function canonical(table,row){matchDataRowText(table,row);const copy=(await hydrate([row]))[0];if(Buffer.byteLength(copy.payload)>512*1024)throw Error('match_canary_payload_budget');return copy;}
 const changed=[];
 try{
  let plan;const saved=await archive.get(MATCH_CANARY_PLAN);
  if(saved)plan=validatePlan(await saved.json());
  else{
   const first=async(table,where='',params=[])=>{const d=MATCH_TABLES[table],rows=await query(`SELECT ${d.columns.join(',')} FROM ${table}${where?' WHERE '+where:''} ORDER BY ${d.keys.join(',')} LIMIT 1`,params);if(rows.length>1)throw Error('match_canary_selection_bound');return rows[0];};
   const m=await first('matches','id>=? AND id<?',['te|','te}']);if(!m||m.circuit!=='tennis-europe')throw Error('match_canary_te_sample_missing');
   const r=(await query(`SELECT ${MATCH_TABLES.results.columns.join(',')} FROM results WHERE id=? LIMIT 1`,['result:'+m.id]))[0]||await first('results');
   const s=(await query(`SELECT ${MATCH_TABLES.schedules.columns.join(',')} FROM schedules WHERE id=? LIMIT 1`,['oop:'+m.id]))[0]||await first('schedules');
   const p=await first('match_participants','match_id=?',[m.id]);if(!r||!s||!p)throw Error('match_canary_four_tables_required');
   const chosen={matches:m,results:r,schedules:s,match_participants:p},source=[];
   for(const table of tables){const row=await canonical(table,chosen[table]);source.push(`INSERT INTO ${table}(${MATCH_TABLES[table].columns.join(',')}) VALUES(${MATCH_TABLES[table].columns.map(k=>esc(row[k])).join(',')});`);}
   const prepared=await prepareMatchReferenceImport({sqlTexts:source,archive});
   plan=validatePlan({version:1,targets:prepared.sqlTexts.flatMap(sql=>rowsFromMatchImport(sql)).map(({table,row})=>({table,reference:JSON.parse(row.payload).__cwMatchR2.reference}))});
   await archive.put(MATCH_CANARY_PLAN,JSON.stringify(plan));const stored=await archive.get(MATCH_CANARY_PLAN);if(!stored||JSON.stringify(validatePlan(await stored.json()))!==JSON.stringify(plan))throw Error('match_canary_plan_readback');
  }
  const originals=[];
  for(const t of plan.targets){const row=await reader.read(t.reference),current=await one(t.table,t.reference.keys);if(matchDataRowText(t.table,await canonical(t.table,current))!==matchDataRowText(t.table,row))throw Error('match_canary_concurrent_change');originals.push({table:t.table,row,current,reference:t.reference});}
  report.selected=originals.length;
  const sample=originals.find(t=>t.table==='matches').row;
  if(typeof applicationProbe!=='function')throw Error('match_canary_application_probe_required');
  const before=await applicationProbe(sample.id,{requireR2:false});
  for(const target of originals){
   const {table,row,current,reference}=target,d=MATCH_TABLES[table];
   if(!tagged(current)){
    const {referencePayload}=await import('../../cloudflare/app-api/lib/match-reference-import.mjs'),payload=await referencePayload(table,row,reference.pack),next={...current,payload};
    const delta=buildIncrementalSyncPlan({current:[current],incoming:[next],keyOf:r=>key(table,r),sourceComplete:true});
    if(delta.deletes.length||delta.inserts.length||delta.updates.length!==1)throw Error('match_canary_incremental_plan');
    changed.push({table,before:current,after:next});
    let writeError;try{await query(`UPDATE ${table} SET payload=? WHERE ${d.columns.map(k=>k+' IS ?').join(' AND ')}`,[payload,...d.columns.map(k=>current[k])]);}catch(error){writeError=error;}
    const stored=await one(table,reference.keys);
    if(d.columns.some(k=>stored[k]!==next[k]))throw writeError||Error('match_canary_cas_not_applied');
    if(writeError)report.reconciled++;report.converted++;
   }
   const stored=await one(table,reference.keys);if(!tagged(stored)||matchDataRowText(table,await canonical(table,stored))!==matchDataRowText(table,row))throw Error('match_canary_content_readback');
   report.verified++;report.tables[table]={verified:true,sourceSha256:payloadHash(matchDataRowText(table,row))};await onProgress(report);
  }
  const after=await applicationProbe(sample.id,{requireR2:true});if(JSON.stringify(before)!==JSON.stringify(after))throw Error('match_canary_application_changed');
  report.status='references_canary_verified';report.application='identical_before_after_r2';report.historicalConversionAuthorized=false;
  return report;
 }catch(error){
  const rollbackErrors=[];
  for(const {table,before,after} of changed.reverse())try{
   const d=MATCH_TABLES[table];let writeError;try{await query(`UPDATE ${table} SET payload=? WHERE ${d.columns.map(k=>k+' IS ?').join(' AND ')}`,[before.payload,...d.columns.map(k=>after[k])]);}catch(e){writeError=e;}
   const stored=await one(table,matchRowIdentity(table,before));if(d.columns.some(k=>stored[k]!==before[k]))throw writeError||Error('match_canary_rollback_concurrent_change');report.rolledBack++;
  }catch{rollbackErrors.push(table);}
  report.status='failed';report.error=String(error?.message||'match_canary_failed').startsWith('match_')?error.message:'match_canary_operation_failed';report.rollbackErrors=rollbackErrors;await onProgress(report);const failure=Error(report.error);failure.report=report;throw failure;
 }
}
