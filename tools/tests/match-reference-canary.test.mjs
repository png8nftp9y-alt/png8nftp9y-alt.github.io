// D1_TEST_INITIAL_IMPORT / D1_TEST_IDENTICAL_ZERO_WRITES / D1_TEST_REAL_DELTAS_ONLY / D1_TEST_INCOMPLETE_SOURCE_GUARD
import {test} from 'node:test';import assert from 'node:assert/strict';
import {database} from '../../cloudflare/app-api/test/search-sqlite-fixture.mjs';
import {MATCH_TABLES} from '../../cloudflare/app-api/lib/match-data-r2-format.mjs';
import {runMatchReferenceCanary,MATCH_CANARY_PLAN} from '../lib/match-reference-canary.mjs';
import {canaryD1Query,applicationProbe} from '../match-reference-canary.mjs';
const email='federico181099@gmail.com';
function memory(){const data=new Map();return{data,puts:0,gets:0,async get(k){this.gets++;const text=data.get(k);return text===undefined?null:{json:async()=>JSON.parse(text)};},async put(k,text){this.puts++;data.set(k,text);}};}
function fixture(){const d=database({identityMapping:true}),archive=memory(),queries=[];
 d.execute('INSERT INTO tournaments VALUES(?,?,?,?,?,?)',['t','tennis-europe','t','2026-12-17','2026-12-17','{}']);
 const m={id:'te|canary',tournament_id:'t',circuit:'tennis-europe',played_date:'2026-12-17',payload:JSON.stringify({status:'completed',score:'6-2 6-3',event:'GS14',teams:[{players:[{id:'0001',name:'Player'}]}],nested:{extra:"O'Brien 🎾"}})};
 const rows={matches:m,results:{id:'result:'+m.id,tournament_id:'t',match_id:m.id,circuit:'tennis-europe',played_date:m.played_date,payload:'{"score":"6-2 6-3"}'},schedules:{id:'oop:'+m.id,tournament_id:'t',match_id:m.id,circuit:'tennis-europe',local_date:m.played_date,payload:'{"court":"1"}'},match_participants:{match_id:m.id,participant_key:'p',source_player_id:'0001',display_name:'Player',normalized_name:'player',nationality:'ITA',team_index:0,is_winner:1,payload:'{"nested":{"seed":1}}'}};
 for(const [table,row]of Object.entries(rows)){const cols=MATCH_TABLES[table].columns;d.execute(`INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(()=>'?').join(',')})`,cols.map(k=>row[k]));}
 const query=async(sql,params=[])=>{queries.push(sql);return d.execute(sql,params);};
 const probe=applicationProbe({query,archive,email});return{...d,query,archive,queries,rows,probe};
}
async function quiet(operation){const error=console.error;console.error=(...args)=>{if(args[0]?.message!=='match_canary_expected_r2_unavailable')error(...args);};try{return await operation();}finally{console.error=error;}}
test('D1_TEST_INITIAL_IMPORT: four existing records, actual Worker before/after, no scans, no inserted/deleted domain rows',async()=>{
 const f=fixture();try{const before=f.writes(),report=await quiet(()=>runMatchReferenceCanary({query:f.query,archive:f.archive,applicationProbe:f.probe}));assert.equal(report.status,'references_canary_verified');assert.equal(report.converted,4);assert.equal(report.verified,4);assert.equal(f.writes()-before,4);
 for(const table of Object.keys(MATCH_TABLES)){assert.equal(f.execute('SELECT COUNT(*) n FROM '+table)[0].n,1);assert(JSON.parse(f.execute('SELECT payload FROM '+table)[0].payload).__cwMatchR2);}
 assert(!f.queries.some(q=>/\bDELETE\b|\bINSERT\b|\bCOUNT\(/i.test(q)));assert(f.queries.filter(q=>q.startsWith('SELECT')&&/FROM (matches|results|schedules|match_participants)\b/.test(q)).every(q=>q.includes('WHERE')&&(/LIMIT 1/.test(q)||q.includes('m.id IN'))));
 }finally{f.close();}
});
test('D1_TEST_IDENTICAL_ZERO_WRITES: pinned target replay verifies four references with zero D1/R2 writes',async()=>{
 const f=fixture();try{await quiet(()=>runMatchReferenceCanary({query:f.query,archive:f.archive,applicationProbe:f.probe}));const n=f.writes(),puts=f.archive.puts;const r=await quiet(()=>runMatchReferenceCanary({query:f.query,archive:f.archive,applicationProbe:f.probe}));assert.equal(r.converted,0);assert.equal(r.verified,4);assert.equal(f.writes(),n);assert.equal(f.archive.puts,puts);assert(f.archive.data.has(MATCH_CANARY_PLAN));}finally{f.close();}
});
test('D1_TEST_REAL_DELTAS_ONLY: an ambiguous committed update is reconciled without replaying it',async()=>{
 const f=fixture();let ambiguous=true;try{const q=async(sql,params)=>{const rows=await f.query(sql,params);if(sql.startsWith('UPDATE')&&ambiguous){ambiguous=false;throw Error('response lost');}return rows;};const r=await quiet(()=>runMatchReferenceCanary({query:q,archive:f.archive,applicationProbe:f.probe}));assert.equal(r.reconciled,1);assert.equal(f.queries.filter(s=>s.startsWith('UPDATE')).length,4);}finally{f.close();}
});
test('D1_TEST_INCOMPLETE_SOURCE_GUARD: missing source/R2 corruption cannot change D1',async()=>{
 for(const mode of ['missing','corrupt']){const f=fixture();try{if(mode==='missing')f.execute('DELETE FROM results');else f.archive.get=async()=>({json:async()=>({bad:true})});const n=f.writes();await assert.rejects(runMatchReferenceCanary({query:f.query,archive:f.archive,applicationProbe:f.probe}));assert.equal(f.writes(),n);}finally{f.close();}}
});
test('application mismatch restores only exact canary changes, keeping immutable copies and pinned plan',async()=>{
 const f=fixture();let calls=0;try{const n=f.writes();await assert.rejects(runMatchReferenceCanary({query:f.query,archive:f.archive,applicationProbe:async()=>({version:++calls})}),/application_changed/);assert.equal(f.writes()-n,8);for(const [table,row]of Object.entries(f.rows))assert.equal(f.execute('SELECT payload FROM '+table)[0].payload,row.payload);assert(f.archive.data.has(MATCH_CANARY_PLAN));}finally{f.close();}
});
test('concurrent real changes are not overwritten or marked verified',async()=>{
 const f=fixture();let altered=false;try{const q=async(sql,params)=>{if(sql.startsWith('UPDATE matches')&&!altered){altered=true;f.execute("UPDATE matches SET payload='{}' WHERE id='te|canary'");}return f.query(sql,params);};await assert.rejects(runMatchReferenceCanary({query:q,archive:f.archive,applicationProbe:f.probe}),/cas_not_applied/);assert.equal(f.execute('SELECT payload FROM matches')[0].payload,'{}');}finally{f.close();}
});
test('canary transport uses the exact database, bound values, measured responses and no write retries or credential echo',async()=>{
 let calls=0;const metrics={rowsRead:0,rowsWritten:0,requests:0};const query=canaryD1Query({account:'a'.repeat(32),token:'private-test-only',metrics,fetcher:async(url,init)=>{calls++;assert(url.includes('/cc3b23ac-7f90-4a4d-9ec3-44f0f22e6fda/query'));assert.deepEqual(JSON.parse(init.body),{sql:'SELECT ?',params:['x']});return new Response(JSON.stringify({success:true,result:[{success:true,results:[{n:1}],meta:{rows_read:1,rows_written:0}}]}));}});assert.deepEqual(await query('SELECT ?',['x']),[{n:1}]);assert.equal(calls,1);assert.equal(metrics.rowsRead,1);
 for(const fail of [async()=>{throw Error('private-test-only');},async()=>new Response('private-test-only',{status:503})]){let n=0;const q=canaryD1Query({account:'a'.repeat(32),token:'private-test-only',fetcher:async(...a)=>{n++;return fail(...a);}});await assert.rejects(q('UPDATE matches SET payload=?',['{}']),e=>!e.message.includes('private-test-only'));assert.equal(n,1);}
});
