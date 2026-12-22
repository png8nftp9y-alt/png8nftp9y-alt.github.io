import test from 'node:test';import assert from 'node:assert/strict';
import {ensureReleaseSafety} from '../ensure-release-safety.mjs';
import {runReleaseSafety,releaseSafetyCommands} from '../run-release-safety.mjs';
const approved='a'.repeat(64),advanced='b'.repeat(64);
test('identical approved code adds no installation, test, live read or write operation',()=>{
 const result=ensureReleaseSafety(approved,{fingerprint:()=>approved,run:()=>assert.fail('unchanged code must reuse approval'),verify:()=>assert.fail('must not rerun checks')});assert.deepEqual(result,{rechecked:false,codeFingerprint:approved});
});
test('advanced main requires source, dependencies, browser and all shared checks before approval',()=>{
 const calls=[];let checks=0;const result=ensureReleaseSafety(approved,{fingerprint:()=>advanced,run:(command,args)=>calls.push([command,...args]),verify:()=>checks++});
 assert.deepEqual(calls,[['npm','--prefix','cloudflare/app-api','run','check'],['npm','ci','--no-audit','--no-fund'],['sudo','python3','tools/prepare-ci-browser-apt.py'],['npx','playwright','install','--with-deps','chromium']]);assert.equal(checks,1);assert.deepEqual(result,{rechecked:true,codeFingerprint:advanced});
});
test('source, browser or mandatory checks failure never produces approval, and changing code during tests is rejected',()=>{
 for(const failAt of [0,1,2,3,4]){let count=0;const error=Error('required check failed');assert.throws(()=>ensureReleaseSafety(approved,{fingerprint:()=>advanced,run:()=>{if(count++===failAt)throw error;},verify:()=>{if(count++===failAt)throw error;}}),e=>e===error);assert.equal(count,failAt+1);}
 let count=0;assert.throws(()=>ensureReleaseSafety(approved,{fingerprint:()=>count++?approved:advanced,run:()=>{},verify:()=>{}}),/changed_during_required_checks/);
 assert.throws(()=>ensureReleaseSafety('',{fingerprint:()=>assert.fail('invalid approval must stop first')}),/invalid_expected/);
});
test('shared runner preserves both circuit snapshots, all browser checks and fail-fast behavior',()=>{
 const calls=[];runReleaseSafety('all',{run:(command,args,env)=>calls.push({command,args,env})});assert.equal(calls.length,9);
 assert.equal(calls[3].args[0],'tools/courtwatch-functional-shield.mjs');assert.equal(calls[5].env.COURTWATCH_REPLAY_GROUP,'main');assert.equal(calls[6].env.COURTWATCH_REPLAY_GROUP,undefined);assert.equal(calls[7].args[0],'tools/verify-others-real-snapshot-browser.mjs');assert.equal(calls[8].args[0],'tools/verify-player-group-release-browser.mjs');
 let n=0;assert.throws(()=>runReleaseSafety('all',{run:()=>{if(++n===4)throw Error('shield failed');}}),/shield failed/);assert.equal(n,4);
 assert.equal(releaseSafetyCommands.local.length,5);assert.equal(releaseSafetyCommands.live.length,4);assert.throws(()=>runReleaseSafety('skip'),/invalid_release/);
});


test('advanced code reuses only a valid certificate for its exact fingerprint',async()=>{
 const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'cw-queued-approval-'));
 try{
  const put=value=>fs.writeFileSync(path.join(directory,'verified.json'),JSON.stringify(value));
  put({version:1,passed:true,fingerprint:advanced});
  let fingerprintReads=0;
  const result=ensureReleaseSafety(approved,{approvedCertificate:directory,fingerprint:()=>{fingerprintReads++;return advanced},run:()=>assert.fail('certified code must not reinstall dependencies'),verify:()=>assert.fail('certified code must not reread snapshots')});
  assert.equal(result.reusedCertificate,true);assert.equal(result.rechecked,false);assert.equal(result.codeFingerprint,advanced);assert.equal(fingerprintReads,2);
  for(const certificate of [{version:1,passed:true,fingerprint:approved},{version:1,passed:false,fingerprint:advanced},{version:2,passed:true,fingerprint:advanced}]){
   put(certificate);assert.throws(()=>ensureReleaseSafety(approved,{approvedCertificate:directory,fingerprint:()=>advanced,run:()=>assert.fail('invalid certificate must stop'),verify:()=>assert.fail('invalid certificate must stop')}),/certificate_invalid/);
  }
  put({version:1,passed:true,fingerprint:advanced});let reads=0;
  assert.throws(()=>ensureReleaseSafety(approved,{approvedCertificate:directory,fingerprint:()=>reads++?approved:advanced}),/changed_during_required_checks/);
 }finally{fs.rmSync(directory,{recursive:true,force:true})}
});

