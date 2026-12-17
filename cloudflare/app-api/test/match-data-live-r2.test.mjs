import {prepareMatchReferenceImport} from '../lib/match-reference-import.mjs';
import {createMatchPayloadHydrator} from '../lib/match-data-r2-hydration.mjs';
import {database} from './search-sqlite-fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import {rowsFromMatchImport,publishMatchImport,liveMatchHashes,MATCH_LIVE_HEAD} from '../lib/match-data-live-r2.mjs';
import {MATCH_TABLES,runMatchDataArchive} from '../lib/match-data-r2-archive.mjs';
import {itfParticipantSQL} from '../../../src/v3/itf-match-participants.mjs';
const esc=x=>"'"+String(x).replaceAll("'","''")+"'";
const row=(id='m',payload=JSON.stringify({name:"O'Brien; -- test /* 🎾 */",nested:{x:1}}))=>({id,tournament_id:'t',circuit:'itf',played_date:'2026-12-14',payload});
const insert=(table,r,select=false)=>`INSERT INTO ${table}(${Object.keys(r).join(',')}) ${select?'SELECT '+Object.values(r).map(x=>typeof x==='number'?x:x===null?'NULL':esc(x)).join(',')+' WHERE 1=1':'VALUES('+Object.values(r).map(x=>typeof x==='number'?x:x===null?'NULL':esc(x)).join(',')+')'} ON CONFLICT DO NOTHING;`;
function memory(){const data=new Map(),puts=[];return{data,puts,async get(k){const s=data.get(k);return s===undefined?null:{json:async()=>JSON.parse(s)};},async put(k,s){puts.push(k);data.set(k,s);}};}
test('exact full-row extraction matches SQLite, including quotes, comments, NULL and Unicode',()=>{
 const samples=[['matches',row()],['results',{id:'r',tournament_id:'t',match_id:'m',circuit:'itf',played_date:null,payload:'{"score":"6-1"}'}],['schedules',{id:'s',tournament_id:'t',match_id:'m',circuit:'itf',local_date:'',payload:'{}'}],['match_participants',{match_id:'m',participant_key:'p',source_player_id:'',display_name:"O'Brien",normalized_name:'o brien',nationality:'ITA',team_index:0,is_winner:1,payload:'{}'}]];
 for(const select of [false,true])for(const [table,r]of samples){const sql='-- header;\n/* comment */\n'+insert(table,r,select);assert.deepEqual(rowsFromMatchImport(sql),[{table,row:r}]);
  const result=execFileSync('python3',['-c',`import sqlite3,json,sys\nx=json.load(sys.stdin);d=sqlite3.connect(':memory:');d.row_factory=sqlite3.Row;d.execute('CREATE TABLE '+x['table']+'('+','.join(c+(' INTEGER' if c in ['team_index','is_winner'] else ' TEXT') for c in x['columns'])+')');d.executescript(x['sql']);print(json.dumps(dict(d.execute('SELECT * FROM '+x['table']).fetchone())))`],{input:JSON.stringify({table,columns:MATCH_TABLES[table].columns,sql}),encoding:'utf8'});assert.deepEqual(JSON.parse(result),r);
 }
});
test('all real ITF participant statements preserve their complete projection and source guard',()=>{
 const m={id:'m',winnerTeam:0,teams:[{players:[{id:'p',name:"Luca O'Brien",nationality:'ITA'}]}]};
 const sql=itfParticipantSQL(m).join('\n'),rows=rowsFromMatchImport(sql);assert.equal(rows.length,1);assert.equal(rows[0].row.display_name,"Luca O'Brien");assert.equal(rows[0].row.is_winner,1);
});
test('unsupported/partial plans fail closed before any R2 write',async()=>{
 for(const sql of ["INSERT INTO matches VALUES('x');","INSERT INTO matches(id) VALUES('x');",insert('matches',row()).replace("'m'",'lower(\'M\')'),insert('matches',row()).replace('VALUES(', 'VALUES(').replace(') ON CONFLICT',"),('extra') ON CONFLICT"),"UPDATE matches SET payload='{}' WHERE id='m';","INSERT INTO matches(id,tournament_id,circuit,played_date,payload) SELECT id,'t','itf','','{}' FROM other;",insert('matches',row('x','invalid')),insert('matches',row())+"INSERT INTO matches(id) VALUES('bad');"]){const archive=memory();await assert.rejects(publishMatchImport({sqlTexts:[sql],archive}));assert.equal(archive.puts.length,0);}
 assert.throws(()=>rowsFromMatchImport("SELECT 'unclosed;"),/incomplete/);
});
test('verified grouped saves are reusable with zero PUTs on identical retry',async()=>{
 const archive=memory(),sqlTexts=[Array.from({length:121},(_,i)=>insert('matches',row('m'+i))).join('\n')];
 const first=await publishMatchImport({sqlTexts,archive});assert.equal(first.rows,121);assert.equal(first.packs,3);assert.equal(first.packsWritten,3);assert.equal(archive.puts.length,5);
 const count=archive.puts.length,again=await publishMatchImport({sqlTexts,archive});assert.equal(again.packsWritten,0);assert.equal(archive.puts.length,count);assert.equal((await liveMatchHashes({archive,table:'matches'})).size,121);
});
test('new payload versions retain old versions and receipts; duplicate identities do not corrupt packs',async()=>{
 const archive=memory();await publishMatchImport({sqlTexts:[insert('matches',row())],archive});const old=[...archive.data.keys()];
 await publishMatchImport({sqlTexts:[insert('matches',row('m','{"changed":true}'))+insert('matches',row())],archive});
 for(const key of old)assert.ok(archive.data.has(key));assert.equal((await liveMatchHashes({archive,table:'matches'})).size,2);
});
test('failed PUT or corrupted readback blocks the subsequent D1 operation and retry preserves acquired packs',async()=>{
 for(const mode of ['put','readback','head']){const archive=memory(),put=archive.put.bind(archive);let d1Writes=0,broken=true;
  archive.put=async(k,s)=>{if(broken&&mode==='put')throw Error('R2 unavailable');await put(k,s);if(broken&&mode==='readback'&&k.includes('/packs/'))archive.data.set(k,'{}');if(broken&&mode==='head'&&k===MATCH_LIVE_HEAD)archive.data.delete(k);};
  const run=async()=>{await publishMatchImport({sqlTexts:[insert('matches',row())],archive});d1Writes++;};await assert.rejects(run());assert.equal(d1Writes,0);
  broken=false;if(mode==='readback')for(const k of archive.data.keys())if(k.includes('/packs/'))archive.data.delete(k);await run();assert.equal(d1Writes,1);
 }
});
test('all input files are validated before first publication; unrelated imports need no R2 credentials',async()=>{
 const archive=memory();await assert.rejects(publishMatchImport({sqlTexts:[insert('matches',row()),"INSERT INTO matches(id) VALUES('bad');"],archive}));assert.equal(archive.puts.length,0);
 const result=await publishMatchImport({sqlTexts:["INSERT INTO rankings(id) VALUES('x');"],archive:{get(){throw Error('not needed');}}});assert.equal(result.rows,0);
});
test('reconciliation reuses live packs without new pack PUTs or D1 writes',async()=>{
 const archive=memory(),r=row();await publishMatchImport({sqlTexts:[insert('matches',r)],archive});const before=archive.puts.length;
 const query=async sql=>{if(/COUNT\(/i.test(sql))return[{total:sql.includes('FROM matches')?1:0}];if(sql.includes('FROM matches')&&!sql.includes('WHERE'))return[r];return[];};
 const result=await runMatchDataArchive({archive,query,sleep:async()=>{}});assert.equal(result.packRowsReused,1);assert.equal(result.packObjectsWritten,0);assert.equal(result.d1Writes,0);assert.ok(archive.puts.slice(before).every(k=>!k.includes('/packs/')));
});
test('production imports enforce R2 preflight under the shared writer lease',async()=>{
 const root=new URL('../../../',import.meta.url),read=p=>fs.readFile(new URL(p,root),'utf8');
 const guard=await read('cloudflare/app-api/scripts/guard-d1-import.mjs');assert.match(guard,/await prepareMatchReferenceImport/);
 for(const [name,needle,write]of [['courtwatch-cloudflare-app-api.yml','guard-d1-import.mjs seed-universal/*.sql','--file "$sql_file"'],['courtwatch-tennis-europe-agenda.yml','guard-d1-import.mjs seed-tennis-europe-oop/delta/*.sql','prepare-tennis-europe-delta.mjs import'],['courtwatch-itf-draw-d1-sync.yml','guard-d1-import.mjs "${sql_files[@]}"','--file "$sql_file"']]){
  const text=await read('.github/workflows/'+name);assert.match(text,/group: courtwatch-d1-writes/);assert.ok(text.indexOf(needle)>=0&&text.indexOf(needle)<text.indexOf(write));assert.match(text,/R2_BUCKET:/);assert.match(text,/R2_SECRET_ACCESS_KEY:|AWS_SECRET_ACCESS_KEY:/);
 }
});
test('actual Tennis Europe generator: all four table payloads are archived before import',async t=>{
 const os=await import('node:os'),path=await import('node:path'),root=await fs.mkdtemp(path.join(os.tmpdir(),'live-r2-te-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const cwd=path.join(root,'cloudflare/app-api');await fs.mkdir(cwd,{recursive:true});await fs.mkdir(path.join(root,'dist/v3'),{recursive:true});
 const source={status:'green',tournaments:[{competitionId:'A',startDate:'2026-12-14',endDate:'2026-12-20'}],matches:[{id:'m',competitionId:'A',date:'20261214',status:'completed',round:'Final',score:'6-1 6-1',winnerTeamIndex:0,winnerPlayerIds:['1'],teams:[['1'],['2']],players:[{id:'1',name:"O'Brien; 🎾",nationality:'ITA'},{id:'2',name:'B',nationality:'ITA'}]}]};
 for(const name of ['historical','live'])await fs.writeFile(path.join(root,'dist/v3/tennis_europe_oop_'+name+'.json'),JSON.stringify(source));
 execFileSync(process.execPath,[new URL('../scripts/generate-tennis-europe-oop-seed.mjs',import.meta.url).pathname],{cwd,env:{...process.env,TE_INCREMENTAL:'1',TE_SYNC_HISTORICAL:'1'},stdio:'pipe'});
 const dir=path.join(cwd,'seed-tennis-europe-oop'),sqlTexts=[];for(const name of (await fs.readdir(dir)).filter(n=>n.endsWith('.sql')))sqlTexts.push(await fs.readFile(path.join(dir,name),'utf8'));
 const rows=sqlTexts.flatMap(rowsFromMatchImport);assert.deepEqual(Object.fromEntries(Object.keys(MATCH_TABLES).map(table=>[table,rows.filter(r=>r.table===table).length])),{matches:1,results:1,schedules:1,match_participants:2});
 const archive=memory(),proof=await publishMatchImport({sqlTexts,archive});assert.equal(proof.rows,5);for(const table of Object.keys(MATCH_TABLES))assert.ok((await liveMatchHashes({archive,table})).size);
 const prepared=await prepareMatchReferenceImport({sqlTexts,archive}),d=database({readChecks:true});try{for(const sql of prepared.sqlTexts)await d.query(sql);const m=d.execute('SELECT * FROM matches')[0];assert(JSON.parse(m.payload).__cwMatchR2);assert.equal((await createMatchPayloadHydrator(archive)([m]))[0].payload,rows.find(r=>r.table==='matches').row.payload);const before=d.execute('SELECT * FROM match_participants ORDER BY participant_key');for(const sql of prepared.sqlTexts)await d.query(sql);assert.deepEqual(d.execute('SELECT * FROM match_participants ORDER BY participant_key'),before);}finally{d.close();}
});
