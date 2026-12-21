import './ensure-release-safety.test.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {releaseCodeFingerprint,verifyCertificate} from '../release-code-fingerprint.mjs';
const root=new URL('../../',import.meta.url);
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
test('every app Worker publisher waits for safety and checks code before publication',()=>{
 for(const name of ['cloudflare-app-hotfix','cloudflare-app-api','tennis-europe-agenda','tennis-europe-rankings']){
  const s=fs.readFileSync(new URL('.github/workflows/courtwatch-'+name+'.yml',root),'utf8');
  assert.match(s,/uses: .\/.github\/workflows\/courtwatch-release-safety.yml/);
  const writer=s.slice(s.indexOf('    needs: [check-source, release-safety]'));
  assert.ok(writer.length>0);assert.match(writer,/with: \{ref: main, fetch-depth: 2\}/);assert.ok(writer.includes('node tools/ensure-release-safety.mjs --expect'));const check=writer.indexOf('--expect "${{ needs.release-safety.outputs.code_fingerprint }}"');assert.ok(check>0);
  for(const mutation of ['wrangler deploy','sync-runtime-documents-d1.mjs','configure-d1.mjs'])if(writer.includes(mutation))assert.ok(check<writer.indexOf(mutation),name+' '+mutation);
 }
});
test('approval is saved only after Shield and both real group browser checks',()=>{
 const s=fs.readFileSync(new URL('.github/workflows/courtwatch-release-safety.yml',root),'utf8');
 for(const phase of ['local','live']){const check=s.indexOf('node tools/run-release-safety.mjs --phase '+phase);assert.ok(check>0&&check<s.indexOf('--write-certificate'));}
 const runner=fs.readFileSync(new URL('tools/run-release-safety.mjs',root),'utf8');
 for(const check of ['courtwatch-functional-shield.mjs',"COURTWATCH_REPLAY_GROUP:'main'",'verify-others-real-snapshot-browser.mjs','verify-player-group-release-browser.mjs'])assert.ok(runner.includes(check));
 assert.match(s,/--expect .* --write-certificate/);assert.doesNotMatch(s,/restore-keys:|schedule:|workflow_dispatch:/);
 assert.match(s,/path: artifacts\/courtwatch-\*\.json/);
});


test('queued publishers restore exact certificates and save only after a full successful recheck',()=>{
 for(const name of ['cloudflare-app-api','cloudflare-app-hotfix','tennis-europe-agenda']){
  const s=fs.readFileSync(new URL('.github/workflows/courtwatch-'+name+'.yml',root),'utf8');
  const restore=s.indexOf('name: Restore exact current code approval after queue wait'),gate=s.indexOf('name: Block deployment unless exact code passed required safety'),save=s.indexOf('name: Share newly verified exact code approval');
  assert.ok(restore>0&&restore<gate&&gate<save,name);
  assert.match(s,/if: steps.queued_code.outputs.code_fingerprint != needs.release-safety.outputs.code_fingerprint/);
  assert.match(s,/--expect "\$\{\{ needs.release-safety.outputs.code_fingerprint \}\}" --certificate \.courtwatch\/release-safety-cache/);
  assert.match(s,/if: env.COURTWATCH_RELEASE_RECHECKED == 'true'/);
  assert.match(s,/key: courtwatch-code-safety-v1-\$\{\{ steps.queued_code.outputs.code_fingerprint \}\}/);
  assert.doesNotMatch(s,/restore-keys:/);
  assert.match(s,/group: courtwatch-d1-writes\n      cancel-in-progress: false/);
 }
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
