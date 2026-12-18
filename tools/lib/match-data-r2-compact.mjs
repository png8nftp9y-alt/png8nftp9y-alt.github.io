// D1_WRITE_POLICY: incremental. Verified payload-only CAS; immutable copies are retained.
import {MATCH_TABLES,matchDataRowText,matchRowIdentity} from '../../cloudflare/app-api/lib/match-data-r2-format.mjs';
import {MATCH_ARCHIVE_DATABASE,MATCH_ARCHIVE_CHECKPOINT,readMatchDataPack,matchDataPage} from '../../cloudflare/app-api/lib/match-data-r2-archive.mjs';
import {MATCH_LIVE_HEAD} from '../../cloudflare/app-api/lib/match-data-live-r2.mjs';
import {createMatchR2Reader,matchReference,validateMatchReference,validMatchPack} from '../../cloudflare/app-api/lib/match-data-r2-reader.mjs';
import {referencePayload,payloadHash} from '../../cloudflare/app-api/lib/match-reference-import.mjs';
import {buildIncrementalSyncPlan} from '../../cloudflare/app-api/lib/d1-incremental-sync.mjs';
export const MATCH_COMPACT_CHECKPOINT='match-data/v4/progress/compact.json';
const savedTexts=new WeakMap();
const tables=Object.keys(MATCH_TABLES),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),segmentKey=id=>'match-data/v4/compact-index/'+id+'.json';
const id=(table,row)=>JSON.stringify(matchRowIdentity(table,row));
const tagged=row=>{const p=JSON.parse(row.payload);if(p&&Object.hasOwn(p,'__cwMatchR2')){const m=p.__cwMatchR2;if(!m||typeof m!=='object'||!hex(m.payloadSha256)||Object.keys(m).some(k=>!['reference','payloadSha256'].includes(k)))throw Error('match_compact_reference');return{reference:m.reference,hash:m.payloadSha256};}if(p?.kind==='courtwatch-match-r2')return{reference:p};return null;};
const keyCompare=(a,b)=>{for(let i=0;i<a.length;i++){const c=Buffer.compare(Buffer.from(a[i]),Buffer.from(b[i]));if(c)return c;}return 0;};
const reason=e=>/^match_[a-z0-9_]+$/.test(e?.message||'')?e.message:'match_compact_row_failed';
async function get(archive,key){const object=await archive.get(key);return object?object.json():null;}
function validate(cp){
 if(cp?.version!==1||cp.databaseId!==MATCH_ARCHIVE_DATABASE||!['index','compact','done'].includes(cp.phase)||!Array.isArray(cp.index?.segments)||cp.index.segments.length>100000||cp.index.segments.some(x=>!hex(x))||!Array.isArray(cp.index.receipts)||cp.index.receipts.length>100000)throw Error('match_compact_checkpoint');
 for(const table of tables){const s=cp.tables?.[table],d=MATCH_TABLES[table];if(!s||!Array.isArray(s.cursor)||![0,d.keys.length].includes(s.cursor.length)||s.cursor.some(k=>typeof k!=='string'||!k)||typeof s.scanDone!=='boolean'||!Array.isArray(s.pending)||s.pending.length>2000||s.pending.some(p=>!Array.isArray(p.keys)||p.keys.length!==d.keys.length||p.keys.some(k=>typeof k!=='string'||!k))||!['scanned','converted','verified','sourceBytes','referenceBytes'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0)||!(cp.index.heads?.[table]===null||validMatchPack(table,cp.index.heads?.[table])))throw Error('match_compact_checkpoint');}
 if(!(cp.index.receipt===null||hex(cp.index.receipt))||!Number.isSafeInteger(cp.index.offset)||cp.index.offset<0)throw Error('match_compact_checkpoint');return cp;
}
async function save(archive,cp){validate(cp);const text=JSON.stringify(cp);if(savedTexts.get(cp)===text)return;await archive.put(MATCH_COMPACT_CHECKPOINT,text);if(JSON.stringify(validate(await get(archive,MATCH_COMPACT_CHECKPOINT)))!==text)throw Error('match_compact_checkpoint_readback');savedTexts.set(cp,text);}
async function initial(archive){
 const prior=await get(archive,MATCH_COMPACT_CHECKPOINT);if(prior){validate(prior);savedTexts.set(prior,JSON.stringify(prior));return prior;}
 const source=await get(archive,MATCH_ARCHIVE_CHECKPOINT);
 if(source?.version!==2||source.databaseId!==MATCH_ARCHIVE_DATABASE||source.done!==true||tables.some(t=>!source.tables?.[t]?.scanDone||!Array.isArray(source.tables[t].pending)||source.tables[t].pending.length||!(source.tables[t].packHead===null||validMatchPack(t,source.tables[t].packHead))))throw Error('match_compact_copy_incomplete');
 const live=await get(archive,MATCH_LIVE_HEAD);if(live&&(live.version!==3||!hex(live.id)))throw Error('match_compact_live_head');
 const cp={version:1,databaseId:MATCH_ARCHIVE_DATABASE,phase:'index',index:{heads:Object.fromEntries(tables.map(t=>[t,source.tables[t].packHead])),receipt:live?.id||null,offset:0,receipts:[],segments:[]},tables:Object.fromEntries(tables.map(t=>[t,{cursor:[],scanDone:false,pending:[],scanned:0,converted:0,verified:0,sourceBytes:0,referenceBytes:0}]))};await save(archive,cp);return cp;
}
async function loadIndex(archive,segments){
 const locators=new Map(),packs=new Set();
 for(let i=0;i<segments.length;i+=16){const values=await Promise.all(segments.slice(i,i+16).map(async sha=>{const value=await get(archive,segmentKey(sha));if(!value||payloadHash(JSON.stringify(value))!==sha||value.version!==1||!Array.isArray(value.packs)||value.packs.length>50)throw Error('match_compact_index_integrity');return value;}));
  for(const value of values)for(const p of value.packs){if(!tables.includes(p.table)||!validMatchPack(p.table,p.key)||!Array.isArray(p.hashes)||p.hashes.length<1||p.hashes.length>50||p.hashes.some(h=>!hex(h)))throw Error('match_compact_index_integrity');packs.add(p.key);for(const h of p.hashes)locators.set(p.table+'|'+h,p.key);}
 }return{locators,packs};
}
function receipt(value,expected){const {id:stored,...content}=value||{};if(stored!==expected||payloadHash(JSON.stringify(content))!==expected||value.version!==3||!(value.previous===null||hex(value.previous))||!Array.isArray(value.packs)||value.packs.some(p=>!tables.includes(p.table)||!validMatchPack(p.table,p.key)))throw Error('match_compact_receipt');return value;}
export async function buildMatchCompactIndex({archive,budgetMs=600000,now=()=>Date.now(),maxPacks=Infinity,onProgress=()=>{}}){
 const began=now(),cp=await initial(archive);if(cp.phase!=='index')return{status:'index_ready',ready:true,continue:false,indexedPacksThisRun:0,indexSegments:cp.index.segments.length};const known=await loadIndex(archive,cp.index.segments);let batch=[],read=0,advanced=0;
 const expired=()=>now()-began>=budgetMs||read>=maxPacks;
 const flush=async()=>{if(batch.length){const value={version:1,packs:batch},text=JSON.stringify(value),sha=payloadHash(text),key=segmentKey(sha),old=await get(archive,key);if(old&&JSON.stringify(old)!==text)throw Error('match_compact_index_integrity');if(!old){await archive.put(key,text);if(JSON.stringify(await get(archive,key))!==text)throw Error('match_compact_index_readback');}cp.index.segments.push(sha);batch=[];}await save(archive,cp);await onProgress({phase:cp.phase,indexedPacksThisRun:read,indexSegments:cp.index.segments.length});};
 const add=async(table,key)=>{const proof=await readMatchDataPack({archive,table,key});batch.push({table,key,hashes:proof.rows.map(r=>r.sha256)});known.packs.add(key);read++;return proof.previous;};
 if(cp.phase==='index'){
  for(const table of tables){while(cp.index.heads[table]&&!expired()){const key=cp.index.heads[table];if(known.packs.has(key))throw Error('match_compact_archive_cycle');cp.index.heads[table]=await add(table,key);if(batch.length===50)await flush();}if(expired())break;}
  if(!expired()&&tables.every(t=>cp.index.heads[t]===null))while(cp.index.receipt&&!expired()){
   const rid=cp.index.receipt;if(cp.index.receipts.includes(rid))throw Error('match_compact_receipt_cycle');const r=receipt(await get(archive,`match-data/v3/live/receipts/${rid}.json`),rid);
   while(cp.index.offset<r.packs.length&&!expired()){const p=r.packs[cp.index.offset];if(!known.packs.has(p.key))await add(p.table,p.key);cp.index.offset++;if(batch.length===50)await flush();}
   if(cp.index.offset===r.packs.length){cp.index.receipts.push(rid);cp.index.receipt=r.previous;cp.index.offset=0;advanced++;}
  }
  if(tables.every(t=>cp.index.heads[t]===null)&&cp.index.receipt===null)cp.phase='compact';await flush();
 }
 return{status:cp.phase==='index'?'index_checkpointed':'index_ready',ready:cp.phase!=='index',continue:cp.phase==='index'&&(read>0||advanced>0),indexedPacksThisRun:read,indexSegments:cp.index.segments.length};
}
export function matchCompactionUpdate(table,updates){
 const d=MATCH_TABLES[table];if(!d||!updates.length||updates.length>50)throw Error('match_compact_batch');const seen=new Set();
 for(const u of updates){matchDataRowText(table,u.old);if(typeof u.next!=='string'||seen.has(id(table,u.old)))throw Error('match_compact_batch');seen.add(id(table,u.old));}
 // Drive from the bounded JSON batch into primary-key seeks; no whole-table traversal.
 // Non-key CAS guards use unary + so competing secondary indexes cannot drive the update.
 const sql=`WITH wanted AS (SELECT value AS e FROM json_each(?)) UPDATE ${table} AS t SET payload=json_extract(w.e,'$.next') FROM wanted AS w WHERE ${d.columns.map(k=>`${d.keys.includes(k)?'':'+'}t.${k} IS json_extract(w.e,'$.old.${k}')`).join(' AND ')}`;
 return{sql,params:[JSON.stringify(updates)]};
}
async function parallel(items,limit,operation){let n=0;await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{for(;;){const i=n++;if(i>=items.length)return;await operation(items[i]);}}));}
export async function compactMatchData({query,archive,budgetMs=900000,now=()=>Date.now(),pageSize=500,batchSize=50,maxPages=Infinity,sleep=ms=>new Promise(r=>setTimeout(r,ms)),onProgress=()=>{}}){
 if(!Number.isInteger(pageSize)||pageSize<1||pageSize>500||!Number.isInteger(batchSize)||batchSize<1||batchSize>50)throw Error('match_compact_options');
 const began=now(),cp=await initial(archive);if(cp.phase==='index')throw Error('match_compact_index_required');
 const index=await loadIndex(archive,cp.index.segments),reader=createMatchR2Reader(archive),report={status:'running',scannedThisRun:0,convertedThisRun:0,verifiedThisRun:0,sourceBytesThisRun:0,referenceBytesThisRun:0,reconciledBatches:0,pagesThisRun:0,checkpoint:MATCH_COMPACT_CHECKPOINT,tables:cp.tables};
 const expired=()=>now()-began>=budgetMs||report.pagesThisRun>=maxPages;
 async function verifyExisting(table,row){const tag=tagged(row);if(!tag)throw Error('match_compact_reference_required');validateMatchReference(tag.reference);if(tag.reference.table!==table||JSON.stringify(tag.reference.keys)!==id(table,row))throw Error('match_compact_reference_identity');const source=await reader.read(tag.reference);if(tag.hash!==undefined&&payloadHash(source.payload)!==tag.hash)throw Error('match_compact_payload_integrity');return source;}
 const readCurrent=async(table,rows)=>{const d=MATCH_TABLES[table];return query(`WITH wanted AS (SELECT value AS e FROM json_each(?)) SELECT ${d.columns.map(k=>'t.'+k).join(',')} FROM wanted w CROSS JOIN ${table} t ON ${d.keys.map((k,i)=>`t.${k}=CAST(json_extract(w.e,'$[${i}]') AS TEXT)`).join(' AND ')}`,[JSON.stringify(rows.map(r=>matchRowIdentity(table,r)))]);};
 async function process(table,rows,state){
  const pending=new Map(state.pending.map(p=>[JSON.stringify(p.keys),p])),candidates=[],groups=new Map();
  const failed=(row,error)=>pending.set(id(table,row),{keys:matchRowIdentity(table,row),error:reason(error)});
  for(const row of rows){matchDataRowText(table,row);const marker=tagged(row),sha=payloadHash(matchDataRowText(table,row)),pack=marker?.reference?.pack||index.locators.get(table+'|'+sha)||null,group=pack||'v1:'+sha;const list=groups.get(group)||[];list.push({row,marker,pack});groups.set(group,list);}
  // Process a pack's rows sequentially, two packs at a time: runtime decoded cache stays bounded.
  const singles=[];await parallel([...groups].filter(([g])=>!g.startsWith('v1:')),2,async([,items])=>{for(const item of items)await prepare(item);});for(const [g,items]of groups)if(g.startsWith('v1:'))singles.push(...items);await parallel(singles,16,prepare);
  async function prepare({row,marker,pack}){try{
   if(marker){await verifyExisting(table,row);pending.delete(id(table,row));state.verified++;report.verifiedThisRun++;return;}
   const ref=await matchReference(table,row,{pack}),stored=await reader.read(ref);if(matchDataRowText(table,stored)!==matchDataRowText(table,row))throw Error('match_compact_source_integrity');
   candidates.push({old:row,next:await referencePayload(table,row,pack)});
  }catch(error){if(/runtime_private_r2_failed:.*http_(401|403)/.test(error?.message||''))throw error;failed(row,error);}}
  const batches=[];let list=[],size=0;for(const c of candidates){const bytes=Buffer.byteLength(JSON.stringify(c));if(bytes>8000000)throw Error('match_compact_payload_budget');if(list.length&&(list.length>=batchSize||size+bytes>400000)){batches.push(list);list=[];size=0;}list.push(c);size+=bytes;}if(list.length)batches.push(list);
  for(const batch of batches){
   const delta=buildIncrementalSyncPlan({current:batch.map(u=>u.old),incoming:batch.map(u=>({...u.old,payload:u.next})),keyOf:r=>id(table,r),sourceComplete:true});if(delta.deletes.length||delta.inserts.length||delta.updates.length!==batch.length)throw Error('match_compact_delta');
   let remaining=batch;
   for(let attempt=0;remaining.length&&attempt<6;attempt++){
    const request=matchCompactionUpdate(table,remaining);let writeError;
    try{await query(request.sql,request.params);}catch(error){writeError=error;report.reconciledBatches++;}
    const current=new Map((await readCurrent(table,remaining.map(u=>u.old))).map(r=>[id(table,r),r])),retry=[];
    async function settle(u){const r=current.get(id(table,u.old));if(!r){pending.delete(id(table,u.old));return;}if(r.payload===u.next){await verifyExisting(table,r);pending.delete(id(table,r));state.converted++;state.sourceBytes+=Buffer.byteLength(u.old.payload);state.referenceBytes+=Buffer.byteLength(u.next);report.sourceBytesThisRun+=Buffer.byteLength(u.old.payload);report.referenceBytesThisRun+=Buffer.byteLength(u.next);state.verified++;report.convertedThisRun++;report.verifiedThisRun++;}
     else if(tagged(r)){try{await verifyExisting(table,r);pending.delete(id(table,r));state.verified++;report.verifiedThisRun++;}catch(e){failed(r,e);}}
     else if(matchDataRowText(table,r)===matchDataRowText(table,u.old)){if(writeError&&attempt<5&&!/http_(400|401|403|404)$/.test(writeError.message||''))retry.push(u);else failed(r,writeError||Error('match_compact_cas_not_applied'));}
     else failed(r,Error('match_compact_concurrent_change'));
    }
    const packed=new Map(),single=[];
    for(const u of remaining){const r=current.get(id(table,u.old)),pack=r&&tagged(r)?.reference?.pack;if(pack){const group=packed.get(pack)||[];group.push(u);packed.set(pack,group);}else single.push(u);}
    await parallel([...packed.values()],2,async group=>{for(const u of group)await settle(u);});await parallel(single,16,settle);
    remaining=retry;if(retry.length)await sleep(1000*2**attempt);
   }
  }
  state.pending=[...pending.values()];if(state.pending.length>2000)throw Error('match_compact_pending_budget');
 }
 for(const table of tables){const state=cp.tables[table],d=MATCH_TABLES[table];
  for(const p of state.pending.slice()){if(expired())break;const rows=await query(`SELECT ${d.columns.join(',')} FROM ${table} WHERE ${d.keys.map(k=>k+'=?').join(' AND ')} LIMIT 1`,p.keys);if(rows.length)await process(table,rows,state);else state.pending=state.pending.filter(x=>JSON.stringify(x.keys)!==JSON.stringify(p.keys));}
  while(!state.scanDone&&!expired()){
   const request=matchDataPage(table,state.cursor,pageSize),rows=await query(request.sql,request.params);if(!Array.isArray(rows)||rows.length>pageSize)throw Error('match_compact_page');let previous=state.cursor;
   for(const row of rows){const keys=matchRowIdentity(table,row);if(previous.length&&keyCompare(keys,previous)<=0)throw Error('match_compact_page');previous=keys;}
   await process(table,rows,state);if(rows.length)state.cursor=matchRowIdentity(table,rows.at(-1));state.scanDone=rows.length<pageSize;state.scanned+=rows.length;report.scannedThisRun+=rows.length;report.pagesThisRun++;await save(archive,cp);await onProgress({...report,tables:structuredClone(cp.tables)});
  }
  await save(archive,cp);if(expired())break;
 }
 const pending=tables.reduce((n,t)=>n+cp.tables[t].pending.length,0),done=tables.every(t=>cp.tables[t].scanDone)&&pending===0;
 if(done)cp.phase='done';await save(archive,cp);report.pending=pending;report.status=done?'historical_references_verified':pending?'pending_records':'checkpointed_budget';report.continue=!done&&pending===0&&report.pagesThisRun>0;return report;
}
