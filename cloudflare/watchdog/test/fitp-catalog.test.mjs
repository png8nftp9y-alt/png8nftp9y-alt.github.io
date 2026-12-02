import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker from '../src/scheduler.mjs';
import {operationalWorkflowRows} from '../../app-api/lib/admin-operational-workflows.mjs';
const workflow='courtwatch-v3-fitp-tournaments-sharded.yml';
const maintenance='3,13,23,33,43,53 * * * *';
async function tick({cron=maintenance,hours=27,runs=[],state='active',sourceError=false}={}){
 const original=globalThis.fetch,requests=[],pending=[],now=Date.now();
 globalThis.fetch=async(url,init={})=>{
  requests.push({url:String(url),method:init.method||'GET'});
  if(init.method==='POST')return new Response(null,{status:204});
  if(String(url).includes('/runs?'))return Response.json({workflow_runs:String(url).includes(workflow)?runs:[{status:'completed',conclusion:'success',updated_at:new Date(now).toISOString()}]});
  if(String(url).includes('/actions/workflows/'))return Response.json({state});
  if(sourceError)return new Response('',{status:503});
  return Response.json({generatedAt:new Date(now-hours*3600000).toISOString()});
 };
 try{
  await worker.scheduled({cron,scheduledTime:now},{COURTWATCH_GITHUB_TOKEN:'fixture'},{waitUntil:p=>pending.push(p)});
  await Promise.all(pending);
  return requests.filter(r=>r.method==='POST'&&r.url.includes(workflow));
 }finally{globalThis.fetch=original;}
}
test('daily FITP schedule is owned by Cloudflare and keeps manual dispatch and concurrency',()=>{
 const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url)));
 assert.equal(config.triggers.crons.filter(c=>c==='15 2 * * *').length,1);
 const yaml=readFileSync(new URL('../../../.github/workflows/'+workflow,import.meta.url),'utf8');
 assert.doesNotMatch(yaml.split('permissions:')[0],/^  schedule:/m);
 assert.match(yaml,/workflow_dispatch:/);assert.match(yaml,/cancel-in-progress: false/);
});
test('daily timer dispatches once, even when catalog is fresh',async()=>{
 assert.equal((await tick({cron:'15 2 * * *',hours:1})).length,1);
 const today={status:'completed',conclusion:'success',created_at:new Date().toISOString()};
 assert.equal((await tick({cron:'15 2 * * *',runs:[today]})).length,0);
});
test('maintenance recovers catalog over 24 hours but leaves fresh data alone',async()=>{
 assert.equal((await tick()).length,1);
 assert.equal((await tick({hours:23})).length,0);
});
test('active runs, pause and one-hour cooldown prevent repeated catalog starts',async()=>{
 for(const cron of [maintenance,'15 2 * * *']){
  for(const status of ['queued','pending','waiting','in_progress'])assert.equal((await tick({cron,runs:[{status,created_at:new Date(Date.now()-3*86400000).toISOString()}]})).length,0);
  for(const state of ['disabled_manually','disabled_inactivity'])assert.equal((await tick({cron,state})).length,0);
 }
 assert.equal((await tick({runs:[{status:'completed',conclusion:'failure',created_at:new Date().toISOString()}]})).length,0);
});
test('catalog source read failure still respects recovery safeguards',async()=>{
 assert.equal((await tick({sourceError:true,state:'disabled_manually'})).length,0);
 assert.equal((await tick({sourceError:true,runs:[{status:'queued'}]})).length,0);
});
test('admin has one catalog workflow row, covering tornei and publication',()=>{
 const rows=operationalWorkflowRows({items:[],workflowStates:[]}).filter(r=>r.workflow===workflow);
 assert.equal(rows.length,1);assert.match(rows[0].label,/tornei e pubblicazione/);
});
