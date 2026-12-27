import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MATCH_TABLES,archiveMatchDataPack,archiveMatchDataRow,matchDataRowText} from '../lib/match-data-r2-archive.mjs';
import {matchReference,matchContentHash} from '../lib/match-data-r2-reader.mjs';
import {createMatchPayloadHydrator,matchPayloadReadDb} from '../lib/match-data-r2-hydration.mjs';
import {createReadOnlyD1Client} from '../lib/read-only-d1-client.mjs';
import {database} from './search-sqlite-fixture.mjs';
import {personalCircuitHistory} from '../lib/personal-tennis-europe-history.mjs';
import worker from '../src/index.js';
function memory(){const data=new Map();return{data,reads:0,puts:0,async get(k){this.reads++;const text=data.get(k);return text===undefined?null:{json:async()=>JSON.parse(text)};},async put(k,text){this.puts++;data.set(k,text);}};}
function row(table,id='1'){return Object.fromEntries(MATCH_TABLES[table].columns.map(k=>[k,k==='payload'?JSON.stringify({name:"O'Brien 🎾",event:'GS14',score:'6-2 6-3',status:'completed',teams:[{players:[{id:'000123',entryType:'WC',seed:2}]}]}):['team_index','is_winner'].includes(k)?0:k==='id'||k==='participant_key'?id:k==='match_id'?'m':k==='played_date'||k==='local_date'?null:k==='circuit'?'tennis-europe':k==='source_player_id'?'000123':k==='tournament_id'?'t':'']));}
async function tag(archive,table,row,{packed=true,project=false}={}){
 const pack=packed?await archiveMatchDataPack({archive,table,rowTexts:[matchDataRowText(table,row)],previous:null}):await archiveMatchDataRow({archive,table,row});
 const reference=await matchReference(table,row,{pack:packed?pack.key:null});
 return JSON.stringify(project?{event:'GS14',__cwMatchR2:{reference,payloadSha256:await matchContentHash(row.payload)}}:reference);
}
test('all tables, legacy and packed references, aliases and JSON-aggregated participants preserve original content exactly',async()=>{
 for(const table of Object.keys(MATCH_TABLES))for(const packed of [false,true])for(const project of [false,true]){
  const archive=memory(),r=row(table),payload=await tag(archive,table,r,{packed,project}),hydrate=createMatchPayloadHydrator(archive),before=archive.puts;
  const input=[{id:'joined-tournament-id',match_payload:payload,history_participants:JSON.stringify([{payload,participant_key:'s'}]),nested:{payload}}];
  const output=await hydrate(input);
  assert.equal(output[0].match_payload,r.payload);assert.equal(JSON.parse(output[0].history_participants)[0].payload,r.payload);assert.equal(output[0].nested.payload,r.payload);
  assert.equal(input[0].match_payload,payload);assert.equal(archive.puts,before);
 }
});
test('normal queries preserve object identity, JSON whitespace, nulls, invalid JSON and unrelated markers; no R2 calls',async()=>{
 const archive=memory(),hydrate=createMatchPayloadHydrator(archive),input=[{payload:' { "teams": [] } ',other:'courtwatch-match-r2 is a label',n:null,nested:[{x:1}],similar:'{"kind":"other"}'}];
 assert.equal(await hydrate(input),input);assert.equal(await hydrate(null),null);assert.equal(archive.reads,0);
 const proto=JSON.parse('{"__proto__":{"payload":"normal"}}');assert.equal(await hydrate(proto),proto);assert.equal({}.payload,undefined);
});
test('missing/corrupt references fail without D1 fallback, rewrites or returning an empty history',async()=>{
 const archive=memory(),r=row('matches'),payload=await tag(archive,'matches',r,{project:true});
 const marker=JSON.parse(payload);marker.__cwMatchR2.payloadSha256='a'.repeat(64);
 await assert.rejects(createMatchPayloadHydrator(archive)([{payload:JSON.stringify(marker)}]),/payload_integrity/);
 marker.__cwMatchR2.payloadSha256=undefined;
 await assert.rejects(createMatchPayloadHydrator(archive)([{payload:JSON.stringify(marker)}]),/payload_reference/);
 const before=archive.puts;archive.data.clear();await assert.rejects(createMatchPayloadHydrator(archive)([{payload}]),/missing/);assert.equal(archive.puts,before);
 await assert.rejects(createMatchPayloadHydrator(archive)([{payload:'{"kind":"courtwatch-match-r2"}'}]),/reference/);
 await assert.rejects(createMatchPayloadHydrator(archive)([{payload:'{"kind":"courtwatch-match-r2",'}]),/reference/);
});
test('native D1 methods keep bindings, metadata, batch statement identity and session methods',async()=>{
 const archive=memory(),r=row('matches'),payload=await tag(archive,'matches',r),nativeStatements=new Set(),calls=[];
 const db={prepare(sql){const target={sql,bind(...params){assert.equal(this,target);calls.push(['bind',params]);return this;},async all(){assert.equal(this,target);calls.push(['all',sql]);return{success:true,meta:{rows_read:1,rows_written:0},results:[{payload}]};},async first(column){assert.equal(this,target);return column?payload:{payload};},async raw(options){assert.equal(this,target);return options?.columnNames?[['payload'],[payload]]:[[payload]];},async run(){assert.equal(this,target);calls.push(['run',sql]);return{success:true,meta:{rows_written:1},results:[]};}};nativeStatements.add(target);return target;},async batch(statements){assert.equal(this,db);assert(statements.every(s=>nativeStatements.has(s)));return Promise.all(statements.map(s=>s.all()));},withSession(bookmark){assert.equal(this,db);calls.push(['session',bookmark]);return{...db,getBookmark(){return 'native-bookmark';}};},exec(sql){assert.equal(this,db);calls.push(['exec',sql]);return{count:1};}};
 const wrapped=matchPayloadReadDb(db,archive),s=wrapped.prepare('selected').bind('000123');
 const result=await s.all();assert.equal(result.results[0].payload,r.payload);assert.deepEqual(result.meta,{rows_read:1,rows_written:0});
 assert.equal((await s.first()).payload,r.payload);assert.equal(await s.first('payload'),r.payload);assert.deepEqual(await s.raw({columnNames:true}),[['payload'],[r.payload]]);
 assert.equal((await wrapped.batch([s]))[0].results[0].payload,r.payload);assert.equal((await s.run()).meta.rows_written,1);
 const session=wrapped.withSession('first-primary');assert.equal(session.getBookmark(),'native-bookmark');assert.equal((await session.prepare('session').all()).results[0].payload,r.payload);assert.deepEqual(wrapped.exec('native'),{count:1});
 assert.equal(calls.filter(c=>c[0]==='all').length,3);assert.equal(matchPayloadReadDb(undefined,archive),undefined);
});
test('CLI hydration remains read-only, supports raw archive mode and adds no D1 requests',async()=>{
 const archive=memory(),r=row('matches'),payload=await tag(archive,'matches',r);let calls=0;
 const execute=async()=>{calls++;return[{payload}]};const client=createReadOnlyD1Client(execute,{archive});
 assert.equal((await client.query('SELECT payload FROM matches'))[0].payload,r.payload);assert.equal(calls,1);
 await assert.rejects(client.query('DELETE FROM matches'),/read_only/);assert.equal(calls,1);
 const raw=createReadOnlyD1Client(execute,{archive,hydrateMatches:false});assert.equal((await raw.query('SELECT payload FROM matches'))[0].payload,payload);assert.equal(calls,2);
 const source=readFileSync(new URL('../scripts/archive-match-data-r2.mjs',import.meta.url),'utf8');assert.match(source,/hydrateMatches:true,archive/);
});
test('real app snapshot and personal history are identical with content exclusively in R2; read requests write nothing',async()=>{
 const d=database({identityMapping:true}),archive=memory(),player={id:'person:r2',canonicalId:'person:r2',name:'R2 Player',sourceCircuit:'fitp',membershipCard:'000123',nationality:'ITA'};
 try{
  d.execute('INSERT INTO tournaments VALUES(?,?,?,?,?,?)',['t','fitp','t','2026-12-01','2026-12-07',JSON.stringify({name:'Test torneo',startDate:'2026-12-01',endDate:'2026-12-07'})]);
  d.execute('INSERT INTO matches VALUES(?,?,?,?,?)',['m','t','fitp','2026-12-02',JSON.stringify({event:'GS14',score:'6-2 6-3',status:'completed',round:'Final',sourceUrl:'https://example.test/draw'})]);
  for(const [key,id,name,team,winner]of [['self','000123','R2 Player',0,1],['other','000456','Opponent',1,0]])d.execute('INSERT INTO match_participants VALUES(?,?,?,?,?,?,?,?,?)',['m',key,id,name,name.toLowerCase(),'ITA',team,winner,JSON.stringify({seed:2,entryType:'WC',ranking:'3.1'})]);
  d.execute('INSERT INTO results VALUES(?,?,?,?,?,?)',['result','t','m','fitp','2026-12-02',JSON.stringify({score:'6-2 6-3'})]);
  d.execute('INSERT INTO schedules VALUES(?,?,?,?,?,?)',['schedule','t','m','fitp','2026-12-02',JSON.stringify({court:'1'})]);
  const sourceKey='fitp|id:000123';d.execute('INSERT INTO user_app_player_additions VALUES(?,?,?,?,?)',['user-federico-181099',player.id,sourceKey,JSON.stringify(player),'2026-12-02']);d.execute('INSERT INTO user_app_other_players VALUES(?,?,?)',['user-federico-181099',player.id,'2026-12-02']);
  const request=(ctx)=>worker.fetch(new Request('https://example.test/app/api/app-snapshot?group=others',{headers:{'Cf-Access-Authenticated-User-Email':'federico181099@gmail.com','X-CourtWatch-Group':'others'}}),{DB:d.db,ARCHIVE:archive},ctx);
  const legacy=await personalCircuitHistory(d.db,player);assert.equal(legacy.matches.length,1);
  const baselineResponse=await request();assert.equal(baselineResponse.status,200);const baseline=await baselineResponse.json();assert.equal(baseline.matches.length,1);
  for(const [table,definition]of Object.entries(MATCH_TABLES))for(const r of d.execute('SELECT * FROM '+table)){
   const payload=await tag(archive,table,r,{project:true});d.execute('UPDATE '+table+' SET payload=? WHERE '+definition.keys.map(k=>k+'=?').join(' AND '),[payload,...definition.keys.map(k=>r[k])]);
  }
  const before=d.writes(),puts=archive.puts;
  assert.deepEqual(await personalCircuitHistory(matchPayloadReadDb(d.db,archive),player),legacy);
  const response=await request();assert.equal(response.status,200,await response.clone().text());const actual=await response.json();
  assert.deepEqual(actual.matches,baseline.matches);assert.deepEqual(actual.tournaments,baseline.tournaments);assert.deepEqual(actual.players,baseline.players);
  assert.equal(d.writes(),before);assert.equal(archive.puts,puts);assert(archive.reads>0);
  const ctx={waitUntil(){}},start=archive.reads;
  assert.deepEqual((await (await request(ctx)).json()).matches,baseline.matches);
  const cold=archive.reads-start;assert.ok(cold>0);
  assert.deepEqual((await (await request(ctx)).json()).matches,baseline.matches);
  assert.equal(archive.reads-start,cold);
  assert.equal(archive.puts,puts);assert.equal(d.writes(),before);
  archive.data.clear();const log=console.error;console.error=()=>{};try{const failed=await request();assert.equal(failed.status,500);assert.deepEqual(await failed.json(),{error:'internal_error'});}finally{console.error=log;}
  assert.equal(d.writes(),before);assert.equal(archive.puts,puts);
 }finally{d.close();}
});