test('queue-only mismatch yields without any install, test, source read or publication',()=>{
 const result=ensureReleaseSafety(approved,{queueOnly:true,fingerprint:()=>advanced,run:()=>assert.fail('queue must not run checks'),verify:()=>assert.fail('queue must not read live snapshots')});
 assert.deepEqual(result,{rechecked:false,codeFingerprint:advanced,retryRequired:true});
 const ready=ensureReleaseSafety(approved,{queueOnly:true,fingerprint:()=>approved,run:()=>assert.fail('no reinstall')});assert.equal(ready.retryRequired,undefined);
});
test('queue-only reuses exact certification and fails closed on a malformed certificate',async()=>{
 const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');const directory=fs.mkdtempSync(path.join(os.tmpdir(),'cw-queue-only-'));
 try{
  fs.writeFileSync(path.join(directory,'verified.json'),JSON.stringify({version:1,passed:true,fingerprint:advanced}));
  const options={queueOnly:true,approvedCertificate:directory,fingerprint:()=>advanced,run:()=>assert.fail('no execution'),verify:()=>assert.fail('no replay')};
  assert.equal(ensureReleaseSafety(approved,options).reusedCertificate,true);
  fs.writeFileSync(path.join(directory,'verified.json'),JSON.stringify({version:1,passed:true,fingerprint:approved}));
  assert.throws(()=>ensureReleaseSafety(approved,options),/certificate_invalid/);
 }finally{fs.rmSync(directory,{recursive:true,force:true})}
});

test('queue CLI emits a retry revision without creating approval or enabling writes',async()=>{
 const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path'),{execFileSync}=await import('node:child_process');
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'cw-queue-cli-'));
 try{
  fs.mkdirSync(path.join(directory,'cloudflare/app-api/src'),{recursive:true});fs.writeFileSync(path.join(directory,'v3.js'),'app');fs.writeFileSync(path.join(directory,'cloudflare/app-api/src/index.js'),'worker');
  execFileSync('git',['init','-q'],{cwd:directory});execFileSync('git',['add','.'],{cwd:directory});execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','fixture'],{cwd:directory});
  const sha=execFileSync('git',['rev-parse','HEAD'],{cwd:directory,encoding:'utf8'}).trim();
  const output=path.join(directory,'output'),environment=path.join(directory,'environment'),certificate=path.join(directory,'cert');
  const cli=path.resolve('tools/ensure-release-safety.mjs');
  execFileSync(process.execPath,[cli,'--expect',approved,'--certificate',certificate,'--queue-only'],{cwd:directory,env:{...process.env,GITHUB_OUTPUT:output,GITHUB_ENV:environment},encoding:'utf8'});
  assert.equal(fs.readFileSync(output,'utf8'),'ready=false\nretry_source_sha='+sha+'\n');assert.equal(fs.existsSync(environment),false);assert.equal(fs.existsSync(certificate),false);
  const {releaseCodeFingerprint}=await import('../release-code-fingerprint.mjs');fs.writeFileSync(output,'');
  execFileSync(process.execPath,[cli,'--expect',releaseCodeFingerprint(directory),'--queue-only'],{cwd:directory,env:{...process.env,GITHUB_OUTPUT:output,GITHUB_ENV:environment},encoding:'utf8'});
  assert.equal(fs.readFileSync(output,'utf8'),'ready=true\nretry_source_sha=\n');assert.match(fs.readFileSync(environment,'utf8'),/^COURTWATCH_APPROVED_FINGERPRINT=[a-f0-9]{64}\n$/);
 }finally{fs.rmSync(directory,{recursive:true,force:true})}
});
