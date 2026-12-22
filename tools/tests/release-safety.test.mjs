import './ensure-release-safety.test.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {releaseCodeFingerprint,verifyCertificate} from '../release-code-fingerprint.mjs';
const root=new URL('../../',import.meta.url);
test('R2 cache uses a context allowed at job env and the same absolute restore/save directory',()=>{
 for(const name of ['courtwatch-release-safety.yml','courtwatch-others-real-snapshot-browser.yml']){
  const workflow=fs.readFileSync(new URL('.github/workflows/'+name,root),'utf8');
  const directory='${{ github.workspace }}/.courtwatch/r2-immutable';
  assert.ok(workflow.includes('COURTWATCH_R2_REPLAY_CACHE_DIR: '+directory));
  assert.equal((workflow.match(/path: \$\{\{ github.workspace \}\}\/\.courtwatch\/r2-immutable/g)||[]).length,2);
  assert.doesNotMatch(workflow,/runner\.temp/);
 }
});
test('only exact tested code may reuse approval; ordinary data updates retain it',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cw-safety-'));
 try{
  const put=(p,v)=>{fs.mkdirSync(path.dirname(path.join(dir,p)),{recursive:true});fs.writeFileSync(path.join(dir,p),v);};
  put('v3.js','app');put('cloudflare/app-api/src/index.js','worker');put('dist/data.json','old');put('.github/workflows/deploy.yml','guard');put('package-lock.json','deps');
  execFileSync('git',['init','-q'],{cwd:dir});execFileSync('git',['add','.'],{cwd:dir});
  const initial=releaseCodeFingerprint(dir);put('dist/data.json','new');assert.equal(releaseCodeFingerprint(dir),initial);
  for(const p of ['v3.js','cloudflare/app-api/src/index.js','.github/workflows/deploy.yml','package-lock.json']){const old=fs.readFileSync(path.join(dir,p));put(p,'changed');assert.notEqual(releaseCodeFingerprint(dir),initial,p);put(p,old);}
  put('verified.json',JSON.stringify({version:1,passed:true,fingerprint:initial}));assert.equal(verifyCertificate(dir,initial).passed,true);assert.throws(()=>verifyCertificate(dir,'different'));put('verified.json',JSON.stringify({version:1,passed:false,fingerprint:initial}));assert.throws(()=>verifyCertificate(dir,initial));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('all publishers check current main under the same writer lock and defer unapproved code',()=>{
 for(const name of ['cloudflare-app-hotfix','cloudflare-app-api','tennis-europe-agenda','tennis-europe-rankings']){
  const parent=fs.readFileSync(new URL('.github/workflows/courtwatch-'+name+'.yml',root),'utf8');
  const writer=parent.slice(parent.indexOf('    needs: [check-source, release-safety]'),parent.indexOf('  release-safety-retry-2:'));
  assert.match(parent,/uses: .\/.github\/workflows\/courtwatch-release-safety.yml/);
  assert.match(writer,/with: \{ref: main, fetch-depth: 2\}/);assert.match(writer,/group: courtwatch-d1-writes\n      cancel-in-progress: false/);
  assert.match(writer,/--expect "\$\{\{ needs.release-safety.outputs.code_fingerprint \}\}" --certificate \.courtwatch\/release-safety-cache --queue-only/);
  const gate=writer.indexOf('id: release_gate');assert.ok(gate>0);
  assert.doesNotMatch(writer,/run-release-safety|playwright install|replay-others-real-snapshot|COURTWATCH_RELEASE_RECHECKED|restore-keys:/);
  for(const step of writer.slice(gate).split(/(?=^      - )/m).slice(1))assert.match(step,/if: steps.release_gate.outputs.ready == 'true'/,name+' unguarded '+step);
  for(const mutation of ['wrangler deploy','sync-runtime-documents-d1.mjs','configure-d1.mjs'])if(writer.includes(mutation))assert.ok(gate<writer.indexOf(mutation));
 }
});
test('approval is saved only after Shield and both real group browser checks',()=>{
 const s=fs.readFileSync(new URL('.github/workflows/courtwatch-release-safety.yml',root),'utf8');
 for(const phase of ['local','live']){const check=s.indexOf('node tools/run-release-safety.mjs --phase '+phase);assert.ok(check>0&&check<s.indexOf('--write-certificate'));}
 const runner=fs.readFileSync(new URL('tools/run-release-safety.mjs',root),'utf8');
 for(const check of ['courtwatch-functional-shield.mjs',"COURTWATCH_REPLAY_GROUP:'main'",'verify-others-real-snapshot-browser.mjs','verify-player-group-release-browser.mjs'])assert.ok(runner.includes(check));
 assert.match(s,/--expect .* --write-certificate/);assert.doesNotMatch(s.replace(/      - name: Restore encrypted immutable R2 read cache[\s\S]*?(?=      - )/g,''),/restore-keys:|schedule:|workflow_dispatch:/);
 assert.match(s,/path: artifacts\/courtwatch-\*\.json/);
});


test('bounded retries run safety outside the writer queue and cannot silently omit publication',()=>{
 for(const name of ['cloudflare-app-hotfix','cloudflare-app-api','tennis-europe-agenda','tennis-europe-rankings']){
  const s=fs.readFileSync(new URL('.github/workflows/courtwatch-'+name+'.yml',root),'utf8');
  assert.equal((s.match(/group: courtwatch-d1-writes/g)||[]).length,3);
  assert.equal((s.match(/uses: .\/.github\/workflows\/courtwatch-release-safety.yml/g)||[]).length,3);
  assert.equal((s.match(/--queue-only/g)||[]).length,3);
  assert.match(s,/require-publication:/);assert.match(s,/exit 1/);
  for(const n of [2,3])assert.ok(s.includes("needs.release-safety-retry-"+n+".result == 'success'"));
  const check=s.slice(s.indexOf('  check-source:'),s.indexOf('  release-safety:'));assert.doesNotMatch(check,/npm run check/);
  const writer=s.slice(s.indexOf('    needs: [check-source, release-safety]'),s.indexOf('  release-safety-retry-2:'));
  assert.match(writer,/key: courtwatch-code-safety-v1-\$\{\{ steps.queued_code.outputs.code_fingerprint \}\}/);
 }
 const safety=fs.readFileSync(new URL('.github/workflows/courtwatch-release-safety.yml',root),'utf8');
 assert.match(safety,/npm --prefix cloudflare\/app-api run check/);
 assert.match(safety,/prepare-ci-browser-apt.test.py/);
});
test('browser caching preserves mandatory install and checks and keys downloads to locked dependencies',()=>{
 for(const file of ['courtwatch-release-safety.yml','courtwatch-others-real-snapshot-browser.yml']){
  const s=fs.readFileSync(new URL('.github/workflows/'+file,root),'utf8');
  assert.match(s,/path: ~\/.cache\/ms-playwright/);assert.match(s,/hashFiles\('package-lock.json'\)/);
  assert.match(s,/playwright install --with-deps chromium/);assert.match(s,/sudo python3 tools\/prepare-ci-browser-apt.py/);
 }
});

test('Agenda workflow-only edits do not trigger a redundant universal D1 import',()=>{
 const s=fs.readFileSync(new URL('.github/workflows/courtwatch-cloudflare-app-api.yml',root),'utf8');
 const triggers=s.slice(s.indexOf('  push:'),s.indexOf('permissions:'));
 assert.doesNotMatch(triggers,/^      - '\.github\/workflows\/courtwatch-tennis-europe-agenda\.yml'$/m);
 for(const source of ['cloudflare/app-api/**','dist/v3/tournaments.json','dist/v3/agenda.json','.github/workflows/courtwatch-cloudflare-app-api.yml'])assert.ok(triggers.includes(source));
});
