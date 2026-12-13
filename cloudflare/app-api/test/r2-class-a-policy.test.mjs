import test from 'node:test';import assert from 'node:assert/strict';
import {inventoryScope,reusableInventory} from '../../../.github/scripts/r2-inventory-policy.mjs';
import {r2UsageRows} from '../lib/cloudflare-storage-usage.mjs';
const scope=inventoryScope({R2_ACCOUNT_ID:'account',R2_BUCKET:'bucket'}),now=new Date('2026-12-13T12:00:00Z');
const snapshot=()=>({r2:{inventory:{checkedAt:'2026-12-13T01:00:00Z',scope},structure:{success:true,objects:1000,bytes:4000,pages:1,prefixes:{one:{objects:1000,bytes:4000}}}}});
test('automatic audits reuse a complete fresh scoped inventory without moving its timestamp',()=>{const r=reusableInventory(snapshot(),{periodic:true,now,scope});assert.equal(r.structure.objects,1000);assert.equal(r.inventory.checkedAt,'2026-12-13T01:00:00Z');assert.equal(r.inventory.mode,'reused')});
test('manual audit always performs full inventory; expiry, future date, foreign bucket, missing or failed inventory cannot be reused',()=>{assert.equal(reusableInventory(snapshot(),{now,scope}),null);for(const edit of [s=>s.r2.inventory.checkedAt='2026-12-12T12:00:00Z',s=>s.r2.inventory.checkedAt='2026-12-14T01:00:00Z',s=>s.r2.inventory.scope='other',s=>delete s.r2.inventory,s=>s.r2.structure.success=false,s=>s.r2.structure.bytes=999,s=>s.r2.structure.objects=-1]){const s=snapshot();edit(s);assert.equal(reusableInventory(s,{periodic:true,now,scope}),null)}});
test('valid empty complete bucket is reusable, malformed partial zero is not',()=>{const s=snapshot();Object.assign(s.r2.structure,{objects:0,bytes:0,prefixes:{}});assert.ok(reusableInventory(s,{periodic:true,now,scope}));delete s.r2.structure.pages;assert.equal(reusableInventory(s,{periodic:true,now,scope}),null)});
test('fresh inventory date is shown separately from hourly operation counters',()=>{const r=snapshot().r2;r.operationClasses={classA:{},classB:{},daily:[]};assert.match(r2UsageRows(r,()=>'<tr></tr>','2026-12-13'),/Inventario R2 completo al 2026-12-13T01:00:00.000Z/)});
test('hourly reused inventory issues zero scan calls; manual, expired and unreadable cache perform a full scan',async()=>{
 const {resolveInventory}=await import('../../../.github/scripts/r2-inventory-policy.mjs');let scans=0,reads=0;const options={periodic:true,scope,now:()=>now,readPrevious:async()=>{reads++;return snapshot()},scan:async()=>{scans++;return snapshot().r2.structure}};
 const reused=await resolveInventory(options);assert.equal(scans,0);assert.equal(reads,1);assert.equal(reused.inventory.checkedAt,snapshot().r2.inventory.checkedAt);
 await resolveInventory({...options,periodic:false});assert.equal(scans,1);assert.equal(reads,1);
 await resolveInventory({...options,readPrevious:async()=>{throw Error('offline')}});assert.equal(scans,2);
 const old=snapshot();old.r2.inventory.checkedAt='2026-12-11T00:00:00Z';await resolveInventory({...options,readPrevious:async()=>old});assert.equal(scans,3);
});
