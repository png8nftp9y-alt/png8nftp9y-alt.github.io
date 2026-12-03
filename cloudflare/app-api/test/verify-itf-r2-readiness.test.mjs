import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {verifyItfR2Page} from '../lib/verify-itf-r2-readiness.mjs';
const text=JSON.stringify({players:['è🎾']}),hash=createHash('sha256').update(text).digest('hex');
const row={draw_key:'J-TEST|B-S-M-KO',content_sha256:hash,chunk_count:1,content_bytes:Buffer.byteLength(text)};
const value={version:1,drawKey:row.draw_key,sha256:hash,bytes:row.content_bytes,encoding:'gzip-base64',encoded:gzipSync(text).toString('base64')};
const base={query:async(sql,params)=>{assert.doesNotMatch(sql,/chunks/);assert.match(sql,/WHERE \(draw_key,content_sha256\)>/);assert.deepEqual(params,['','',10]);return[row]},archive:{get:async()=>({json:async()=>value})},table:'itf_draw_documents'};
test('application reader verifies UTF-8 bytes from R2 without any D1 content request',async()=>{assert.deepEqual(await verifyItfR2Page(base),{verified:1,bytes:row.content_bytes,cursor:[row.draw_key,hash],done:true})});
test('missing R2 cannot fall back to D1 and cannot advance progress',async()=>{await assert.rejects(verifyItfR2Page({...base,archive:{get:async()=>null}}),/d1_content_forbidden/)});
test('R2 corruption and denied access stop verification',async()=>{await assert.rejects(verifyItfR2Page({...base,archive:{get:async()=>({json:async()=>({...value,bytes:1})})}}),/object_identity/);await assert.rejects(verifyItfR2Page({...base,archive:{get:async()=>{throw Error('denied')}}}),/denied/)});
test('unverified headers use same R2 reader without upgrading participation',async()=>{const out=await verifyItfR2Page({...base,table:'itf_draw_unverified_documents'});assert.equal(out.verified,1)});
test('page boundary advances only verified keys; invalid table is refused',async()=>{const out=await verifyItfR2Page({...base,limit:1,query:async()=>[row]});assert.equal(out.done,false);await assert.rejects(verifyItfR2Page({...base,table:'players'}),/invalid_page/)});

test('versions sharing a draw key remain pageable across a full page',async()=>{let passed;await verifyItfR2Page({...base,cursor:[row.draw_key,'a'.repeat(64)],query:async(sql,params)=>{passed=params;return []}});assert.deepEqual(passed,[row.draw_key,'a'.repeat(64),10])});
