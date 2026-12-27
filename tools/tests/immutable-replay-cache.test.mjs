import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {immutableReplayCache} from '../lib/immutable-replay-cache.mjs';
const env={R2_ACCOUNT_ID:'account',R2_BUCKET:'bucket',R2_ACCESS_KEY_ID:'access',R2_SECRET_ACCESS_KEY:'secret'},key='match-data/v1/objects/matches/'+'a'.repeat(64)+'.json';
async function fixture(fn){const directory=await fs.mkdtemp(path.join(os.tmpdir(),'cw-cache-'));try{await fn(directory)}finally{await fs.rm(directory,{recursive:true,force:true})}}
test('same immutable object is read once across independent clients/process caches; data is cloned and ciphertext persisted',()=>fixture(async directory=>{let calls=0;const client={get:async()=>{calls++;return{json:async()=>({privateName:'private-player'})}}};const a=immutableReplayCache(client,{directory,env});const results=await Promise.all(Array.from({length:10},()=>a.get(key)));assert.equal(calls,1);const value=await results[0].json();value.privateName='changed';assert.equal((await results[1].json()).privateName,'private-player');const b=immutableReplayCache(client,{directory,env});assert.equal((await(await b.get(key)).json()).privateName,'private-player');assert.equal(calls,1);const namespace=(await fs.readdir(directory))[0],file=(await fs.readdir(path.join(directory,namespace)))[0];assert.equal((await fs.readFile(path.join(directory,namespace,file))).includes(Buffer.from('private-player')),false)}));
test('mutable pointers, missing objects, failed reads and unconfigured encryption are not cached',()=>fixture(async directory=>{let calls=0;const client={get:async()=>{calls++;return null}};const a=immutableReplayCache(client,{directory,env});await a.get('fitp/cache/pointers/current.json');await a.get('fitp/cache/pointers/current.json');await a.get(key);await a.get(key);assert.equal(calls,4);let errors=0;const b=immutableReplayCache({get:async()=>{errors++;throw Error('denied')}},{directory,env});await assert.rejects(b.get(key),/denied/);await assert.rejects(b.get(key),/denied/);assert.equal(errors,2);const c=immutableReplayCache(client,{directory,env:{}});await c.get(key);await c.get(key);assert.equal(calls,6)}));
test('different credentials cannot reuse ciphertext; corrupted cache refetches instead of returning unverified bytes',()=>fixture(async directory=>{let calls=0;const client={get:async()=>{calls++;return{json:async()=>({v:1})}}};await immutableReplayCache(client,{directory,env}).get(key);await immutableReplayCache(client,{directory,env:{...env,R2_BUCKET:'other'}}).get(key);assert.equal(calls,2);for(const ns of await fs.readdir(directory))for(const f of await fs.readdir(path.join(directory,ns)))await fs.writeFile(path.join(directory,ns,f),'broken');await immutableReplayCache(client,{directory,env}).get(key);assert.equal(calls,3)}));
test('bounded disk budget evicts rather than growing without limit',()=>fixture(async directory=>{let calls=0;const a=immutableReplayCache({get:async()=>{calls++;return{json:async()=>({v:'x'.repeat(60)})}}},{directory,env,maxBytes:150});await a.get(key);await a.get(key.replace('a'.repeat(64),'b'.repeat(64)));await a.get(key);assert.equal(calls,3)}));

test('real replay adapter uses encrypted cache while keeping mutable reads live',()=>fixture(async directory=>{
 const {readOnlyReplayArchive}=await import('../read-only-replay-archive.mjs');
 const prior=process.env.COURTWATCH_R2_REPLAY_CACHE_DIR;process.env.COURTWATCH_R2_REPLAY_CACHE_DIR=directory;
 try{
  let calls=0;const actualEnv={...env,R2_ACCOUNT_ID:'a'.repeat(32)},fetcher=async()=>{calls++;return new Response(JSON.stringify({version:1,test:'data'}),{status:200})};
  const a=readOnlyReplayArchive({env:actualEnv,fetcher});assert.equal((await(await a.get(key)).json()).test,'data');
  const b=readOnlyReplayArchive({env:actualEnv,fetcher});assert.equal((await(await b.get(key)).json()).test,'data');assert.equal(calls,1);
  await a.get('fitp/cache/pointers/current.json');await b.get('fitp/cache/pointers/current.json');assert.equal(calls,3);assert.equal('put' in a,false);
 }finally{if(prior===undefined)delete process.env.COURTWATCH_R2_REPLAY_CACHE_DIR;else process.env.COURTWATCH_R2_REPLAY_CACHE_DIR=prior}
}));

test('runtime audit reuses 1599 immutable objects across runs; changed keys and mutable pointers stay fresh',()=>fixture(async directory=>{
 let reads=0;const archive={get:async key=>{reads++;return{json:async()=>({key})}}};
 const keys=Array.from({length:1599},(_,i)=>'runtime/documents/v1/'+i.toString(16).padStart(64,'0')+'/dist/v3/players.json');
 const cold=immutableReplayCache(archive,{directory,env});for(const key of keys)await cold.get(key);assert.equal(reads,1599);
 const warm=immutableReplayCache(archive,{directory,env});for(const key of keys)await warm.get(key);assert.equal(reads,1599);
 await warm.get('runtime/documents/v1/'+'f'.repeat(64)+'/dist/v3/players.json');assert.equal(reads,1600);
 await warm.get('runtime/documents/pointers/current.json');await warm.get('runtime/documents/pointers/current.json');assert.equal(reads,1602);
}));
