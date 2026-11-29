import test from 'node:test';
import assert from 'node:assert/strict';
import {r2BillingUsage,readR2BillingUsage} from '../lib/r2-billing-usage.mjs';
import {r2UsageRows} from '../lib/cloudflare-storage-usage.mjs';
const options={now:new Date('2026-11-17T12:00:00Z'),window:{start:new Date('2026-11-15'),end:new Date('2026-12-15')}};
const row=(kind,day,total)=>({ServiceName:'R2 Storage Class '+kind+' Operations',ChargeDescription:'usage measured in Count',ConsumedUnit:'',ConsumedQuantity:total,PricingQuantity:0,PricingUnit:'Count',BillingPeriodStart:'2026-11-15T00:00:00Z',ChargePeriodStart:`2026-11-${day}T00:00:00Z`,ChargePeriodEnd:`2026-11-${day+1}T00:00:00Z`});
const fixture=()=>[row('A',15,15312),row('B',15,20023),row('A',16,15331),row('B',16,19437)];
const parse=rows=>r2BillingUsage({success:true,result:rows},options);
test('official consumed quantities replace action-derived counts; zero paid overage is not zero usage',()=>{
 const rows=fixture();rows.push({...row('A',15,999),BillingPeriodStart:'2026-10-15T00:00:00Z',ChargePeriodStart:'2026-10-15T00:00:00Z',ChargePeriodEnd:'2026-10-16T00:00:00Z'});
 const result=parse(rows);assert.equal(result.status,'available');assert.equal(result.classA.total,30643);assert.equal(result.classB.total,39460);assert.equal(result.asOf,'2026-11-17T00:00:00.000Z');assert.equal(result.classA.projected,459645);
 const labels=[];const html=r2UsageRows({billingClasses:result,operationClasses:{unknown:7}},(name,metric,today)=>{labels.push({name,total:metric.total,today});return name;},'2026-11-17');
 assert.equal(labels[1].total,39460);assert.equal(labels[1].today,null);assert.doesNotMatch(html,/da classificare|ripartizione incompleta/);assert.match(html,/ufficiali Cloudflare/);assert.match(html,/2026-11-17 escluso/);
});
for(const [name,change] of [['duplicates',rows=>rows.push({...rows[0]})],['gaps',rows=>rows.splice(0,2)],['bad unit',rows=>rows[0].ConsumedUnit='GB'],['negative quantity',rows=>rows[0].ConsumedQuantity=-1],['different cutoffs',rows=>rows.pop()],['missing class',rows=>rows.splice(0,rows.length,...rows.filter(x=>x.ServiceName.includes('Class A')))]])test('reject misleading official meter input: '+name,()=>{const rows=fixture();change(rows);assert.equal(parse(rows).status,'unavailable');});
test('403 metered API falls back to official legacy endpoint without combining responses',async()=>{
 const calls=[];const result=await readR2BillingUsage(async path=>{calls.push(path);return path==='/billable-usage'?{success:true,result:fixture(),status:200}:{success:false,status:403};},options);
 assert.equal(calls.length,2);assert.equal(result.status,'available');assert.equal(result.source,'cloudflare_billable_usage');assert.equal(result.classB.total,39460);
});
test('missing official meters preserves analytics fallback, explicitly labelled as estimate',()=>{
 const billing=parse([]);assert.equal(billing.status,'unavailable');const html=r2UsageRows({billingClasses:billing,operationClasses:{classA:{total:1},classB:{total:2},unknown:7}},()=>'', '2026-11-17');assert.match(html,/Stima da statistiche/);assert.match(html,/ripartizione incompleta/);
});
