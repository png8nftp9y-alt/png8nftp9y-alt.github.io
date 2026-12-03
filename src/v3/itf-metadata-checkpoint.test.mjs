import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {validateMetadataCheckpoint,mergeMetadataCheckpoint} from './itf-metadata-checkpoint.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const id='J-J30-URU-2027-005',other='J-J60-IND-2027-003';
const checkpoint=()=>({mode:'ordinary',acquired:1,attempts:[{competitionId:id,checkedAt:'2026-12-03T08:24:14Z'}],metadata:{[id]:{competitionId:id,venueName:'Club del Lago',qualificationStartDate:'2099-01-23',observedAt:'2026-12-03T08:24:16Z'}}});
async function temporary(fn){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'itf-meta-checkpoint-'));try{return await fn(dir);}finally{await fs.rm(dir,{recursive:true,force:true});}}
async function write(dir,file,value){const target=path.join(dir,file);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,typeof value==='string'?value:JSON.stringify(value));}
test('checkpoint replay merges only attempted IDs, keeps partial fields and is idempotent',()=>{
 const result=checkpoint();result.metadata[other]={venueName:'Must not import'};
 const old={[id]:{address:'Keep address'},UNRELATED:{venueName:'Keep unrelated'}};
 const merged=mergeMetadataCheckpoint(old,result);
 assert.equal(merged[id].address,'Keep address');assert.equal(merged[id].venueName,'Club del Lago');assert.equal(merged[other],undefined);assert.deepEqual(merged.UNRELATED,old.UNRELATED);
 assert.deepEqual(mergeMetadataCheckpoint(merged,result),merged);
 const fresh={[id]:{venueName:'New official club',observedAt:'2026-12-04T00:00:00Z'}};
 assert.deepEqual(mergeMetadataCheckpoint(fresh,result),fresh);
});
test('corrupt identity, repeated attempt and invalid qualification date stop recovery',()=>{
 for(const mutate of [r=>r.attempts.push(r.attempts[0]),r=>r.metadata[id].competitionId=other,r=>r.metadata[id].qualificationStartDate='unknown']){
  const result=checkpoint();mutate(result);assert.throws(()=>validateMetadataCheckpoint(result));
 }
});
test('engine resumes a saved acquisition without opening a browser and recomputes Admin missing fields',()=>temporary(async dir=>{
 for(const folder of ['src/v3','infra/itf-acquirer','cloudflare/app-api/lib'])await fs.cp(path.join(root,folder),path.join(dir,folder),{recursive:true});
 const tournaments=[id,other].map(competitionId=>({competitionId,tournamentName:competitionId,startDate:'2099-01-25',endDate:'2099-01-30',sourceUrl:'https://www.itftennis.com/en/tournament/test/'}));
 await write(dir,'dist/v3/source_itf_tournaments.json',{tournaments});
 await write(dir,'history/itf_official_metadata.json',{tournaments:{UNRELATED:{venueName:'Preserved'}}});
 await write(dir,'history/itf_metadata_queue.json',{version:1,seenIds:[],tournaments:{}});
 await write(dir,'history/itf_metadata_publish_pending.json',checkpoint());
 await write(dir,'docs/CourtWatch_v3_handoff_report.md','Test\n');
 const output=path.join(dir,'outputs');
 const run=arg=>{const r=spawnSync(process.execPath,['src/v3/run-itf-metadata-engine.mjs',arg],{cwd:dir,env:{...process.env,GITHUB_OUTPUT:output,ITF_META_MODE:'ordinary'},encoding:'utf8'});assert.equal(r.status,0,r.stderr);};
 run('--select');assert.match(await fs.readFile(output,'utf8'),/resumed=true\ncount=1/);
 // The select step emitted the reusable artifact at /tmp, without requiring Playwright.
 run('--publish');
 const status=JSON.parse(await fs.readFile(path.join(dir,'dist/v3/itf_metadata_queue_status.json')));
 assert.equal(status.ordinary.total,1);assert.equal(status.ordinary.tournaments[0].competitionId,other);assert.equal(status.coverage.resolved,1);
 const metadata=JSON.parse(await fs.readFile(path.join(dir,'history/itf_official_metadata.json')));
 assert.equal(metadata.tournaments[id].venueName,'Club del Lago');assert.equal(metadata.tournaments.UNRELATED.venueName,'Preserved');
 assert.ok(await fs.stat(path.join(dir,'history/itf_metadata_publish_pending.json')),'Only verified D1 publication may remove the recovery checkpoint');
 await fs.rm('/tmp/itf-meta-result.json',{force:true});await fs.rm('/tmp/itf-meta-targets.json',{force:true});
}));
test('metadata sparse checkout supplies actual runtime assets, including places',()=>temporary(async dir=>{
 const workflow=await fs.readFile(path.join(root,'.github/workflows/courtwatch-itf-meta-engine.yml'),'utf8');
 const blocks=[...workflow.matchAll(/sparse-checkout: \|\n((?:            .*\n)+)/g)];assert.equal(blocks.length,2);
 const assets=await fs.readFile(path.join(root,'cloudflare/app-api/scripts/prepare-runtime-assets.mjs'),'utf8');
 const required=['v3.html','v3.js','v3.css',...['flags','places'].filter(name=>assets.includes("root+'"+name+"'"))];
 for(const [,block]of blocks)for(const item of required)assert.ok(block.split('\n').some(line=>line.trim().replace(/^\/|\/$/g,'')===item),'Sparse checkout missing '+item);
 await write(dir,'cloudflare/app-api/scripts/prepare-runtime-assets.mjs',assets);
 for(const name of required)await write(dir,name.includes('.')?name:name+'/fixture.json','{}');
 const {prepareRuntimeAssets}=await import(pathToFileURL(path.join(dir,'cloudflare/app-api/scripts/prepare-runtime-assets.mjs')));
 const target=path.join(dir,'built');await prepareRuntimeAssets(target);
 for(const name of required)assert.ok(await fs.stat(path.join(target,name)));
}));
test('failed D1 readback stops the publish loop before deleting the checkpoint or committing',()=>temporary(async dir=>{
 const workflow=await fs.readFile(path.join(root,'.github/workflows/courtwatch-itf-meta-engine.yml'),'utf8');
 const block=workflow.match(/name: Persist queue and partial metadata against latest discovery\n        run: \|\n([\s\S]*?)(?=      - if:)/)?.[1];assert.ok(block);
 const script=block.replace(/^          /gm,'');
 const bin=path.join(dir,'bin');await fs.mkdir(bin);
 await write(dir,'bin/git','#!/bin/bash\nif [[ "$1" == commit || "$1" == push ]]; then echo "$1" >> "$TRACE"; fi\nexit 0\n');
 await write(dir,'bin/node','#!/bin/bash\nif [[ "$1" == src/v3/sync-itf-metadata-d1.mjs ]]; then exit 19; fi\nexit 0\n');
 await fs.chmod(path.join(bin,'git'),0o755);await fs.chmod(path.join(bin,'node'),0o755);
 await write(dir,'history/itf_metadata_publish_pending.json',checkpoint());
 await fs.writeFile('/tmp/itf-meta-result.json','{}');
 try{
  const r=spawnSync('/bin/bash',['-c',script],{cwd:dir,env:{...process.env,PATH:bin+path.delimiter+process.env.PATH,TRACE:path.join(dir,'trace')},encoding:'utf8'});
  assert.equal(r.status,19,r.stderr);assert.ok(await fs.stat(path.join(dir,'history/itf_metadata_publish_pending.json')));
  await assert.rejects(fs.stat(path.join(dir,'trace')),{code:'ENOENT'});
 }finally{await fs.rm('/tmp/itf-meta-result.json',{force:true});}
}));
