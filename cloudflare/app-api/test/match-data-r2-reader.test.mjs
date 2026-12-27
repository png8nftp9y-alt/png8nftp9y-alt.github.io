import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';import {gzipSync} from 'node:zlib';
import {MATCH_TABLES,matchDataRowText,archiveMatchDataRow,archiveMatchDataPack,MATCH_ARCHIVE_CHECKPOINT,MATCH_ARCHIVE_DATABASE} from '../lib/match-data-r2-archive.mjs';
import {matchReference,createMatchR2Reader} from '../lib/match-data-r2-reader.mjs';import {verifyMatchR2Reads} from '../lib/match-data-r2-readiness.mjs';import worker from '../src/index.js';
const sha=x=>createHash('sha256').update(x).digest('hex');
function memory(){const data=new Map(),reads=[];return{data,reads,puts:0,async get(k){reads.push(k);const s=data.get(k);return s===undefined?null:{json:async()=>JSON.parse(s)};},async put(k,s){this.puts++;data.set(k,s);}};}
function row(table,id='1'){return Object.fromEntries(MATCH_TABLES[table].columns.map(k=>[k,k==='payload'?JSON.stringify({name:"O'Brien 🎾",raw:'semi;colon',nested:{teams:[[{id:'001',seed:1,entryType:'WC'}]]}}):['team_index','is_winner'].includes(k)?0:k==='id'||k==='participant_key'?id:k==='match_id'?'match':k==='played_date'||k==='local_date'?null:k==='circuit'?'tennis-europe':k==='source_player_id'?'0001234567':k==='tournament_id'?'t':'']));}
async function packed(archive,table,rows){return archiveMatchDataPack({archive,table,rowTexts:rows.map(r=>matchDataRowText(table,r)),previous:null});}
test('all four exact rows read from unchanged v1 objects and v2 packs: Unicode, nulls, labels and leading zeros',async()=>{
 for(const table of Object.keys(MATCH_TABLES)){const archive=memory(),r=row(table),s=row(table,'2');await archiveMatchDataRow({archive,table,row:r});const pack=await packed(archive,table,[r,s]),before=archive.puts,reader=createMatchR2Reader(archive);
 assert.deepEqual(await reader.read(await matchReference(table,r)),r);assert.deepEqual(await reader.read(await matchReference(table,r,{pack:pack.key})),r);assert.deepEqual(await reader.read(await matchReference(table,s,{pack:pack.key})),s);assert.equal(archive.puts,before);}
});
test('request-local pack reuse and returned row isolation',async()=>{const archive=memory(),r=row('matches'),pack=await packed(archive,'matches',[r]);archive.reads.length=0;const reader=createMatchR2Reader(archive),ref=await matchReference('matches',r,{pack:pack.key}),copy=await reader.read(ref);copy.id='changed';assert.deepEqual(await reader.read(ref),r);assert.deepEqual(archive.reads,[pack.key]);});
test('references cannot select arbitrary objects, tables or identities',async()=>{
 const archive=memory(),r=row('matches'),ref=await matchReference('matches',r),reader=createMatchR2Reader(archive);for(const changed of [{table:'app_users'},{pack:'runtime/documents/secret.json'},{pack:'match-data/v2/packs/results/'+'a'.repeat(64)+'.json'},{sha256:'../x'},{keys:[]},{bytes:0},{extra:true},{keys:['x'.repeat(4097)]}])await assert.rejects(reader.read({...ref,...changed}));assert.equal(archive.reads.length,0);
 await archiveMatchDataRow({archive,table:'matches',row:r});await assert.rejects(reader.read({...ref,keys:['foreign']}),/identity/);await assert.rejects(reader.read({...ref,bytes:ref.bytes+1}),/identity/);
});
test('missing, corrupt and inaccessible objects fail with no fallback or rewrite',async()=>{
 const r=row('matches'),ref=await matchReference('matches',r);await assert.rejects(createMatchR2Reader(memory()).read(ref),/missing/);await assert.rejects(createMatchR2Reader({get:async()=>{throw Error('provider_error');}}).read(ref),/provider_error/);
 for(const mode of ['encoding','bytes','hash','wrong-row']){const archive=memory();await archiveMatchDataRow({archive,table:'matches',row:r});const [key]=archive.data.keys(),value=JSON.parse(archive.data.get(key));if(mode==='encoding')value.encoding='raw';if(mode==='bytes')value.bytes++;if(mode==='hash')value.encoded=gzipSync(Buffer.from('corrupt')).toString('base64');if(mode==='wrong-row')value.table='results';archive.data.set(key,JSON.stringify(value));const before=archive.puts;await assert.rejects(createMatchR2Reader(archive).read(ref));assert.equal(archive.puts,before);}
});
test('pack corruption, absent target row and duplicated identities fail closed',async()=>{
 const r=row('matches'),archive=memory(),pack=await packed(archive,'matches',[r]),ref=await matchReference('matches',r,{pack:pack.key});await assert.rejects(createMatchR2Reader(archive).read({...ref,sha256:'a'.repeat(64)}),/row_missing/);
 const text=JSON.stringify({version:2,table:'matches',previous:null,rowTexts:[matchDataRowText('matches',r),matchDataRowText('matches',r)]}),hash=sha(text),key=`match-data/v2/packs/matches/${hash}.json`;archive.data.set(key,JSON.stringify({version:2,table:'matches',sha256:hash,bytes:Buffer.byteLength(text),encoding:'gzip-base64',encoded:gzipSync(Buffer.from(text)).toString('base64')}));await assert.rejects(createMatchR2Reader(archive).read({...ref,pack:key}),/duplicate/);
 const envelope=JSON.parse(archive.data.get(pack.key));envelope.encoded=gzipSync(Buffer.from('wrong')).toString('base64');archive.data.set(pack.key,JSON.stringify(envelope));await assert.rejects(createMatchR2Reader(archive).read(ref));
});
test('actual protected Worker endpoint reads with D1 unavailable; auth, body bounds and errors remain enforced',async()=>{
 const archive=memory(),r=row('matches'),pack=await packed(archive,'matches',[r]),ref=await matchReference('matches',r,{pack:pack.key});let queries=0;const env={ADMIN_TOKEN:'test-only',ARCHIVE:archive,DB:{prepare(){queries++;throw Error('D1 unavailable');}}};
 const request=(body=JSON.stringify(ref),auth=true,method='POST')=>new Request('https://worker.test/admin/match-data-r2/read',{method,headers:auth?{Authorization:'Basic '+btoa('admin:test-only')}:undefined,...(method==='POST'?{body}:{})});
 const response=await worker.fetch(request(),env,{});assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'no-store');assert.deepEqual((await response.json()).row,r);assert.equal(queries,0);assert.equal((await worker.fetch(request(),{...env,DB:undefined},{})).status,200);
 assert.equal((await worker.fetch(request(undefined,false),env,{})).status,401);assert.equal((await worker.fetch(request(undefined,true,'GET'),env,{})).status,405);assert.equal((await worker.fetch(request('x'.repeat(16385)),env,{})).status,413);assert.equal((await worker.fetch(request('{}'),env,{})).status,400);assert.equal((await worker.fetch(request(),{...env,ARCHIVE:memory()},{})).status,503);assert.equal(queries,0);
});
test('R2-only samples reuse all formats without a D1 client or writes; incomplete/corrupt checkpoints cannot certify',async()=>{
 const archive=memory(),tables={},legacyKeys={};for(const table of Object.keys(MATCH_TABLES)){const r=row(table),s=row(table,'2'),legacy=await archiveMatchDataRow({archive,table,row:r}),pack=await packed(archive,table,[r,s]);tables[table]={packHead:pack.key,examined:2,pending:[],scanDone:true};legacyKeys[table]=[legacy.key];}
 const checkpoint={version:2,databaseId:MATCH_ARCHIVE_DATABASE,done:true,tables};await archive.put(MATCH_ARCHIVE_CHECKPOINT,JSON.stringify(checkpoint));const before=archive.puts,result=await verifyMatchR2Reads({archive,legacyKeys});assert.equal(result.status,'r2_reader_samples_verified');assert.equal(result.cutoverAuthorized,false);assert.equal(result.d1Reads,0);assert.equal(archive.puts,before);for(const t of Object.values(result.tables)){assert.equal(t.packed,2);assert.equal(t.legacy,1);}
 tables.matches.pending=[{keys:['retry']}];await archive.put(MATCH_ARCHIVE_CHECKPOINT,JSON.stringify(checkpoint));await assert.rejects(verifyMatchR2Reads({archive,legacyKeys}),/copy_incomplete/);tables.matches.pending=[];tables.matches.examined=-1;await archive.put(MATCH_ARCHIVE_CHECKPOINT,JSON.stringify(checkpoint));await assert.rejects(verifyMatchR2Reads({archive,legacyKeys}),/copy_incomplete/);
});
test('manual readiness job has R2 credentials only and bounds discovery instead of scanning the bucket',()=>{const flow=readFileSync(new URL('../../../.github/workflows/courtwatch-match-data-r2-readiness.yml',import.meta.url),'utf8'),cli=readFileSync(new URL('../scripts/verify-match-data-r2-reads.mjs',import.meta.url),'utf8');assert.match(flow,/workflow_dispatch:/);assert.doesNotMatch(flow,/schedule:|CLOUDFLARE_API_TOKEN|D1_DATABASE/);assert.match(cli,/MaxKeys=1/);assert.doesNotMatch(cli,/d1 execute|list_buckets|put_object|delete_object/);});

