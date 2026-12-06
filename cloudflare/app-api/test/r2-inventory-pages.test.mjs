import test from 'node:test';import assert from 'node:assert/strict';
import {listR2Inventory} from '../../../.github/scripts/r2-inventory-pages.mjs';
const response=page=>({status:0,stdout:JSON.stringify(page)});
test('all pages are listed once with native continuation and auto-pagination disabled',()=>{
 const calls=[],progress=[];
 const result=listR2Inventory(args=>{calls.push(args);return response(calls.length===1?{IsTruncated:true,NextContinuationToken:'next',Contents:[{Key:'a',Size:12,ETag:'one'}]}:{IsTruncated:false,Contents:[{Key:'b',Size:34,ETag:'two'}]});},'fixture',{onPage:p=>progress.push(p)});
 assert.equal(result.success,true);assert.equal(result.pages,2);assert.equal(result.objects.reduce((s,x)=>s+x.Size,0),46);
 assert.ok(calls.every(a=>a.includes('--no-paginate')&&a[a.indexOf('--max-keys')+1]==='1000'));assert.equal(calls[1][calls[1].indexOf('--continuation-token')+1],'next');assert.equal(progress[1].objects,2);
});
test('inventory greater than the former 64 MiB buffer succeeds in bounded pages',()=>{
 let pages=0,bytes=0;
 const result=listR2Inventory(()=>{const page=pages++,body={IsTruncated:pages<75,NextContinuationToken:'p'+pages,Contents:Array.from({length:1000},(_,i)=>({Key:'x'.repeat(900)+'/'+page+'/'+i,Size:1,ETag:'etag'}))};const r=response(body);bytes+=Buffer.byteLength(r.stdout);assert.ok(Buffer.byteLength(r.stdout)<2*1024*1024);return r;},'fixture');
 assert.ok(bytes>64*1024*1024);assert.equal(result.success,true);assert.equal(result.pages,75);assert.equal(result.objects.length,75000);assert.equal(new Set(result.objects.map(x=>x.Key)).size,75000);
});
test('failed later page never returns a certified partial object list',()=>{
 let calls=0;const r=listR2Inventory(()=>++calls===1?response({IsTruncated:true,NextContinuationToken:'next',Contents:[{Key:'a',Size:1}]}):{status:null,error:{code:'ENOBUFS'}},'fixture');
 assert.equal(r.success,false);assert.equal(r.errorCode,'ENOBUFS');assert.equal(r.pagesRead,1);assert.equal(r.objectsRead,1);assert.equal(r.objects,undefined);
});
test('empty bucket is a genuine successful zero inventory',()=>{const r=listR2Inventory(()=>response({IsTruncated:false,KeyCount:0}),'fixture');assert.equal(r.success,true);assert.deepEqual(r.objects,[]);});
test('malformed pages and broken continuation cannot certify complete inventory',()=>{
 for(const body of ['invalid','{}',JSON.stringify({IsTruncated:false,Contents:[{Key:'bad',Size:-1}]}),JSON.stringify({IsTruncated:true,Contents:[]})])assert.equal(listR2Inventory(()=>({status:0,stdout:body}),'fixture').success,false);
 let calls=0;const r=listR2Inventory(()=>{calls++;return response({IsTruncated:true,NextContinuationToken:'same',Contents:[]});},'fixture');assert.equal(r.success,false);assert.equal(r.reason,'invalid_list_continuation');assert.equal(calls,2);
});
