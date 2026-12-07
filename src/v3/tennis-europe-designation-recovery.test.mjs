import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolveRecoveryDate,recoveryPlan,continueRecovery,WORKFLOW} from './tennis-europe-designation-recovery.mjs';
import {VERSION,SOURCE_POLICY} from './tennis-europe-designation-archive.mjs';
const target='2026-12-07';
const report=()=>({version:VERSION,sourcePolicy:SOURCE_POLICY,targetDate:target,status:'verified_published_sources',issues:[],counts:{tournamentsExpected:5,tournamentsVerified:4,awaitingPublication:1,notYetRead:0,incomplete:0,stale:0}});
test('today follows Rome, and an explicit recovery date remains fixed after midnight',()=>{
 assert.equal(resolveRecoveryDate('',new Date('2026-12-07T23:30:00Z')),'2026-12-08');
 assert.equal(resolveRecoveryDate(target,new Date('2026-12-08T03:00:00Z')),target);
 for(const value of ['2026-02-30','2026-12-09','2025-12-17','bad'])assert.throws(()=>resolveRecoveryDate(value,new Date('2026-12-08T03:00:00Z')),/invalid_recovery_target/);
});
test('only a complete consistent report for the exact target stops the chain',()=>{
 assert.equal(recoveryPlan(report(),target).continue,false);
 for(const mutate of [r=>r.status='incomplete',r=>r.targetDate='2026-12-06',r=>r.counts.notYetRead=1,r=>r.counts.incomplete=1,r=>r.counts.stale=1,r=>r.issues.push({reason:'shard_missing'}),r=>r.counts.tournamentsVerified=3,r=>r.version--]){const r=report();mutate(r);assert.equal(recoveryPlan(r,target).continue,true);}
 assert.equal(recoveryPlan(null,target).continue,true);
});
test('an incomplete batch dispatches its successor on main with the same target and resume mode',async()=>{
 const r=report();r.status='incomplete';r.counts.incomplete=1;const calls=[];
 const result=await continueRecovery({report:r,targetDate:target,runId:17,listQueued:async()=>[],dispatch:async p=>calls.push(p)});
 assert.equal(result.dispatched,true);assert.deepEqual(calls,[{ref:'main',inputs:{mode:'continuous',target_date:target}}]);
});
test('a source error or missing report never ends the recovery',async()=>{
 const r=report();r.status='incomplete';r.issues=[{reason:'source_unavailable'}];
 for(const item of [r,null]){let called=0;await continueRecovery({report:item,targetDate:target,listQueued:async()=>[],dispatch:async()=>called++});assert.equal(called,1);}
});
test('completed target and explicitly unpublished future OOP do not dispatch another batch',async()=>{
 const result=await continueRecovery({report:report(),targetDate:target,listQueued:async()=>{throw Error('not needed');},dispatch:async()=>{throw Error('unexpected dispatch');}});
 assert.equal(result.dispatched,false);assert.equal(result.reason,'target_coverage_verified');
});
test('an already queued successor is reused; another workflow does not suppress recovery',async()=>{
 const r=report();r.status='incomplete';let calls=0;
 const a=await continueRecovery({report:r,targetDate:target,runId:1,sourceSha:'code',listQueued:async()=>[{id:2,status:'queued',head_sha:'code',path:'.github/workflows/'+WORKFLOW}],dispatch:async()=>calls++});assert.equal(a.alreadyQueued,true);assert.equal(calls,0);
 await continueRecovery({report:r,targetDate:target,runId:1,sourceSha:'code',listQueued:async()=>[{id:2,status:'queued',head_sha:'code',path:'.github/workflows/another.yml'}],dispatch:async()=>calls++});assert.equal(calls,1);
});
test('workflow continues after the failing completeness gate with scoped Actions permission',async()=>{
 const source=await fs.readFile(new URL('../../.github/workflows/courtwatch-tennis-europe-designations.yml',import.meta.url),'utf8');
 assert(source.includes('target_date:'));assert(source.includes('  continue-recovery:'));assert(source.includes("if: always() && needs.recovery-target.result == 'success'"));assert(source.includes('actions: write'));assert(source.includes('TE_LABEL_TARGET_DATE: ${{ needs.recovery-target.outputs.target_date }}'));
 assert(source.includes('cancel-in-progress: false'));
});

test('a queued old-code run without guaranteed continuation does not suppress a new successor',async()=>{
 const r=report();r.status='incomplete';let called=0;
 const result=await continueRecovery({report:r,targetDate:target,runId:1,sourceSha:'new-code',listQueued:async()=>[{id:2,status:'queued',head_sha:'old-code',path:'.github/workflows/'+WORKFLOW}],dispatch:async()=>called++});assert.equal(called,1);assert.equal(result.dispatched,true);
});
