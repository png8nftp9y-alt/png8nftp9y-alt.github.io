import test from 'node:test';import assert from 'node:assert/strict';import worker from '../src/index.js';
const id='6844878B-20BB-4033-8511-0C27C81BFBFE';
test('authenticated app retrieves compact links from R2 without contacting FITP',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>{throw Error('app must not call FITP')};let reads=0;
 try{const response=await worker.fetch(new Request('https://courtwatch.example/app/api/fitp-draw-links?competitionId='+id+'&withParticipants=1',{headers:{'Cf-Access-Authenticated-User-Email':'federico181099@gmail.com'}}),{DB:{prepare(){return{bind(){return this},async first(){return null}}}},ARCHIVE:{async get(key){reads++;assert.match(key,/fitp\/draw-links-lite\/v1\//);return{json:async()=>({version:1,competitionId:id,checkedAt:'2026-12-10T09:00:00Z',complete:true,draws:[]})}}}});assert.equal(response.status,200);assert.equal(reads,1);assert.equal((await response.json()).participantsComplete,true)}finally{globalThis.fetch=original}
});