import {shortToken} from '../lib/match-data-r2-reader.mjs';
import {preview} from '../../../tools/match-r2-size-preview.mjs';
test('short token preserves SQL fields and exact legacy and packed reads without writes',async()=>{
 const archive=memory(),rows={};
 for(const table of Object.keys(MATCH_TABLES)){
  rows[table]=[];
  for(const packed of [true,false]){
   const r=row(table,'long-key-'+packed),payload=await tag(archive,table,r,{packed,project:true});
   rows[table].push({...r,payload});
   const v=JSON.parse(payload),m=v.__cwMatchR2;
   m.reference=shortToken(m.reference);
   const hydrate=createMatchPayloadHydrator(archive);
   assert.equal(await hydrate(JSON.stringify(v)),r.payload);
   m.reference+='!';
   await assert.rejects(hydrate(JSON.stringify(v)));
  }
 }
 const puts=archive.puts;
 const stats=await preview(async sql=>rows[sql.match(/FROM (\w+)/)[1]],archive);
 for(const s of Object.values(stats)){assert.equal(s.verified,2);assert.ok(s.savedBytes>0);}
 assert.equal(archive.puts,puts);
 console.log('FIXTURE_BYTES',JSON.stringify(stats));
});

test('real R2 hydration reads four independent objects concurrently, preserving nested ordering and input',async()=>{
 const archive=memory(),rows=Array.from({length:12},(_,i)=>row('matches',String(i))),input=[];
 for(const r of rows)input.push({id:r.id,payload:await tag(archive,'matches',r,{packed:false})});
 const before=JSON.stringify(input),get=archive.get.bind(archive),gates=[];let active=0,peak=0,calls=0;
 archive.get=async key=>{calls++;peak=Math.max(peak,++active);await new Promise(resolve=>gates.push(()=>{active--;resolve()}));return get(key);};
 const pending=createMatchPayloadHydrator(archive)({results:input});
 const tick=()=>new Promise(resolve=>setImmediate(resolve));await tick();assert.equal(calls,4);assert.equal(peak,4);
 for(let i=0;i<12;i++){while(!gates[i])await tick();gates[i]();await tick();assert(peak<=4);}
 const result=await pending;assert.equal(calls,12);assert.equal(peak,4);assert.equal(JSON.stringify(input),before);
 assert.deepEqual(result.results.map(r=>r.id),rows.map(r=>r.id));assert.deepEqual(result.results.map(r=>r.payload),rows.map(r=>r.payload));
});
test('failed parallel hydration stops queued object reads and never returns a partial success',async()=>{
 const archive=memory(),input=[];
 for(let i=0;i<12;i++)input.push({payload:await tag(archive,'matches',row('matches',String(i)),{packed:false})});
 const get=archive.get.bind(archive),gates=[];let calls=0;
 archive.get=async key=>{const index=calls++;await new Promise((resolve,reject)=>gates.push(index===0?()=>reject(Error('storage_failed')):resolve));return get(key);};
 const pending=createMatchPayloadHydrator(archive)(input),checked=assert.rejects(pending,/storage_failed/);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,4);gates[0]();await checked;
 for(const release of gates.slice(1))release();await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,4);
});
