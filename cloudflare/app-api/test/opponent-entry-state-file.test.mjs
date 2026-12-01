import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {writeOpponentEntryStateFile,readOpponentEntryStateFile} from '../lib/opponent-entry-state-file.mjs';
const row=i=>({circuit:'itf',source_player_id:String(i),normalized_name:'cerna',display_name:'Černá "test"',payload:JSON.stringify({name:'Černá',tournaments:[{id:i,score:'6-4\n6-2',value:'x'.repeat(2048)}]})});
async function temp(fn){const dir=await mkdtemp(join(tmpdir(),'cw-state-'));try{await fn(join(dir,'remote.json'),dir);}finally{await rm(dir,{recursive:true,force:true});}}
test('row-wise format preserves exact payloads, ordering and scoped bucket hashes without aggregate stringify',()=>temp(async file=>{
 const rows=Array.from({length:3000},(_,i)=>row(i));Object.defineProperty(rows,'toJSON',{value:()=>{throw Error('aggregate serialization forbidden');}});
 const state={rows,scopeBuckets:[{circuit:'itf',bucket:3,hash:'abc'}]};await writeOpponentEntryStateFile(file,state);const actual=await readOpponentEntryStateFile(file);
 assert.deepEqual(actual.rows,[...rows]);assert.deepEqual(actual.scopeBuckets,state.scopeBuckets);const text=await readFile(file,'utf8');assert.equal(text.trimEnd().split('\n').length,rows.length+2);
}));
test('legacy JSON input remains compatible with existing seed fixtures',()=>temp(async file=>{const state={rows:[row(1)],scopeBuckets:[]};await writeFile(file,JSON.stringify(state,null,2));assert.deepEqual(await readOpponentEntryStateFile(file),state);}));
test('empty exports preserve missing versus empty bucket scope',()=>temp(async file=>{for(const state of [{rows:[]},{rows:[],scopeBuckets:[]}]){await writeOpponentEntryStateFile(file,state);assert.deepEqual(await readOpponentEntryStateFile(file),state);}}));
test('truncated, invalid, count-mismatched and trailing-data files fail closed',()=>temp(async file=>{
 await writeOpponentEntryStateFile(file,{rows:[row(1)]});const text=await readFile(file,'utf8');
 for(const damaged of [text.split('\n').slice(0,-2).join('\n')+'\n',text.replace('"rows":1','"rows":2'),text+'{}\n',text.replace('"source_player_id":"1"','"source_player_id":null')]){await writeFile(file,damaged);await assert.rejects(readOpponentEntryStateFile(file));}
}));
test('failed writes retain the prior valid file and remove partial output',()=>temp(async(file,dir)=>{await writeOpponentEntryStateFile(file,{rows:[row(1)]});await assert.rejects(writeOpponentEntryStateFile(file,{rows:[row(2),{circuit:'itf'}]}));assert.deepEqual((await readOpponentEntryStateFile(file)).rows,[row(1)]);assert.deepEqual(await readdir(dir),['remote.json']);}));
