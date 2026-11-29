import test from 'node:test';import assert from 'node:assert/strict';
import {runtimeArchiveD1Query} from '../lib/runtime-archive-d1-query.mjs';
const ok=()=>Response.json({success:true,result:[{success:true,results:[{value:'saved'}],meta:{rows_read:3,rows_written:0}}]});
function setup(fetcher){const delays=[],logs=[],metrics={rowsRead:0,rowsWritten:0};return{delays,logs,metrics,query:runtimeArchiveD1Query({account:'fixture',token:'private-token',id:'fixture',metrics,fetcher,sleep:async ms=>delays.push(ms),log:x=>logs.push(x)})};}
test('SELECT repeats the exact request after JSON and HTML 500s; metrics count successful response only',async()=>{
 const calls=[];const x=setup(async(url,init)=>{calls.push(init);return calls.length===1?Response.json({success:false},{status:500}):calls.length===2?new Response('upstream unavailable',{status:503}):ok();});
 assert.deepEqual(await x.query('SELECT value FROM app_state WHERE key=?',['private-parameter']),[{value:'saved'}]);
 assert.deepEqual(x.delays,[1000,2000]);assert.equal(new Set(calls.map(c=>c.body)).size,1);assert.deepEqual(x.metrics,{rowsRead:3,rowsWritten:0});
 assert.doesNotMatch(x.logs.join(' '),/private-token|private-parameter|app_state/);
});
test('temporary HTTP failures stop after seven attempts without an empty successful result',async()=>{
 let calls=0;const x=setup(async()=>{calls++;return new Response('',{status:500});});
 await assert.rejects(x.query('SELECT 1'),/http_500/);assert.equal(calls,7);assert.deepEqual(x.delays,[1000,2000,4000,8000,16000,30000]);assert.equal(x.metrics.rowsWritten,0);
});
test('no mutation or multi-statement SQL is ever retried after HTTP or transport failure',async()=>{
 for(const sql of ['DELETE FROM runtime_document_chunks WHERE path=?','UPDATE app_state SET value=?','INSERT INTO app_state VALUES(?)','WITH target AS (SELECT 1) DELETE FROM app_state','SELECT 1; DELETE FROM app_state'])for(const transport of [false,true]){
  let calls=0;const x=setup(async()=>{calls++;if(transport)throw new TypeError('fetch failed');return new Response('',{status:500});});
  await assert.rejects(x.query(sql,['x']));assert.equal(calls,1,sql);assert.deepEqual(x.delays,[]);
 }
});
test('permanent errors, malformed success JSON and incomplete source responses fail without retry',async()=>{
 for(const response of [()=>new Response('',{status:403}),()=>new Response('',{status:400}),()=>new Response('broken',{status:200}),()=>Response.json({success:true,result:[{success:false,error:'no such table'}]}),()=>Response.json({success:false,errors:[{code:7500,message:'no such table: missing'}]})]){
  let calls=0;const x=setup(async()=>{calls++;return response();});await assert.rejects(x.query('SELECT 1'));assert.equal(calls,1);assert.deepEqual(x.delays,[]);
 }
});
test('read-only CTEs recover from timeout and D1 overload without advancing to another request',async()=>{
 let calls=0;const x=setup(async()=>{if(++calls===1)throw new DOMException('timeout','TimeoutError');if(calls===2)return Response.json({success:false,errors:[{code:7429,message:'overloaded'}]});return ok();});
 assert.deepEqual(await x.query('WITH current AS (SELECT 1) SELECT * FROM current'),[{value:'saved'}]);assert.equal(calls,3);
});
test('success and no-op responses never retry or change write accounting',async()=>{
 const x=setup(async()=>Response.json({success:true,result:[{success:true,results:[],meta:{rows_read:1,rows_written:2}}]}));
 assert.deepEqual(await x.query('UPDATE app_state SET value=?',['x']),[]);assert.deepEqual(x.metrics,{rowsRead:1,rowsWritten:2});assert.deepEqual(x.delays,[]);
});
