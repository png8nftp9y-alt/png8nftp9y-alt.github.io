// D1_TEST_INITIAL_IMPORT / D1_TEST_IDENTICAL_ZERO_WRITES / D1_TEST_REAL_DELTAS_ONLY / D1_TEST_INCOMPLETE_SOURCE_GUARD
import {test} from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {MATCH_TABLES,matchDataRowText} from '../../cloudflare/app-api/lib/match-data-r2-format.mjs';
import {MATCH_ARCHIVE_DATABASE,MATCH_ARCHIVE_CHECKPOINT,archiveMatchDataRow,archiveMatchDataPack} from '../../cloudflare/app-api/lib/match-data-r2-archive.mjs';
import {publishMatchImport} from '../../cloudflare/app-api/lib/match-data-live-r2.mjs';
import {createMatchPayloadHydrator} from '../../cloudflare/app-api/lib/match-data-r2-hydration.mjs';
import {buildMatchCompactIndex,compactMatchData,MATCH_COMPACT_CHECKPOINT,matchCompactionUpdate} from '../lib/match-data-r2-compact.mjs';
function memory(){const data=new Map(),reads=[];return{data,reads,puts:0,async get(k){reads.push(k);const text=data.get(k);return text===undefined?null:{json:async()=>JSON.parse(text)};},async put(k,text){this.puts++;data.set(k,text);}};}
const esc=x=>x===null?'NULL':typeof x==='number'?String(x):"'"+x.replaceAll("'","''")+"'";
function makeRow(table,n){return Object.fromEntries(MATCH_TABLES[table].columns.map(k=>[k,k==='payload'?JSON.stringify({name:"O'Brien 🎾",event:'GS14',status:'completed',teams:[{players:[{id:'000123',name:'Player'}]}],nested:{n}}):k==='id'?'m'+String(n).padStart(3,'0'):k==='match_id'?'m'+String(n).padStart(3,'0'):k==='participant_key'?'p':k==='tournament_id'?'t':k==='circuit'?'itf':['team_index','is_winner'].includes(k)?0:k==='source_player_id'?'000123':k==='played_date'||k==='local_date'?'2026-12-18':'']));}
async function fixture({count=7,packed=true}={}){
 const d=new DatabaseSync(':memory:'),archive=memory(),originals=new Map(),requests=[],tables={};
 for(const [table,def]of Object.entries(MATCH_TABLES)){
  d.exec(`CREATE TABLE ${table}(${def.columns.map(k=>k+(['team_index','is_winner'].includes(k)?' INTEGER':' TEXT')).join(',')},PRIMARY KEY(${def.keys.join(',')}));`);
  const rows=[];for(let i=0;i<count;i++){const row=makeRow(table,i);rows.push(row);originals.set(table+'|'+i,row);d.prepare(`INSERT INTO ${table} VALUES(${def.columns.map(()=>'?').join(',')})`).run(...def.columns.map(k=>row[k]));}
  let head=null;if(packed&&rows.length){for(let i=0;i<rows.length;i+=3){const p=await archiveMatchDataPack({archive,table,rowTexts:rows.slice(i,i+3).map(row=>matchDataRowText(table,row)),previous:head});head=p.key;}}
  else for(const row of rows)await archiveMatchDataRow({archive,table,row});
  tables[table]={packHead:head,examined:count,pending:[],scanDone:true};
 }
 await archive.put(MATCH_ARCHIVE_CHECKPOINT,JSON.stringify({version:2,databaseId:MATCH_ARCHIVE_DATABASE,done:true,tables}));
 const query=async(sql,params=[])=>{requests.push(sql);return /^\s*(?:WITH.*)?UPDATE\b/s.test(sql)||sql.includes(' UPDATE ')?(d.prepare(sql).run(...params),[]):d.prepare(sql).all(...params);};
 return{d,archive,originals,query,requests};
}
const changes=f=>Number(f.d.prepare('SELECT total_changes() n').get().n);
async function ready(f){let r;do{r=await buildMatchCompactIndex({archive:f.archive,maxPacks:2});}while(!r.ready&&r.continue);assert.equal(r.ready,true);}
test('D1_TEST_INITIAL_IMPORT: index resumes, all four packed tables convert by exact CAS with full content parity',async()=>{
 const f=await fixture();try{const first=await buildMatchCompactIndex({archive:f.archive,maxPacks:1});assert.equal(first.ready,false);assert.equal(first.indexedPacksThisRun,1);await ready(f);const before=changes(f);let r;do{r=await compactMatchData({...f,pageSize:3,batchSize:2,maxPages:1});}while(r.continue);assert.equal(r.status,'historical_references_verified');assert.equal(changes(f)-before,28);
 const hydrate=createMatchPayloadHydrator(f.archive);for(const [table,def]of Object.entries(MATCH_TABLES)){const rows=await hydrate(f.d.prepare('SELECT * FROM '+table+' ORDER BY '+def.keys.join(',')).all());for(let i=0;i<rows.length;i++)assert.equal(matchDataRowText(table,rows[i]),matchDataRowText(table,f.originals.get(table+'|'+i)));}
 assert(!f.requests.some(q=>/\bDELETE\b|\bINSERT\b|COUNT\(/i.test(q)));assert(f.requests.filter(q=>q.startsWith('SELECT')).every(q=>q.includes('ORDER BY')||q.includes('WHERE')));
 }finally{f.d.close();}
});
test('D1_TEST_IDENTICAL_ZERO_WRITES: done checkpoint replay performs zero D1/R2 writes and no domain queries',async()=>{
 const f=await fixture({count:2});try{await ready(f);assert.equal((await compactMatchData(f)).status,'historical_references_verified');const before=changes(f),puts=f.archive.puts,calls=f.requests.length;assert.equal((await compactMatchData(f)).status,'historical_references_verified');assert.equal(changes(f),before);assert.equal(f.archive.puts,puts);assert.equal(f.requests.length,calls);}finally{f.d.close();}
});
test('D1_TEST_REAL_DELTAS_ONLY: lost batch reply reconciles without replay; newer accepted references are not overwritten',async()=>{
 const f=await fixture({count:4});let lost=true;try{await ready(f);const q=async(sql,params)=>{const rows=await f.query(sql,params);if(sql.includes(' UPDATE ')&&lost){lost=false;throw Error('response lost');}return rows;};const result=await compactMatchData({...f,query:q});assert.equal(result.status,'historical_references_verified');assert.equal(result.reconciledBatches,1);assert.equal(f.requests.filter(q=>q.includes(' UPDATE ')).length,4);}finally{f.d.close();}
});
test('D1_TEST_INCOMPLETE_SOURCE_GUARD: missing or corrupt originals remain pending; other rows continue',async()=>{
 const f=await fixture({count:3,packed:false});try{await ready(f);const key=[...f.archive.data.keys()].find(k=>k.startsWith('match-data/v1/objects/matches/'));f.archive.data.delete(key);const r=await compactMatchData(f);assert.equal(r.status,'pending_records');assert.equal(r.pending,1);assert.equal(r.convertedThisRun,11);const cp=JSON.parse(f.archive.data.get(MATCH_COMPACT_CHECKPOINT));assert.equal(cp.tables.matches.pending.length,1);assert.equal(f.d.prepare('SELECT payload FROM matches WHERE id=?').get(cp.tables.matches.pending[0].keys[0]).payload.startsWith('{"name"'),true);}finally{f.d.close();}
});
test('legacy v1 singles require no pack re-upload; composite keys and exact full-page resume are preserved',async()=>{
 const f=await fixture({count:4,packed:false});try{await ready(f);let r;do{r=await compactMatchData({...f,pageSize:2,maxPages:1});}while(r.continue);assert.equal(r.status,'historical_references_verified');assert(![...f.archive.data.keys()].some(k=>k.startsWith('match-data/v2/packs/')));assert.equal(f.d.prepare('SELECT COUNT(*) n FROM match_participants').get().n,4);}finally{f.d.close();}
});
test('immutable live receipts locate packed rows missing from archive checkpoint heads',async()=>{
 const f=await fixture({count:0});try{const row=makeRow('matches',1),cols=MATCH_TABLES.matches.columns;f.d.prepare('INSERT INTO matches VALUES(?,?,?,?,?)').run(...cols.map(k=>row[k]));await publishMatchImport({archive:f.archive,sqlTexts:[`INSERT INTO matches(${cols.join(',')}) VALUES(${cols.map(k=>esc(row[k])).join(',')});`]});await ready(f);const r=await compactMatchData(f);assert.equal(r.status,'historical_references_verified');assert.equal(r.convertedThisRun,1);}finally{f.d.close();}
});
test('checkpoint failure safely replays converted rows, without repeating acknowledged domain writes',async()=>{
 const f=await fixture({count:3});try{await ready(f);const put=f.archive.put.bind(f.archive);let fail=true;f.archive.put=async(k,s)=>{if(k===MATCH_COMPACT_CHECKPOINT&&JSON.parse(s).tables.matches.cursor.length&&fail){fail=false;throw Error('checkpoint unavailable');}return put(k,s);};await assert.rejects(compactMatchData({...f,pageSize:2,maxPages:1}));const n=changes(f);f.archive.put=put;const result=await compactMatchData(f);assert.equal(result.status,'historical_references_verified');assert.equal(changes(f)-n,10);}finally{f.d.close();}
});
test('batched UPDATE FROM seeks primary indexes for single and composite identities',async()=>{
 const f=await fixture({count:1});try{for(const table of Object.keys(MATCH_TABLES)){const row=f.originals.get(table+'|0'),r=matchCompactionUpdate(table,[{old:row,next:'{}'}]),plan=f.d.prepare('EXPLAIN QUERY PLAN '+r.sql).all(...r.params).map(x=>x.detail).join('\n');assert.match(plan,/SEARCH t USING INDEX/);assert.doesNotMatch(plan,/SCAN t\b/);}}finally{f.d.close();}
});

test('pending originals recover by primary key without restarting completed scans',async()=>{
 const f=await fixture({count:2,packed:false});try{await ready(f);const key=[...f.archive.data.keys()].find(k=>k.startsWith('match-data/v1/objects/matches/')),value=f.archive.data.get(key);f.archive.data.delete(key);assert.equal((await compactMatchData(f)).pending,1);const before=changes(f);f.archive.data.set(key,value);const r=await compactMatchData(f);assert.equal(r.status,'historical_references_verified');assert.equal(r.scannedThisRun,0);assert.equal(changes(f)-before,1);}finally{f.d.close();}
});
test('bounded failed writes reconcile old rows before retry; no acknowledged update is replayed',async()=>{
 const f=await fixture({count:2});let failures=2;try{await ready(f);const q=async(sql,params)=>{if(sql.includes(' UPDATE ')&&failures-->0)throw Error('temporarily unavailable');return f.query(sql,params);};const before=changes(f),r=await compactMatchData({...f,query:q,sleep:async()=>{}});assert.equal(r.status,'historical_references_verified');assert.equal(r.reconciledBatches,2);assert.equal(changes(f)-before,8);}finally{f.d.close();}
});
test('concurrent newer scalar metadata prevents stale payload replacement',async()=>{
 const f=await fixture({count:1});let changed=false;try{await ready(f);const q=async(sql,params)=>{if(sql.includes('UPDATE matches AS t')&&!changed){changed=true;f.d.exec("UPDATE matches SET played_date='2026-12-19'");}return f.query(sql,params);};const r=await compactMatchData({...f,query:q});assert.equal(r.status,'pending_records');assert.equal(r.pending,1);const row=f.d.prepare('SELECT * FROM matches').get();assert.equal(row.played_date,'2026-12-19');assert.equal(row.payload,f.originals.get('matches|0').payload);}finally{f.d.close();}
});
test('corrupt existing references and incomplete archive proofs never authorize successful completion',async()=>{
 const f=await fixture({count:1});try{await ready(f);f.d.exec(`UPDATE matches SET payload='{"__cwMatchR2":{"reference":{}}}'`);await assert.rejects(compactMatchData(f),/reference/);}finally{f.d.close();}
 const g=await fixture();try{const cp=JSON.parse(g.archive.data.get(MATCH_ARCHIVE_CHECKPOINT));cp.tables.results.pending=[{keys:['old']}];g.archive.data.set(MATCH_ARCHIVE_CHECKPOINT,JSON.stringify(cp));await assert.rejects(buildMatchCompactIndex(g),/copy_incomplete/);assert.equal(g.requests.length,0);}finally{g.d.close();}
});
test('locator segment publication survives lost checkpoint without duplicating acquired data',async()=>{
 const f=await fixture({count:5});try{const put=f.archive.put.bind(f.archive);let checkpoints=0;f.archive.put=async(k,s)=>{if(k===MATCH_COMPACT_CHECKPOINT&&++checkpoints===2)throw Error('checkpoint unavailable');return put(k,s);};await assert.rejects(buildMatchCompactIndex({archive:f.archive,maxPacks:1}));const segments=[...f.archive.data.keys()].filter(k=>k.includes('/compact-index/'));assert.equal(segments.length,1);f.archive.put=put;await ready(f);assert(segments.every(k=>f.archive.data.has(k)));assert.equal((await compactMatchData(f)).status,'historical_references_verified');}finally{f.d.close();}
});

test('production-like competing indexes still use exact primary-key seeks for a fifty-row batch',async()=>{
 const f=await fixture({count:50});try{f.d.exec('CREATE INDEX matches_circuit_tournament_date ON matches(circuit,tournament_id,played_date,id);CREATE INDEX match_participants_source_match ON match_participants(source_player_id,match_id);');for(const table of ['matches','match_participants']){const rows=Array.from({length:50},(_,i)=>f.originals.get(table+'|'+i)),r=matchCompactionUpdate(table,rows.map(old=>({old,next:'{}'}))),plan=f.d.prepare('EXPLAIN QUERY PLAN '+r.sql).all(...r.params).map(x=>x.detail).join('\n');assert.match(plan,/SEARCH t USING INDEX sqlite_autoindex/);assert.doesNotMatch(plan,/SCAN t\b/);}}finally{f.d.close();}
});
test('workflow continuation is event-driven, releases D1 lease and never dispatches after a failed conversion',async()=>{
 const {readFile}=await import('node:fs/promises'),flow=await readFile(new URL('../../.github/workflows/courtwatch-match-data-r2-compact.yml',import.meta.url),'utf8');assert.match(flow,/workflow_dispatch:/);assert.doesNotMatch(flow,/\bschedule:|\bworkflow_run:/);assert.match(flow,/group: courtwatch-d1-writes/);assert.match(flow,/needs\.compact\.result == 'success'/);assert.match(flow,/needs\.compact\.outputs\.continue == 'true'/);assert.match(flow,/auto_continue:/);assert.match(flow,/gh workflow run courtwatch-match-data-r2-compact.yml/);
});