test('concurrent references share one pending pack read and retain independent verified rows',async()=>{
 const archive=memory(),rows=[row('matches','1'),row('matches','2')],pack=await packed(archive,'matches',rows),refs=await Promise.all(rows.map(r=>matchReference('matches',r,{pack:pack.key}))),get=archive.get.bind(archive);let release;
 archive.reads.length=0;archive.get=async key=>{await new Promise(resolve=>release=resolve);return get(key)};
 const reader=createMatchR2Reader(archive),tasks=Array.from({length:20},(_,i)=>reader.read(refs[i%2]));
 await new Promise(resolve=>setImmediate(resolve));assert.equal(typeof release,'function');release();const values=await Promise.all(tasks);
 assert.equal(archive.reads.length,1);assert.deepEqual(values,Array.from({length:20},(_,i)=>rows[i%2]));values[0].id='changed';assert.equal(values[2].id,'1');
});
test('warm snapshot rows stay isolated across bindings, versions, callers and audit reads',async()=>{
 const archive=memory(),other=memory(),r=row('matches'),next={...r,payload:'{"changed":true}'};
 await archiveMatchDataRow({archive,table:'matches',row:r});
 await archiveMatchDataRow({archive,table:'matches',row:next});
 const group=await packed(archive,'matches',[r]);
 const metrics={hits:0,gets:0},read=(ref,bucket=archive)=>createMatchR2Reader(bucket,{warmMetrics:metrics}).read(ref);
 for(const pack of [null,group.key]){
  const ref=await matchReference('matches',r,{pack});
  const first=await read(ref);first.payload='changed';
  assert.deepEqual(await read(ref),r);
  await assert.rejects(read({...ref,keys:['wrong']}),/identity/);
  await assert.rejects(read(ref,other),/missing/);
 }
 assert.equal(metrics.gets,4);
 assert.deepEqual(await read(await matchReference('matches',next)),next);
 archive.data.clear();
 await assert.rejects(createMatchR2Reader(archive).read(await matchReference('matches',r)),/missing/);
});
test('warm rows expire and errors are never retained',async t=>{
 const archive=memory(),r=row('matches'),ref=await matchReference('matches',r);
 const read=()=>createMatchR2Reader(archive,{warmMetrics:{hits:0,gets:0}}).read(ref);
 await assert.rejects(read(),/missing/);
 await archiveMatchDataRow({archive,table:'matches',row:r});await read();archive.data.clear();
 const now=Date.now();t.mock.method(Date,'now',()=>now+300001);
 await assert.rejects(read(),/missing/);
});
