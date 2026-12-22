import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {releaseCodeFingerprint,verifyCertificate} from './release-code-fingerprint.mjs';
import {runReleaseSafety} from './run-release-safety.mjs';
// Never publish a newly checked-out revision using another revision's approval.
export function ensureReleaseSafety(expected,{root=process.cwd(),fingerprint=()=>releaseCodeFingerprint(root),approvedCertificate=null,queueOnly=false,run=(command,args)=>execFileSync(command,args,{cwd:root,stdio:'inherit',...(command==='npx'?{timeout:600000}:{})}),verify=()=>runReleaseSafety('all',{root})}={}){
 if(!/^[a-f0-9]{64}$/.test(expected||''))throw Error('invalid_expected_release_fingerprint');
 const actual=fingerprint();
 if(actual===expected)return {rechecked:false,codeFingerprint:actual};
 if(approvedCertificate){
  verifyCertificate(approvedCertificate,actual);
  if(fingerprint()!==actual)throw Error('release_code_changed_during_required_checks');
  console.log('Reusing the exact current code approval after queue wait: '+actual);
  return {rechecked:false,codeFingerprint:actual,reusedCertificate:true};
 }
 if(queueOnly)return {rechecked:false,codeFingerprint:actual,retryRequired:true};
 console.log('Release code advanced during queue wait; running required checks for '+actual);
 run('npm',['--prefix','cloudflare/app-api','run','check']);
 run('npm',['ci','--no-audit','--no-fund']);
 run('sudo',['python3','tools/prepare-ci-browser-apt.py']);
 run('npx',['playwright','install','--with-deps','chromium']);
 verify();
 if(fingerprint()!==actual)throw Error('release_code_changed_during_required_checks');
 return {rechecked:true,codeFingerprint:actual};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const i=process.argv.indexOf('--expect'),c=process.argv.indexOf('--certificate');
 const directory=c<0?null:process.argv[c+1];
 if(c>=0&&!directory)throw Error('release_certificate_path_required');
 const approvedCertificate=directory&&fs.existsSync(path.join(directory,'verified.json'))?directory:null;
 const queueOnly=process.argv.includes('--queue-only');
 const result=ensureReleaseSafety(i<0?'':process.argv[i+1],{approvedCertificate,queueOnly});
 if(queueOnly){
  if(!process.env.GITHUB_OUTPUT)throw Error('github_output_unavailable');
  const retrySha=result.retryRequired?execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim():'';
  if(retrySha&&!/^[a-f0-9]{40,64}$/.test(retrySha))throw Error('invalid_retry_source_sha');
  fs.appendFileSync(process.env.GITHUB_OUTPUT,'ready='+!result.retryRequired+'\nretry_source_sha='+retrySha+'\n');
  if(result.retryRequired)console.log('::notice::Code changed while queued. No publication or import performed; checks continue outside the writer queue.');
 }
 if(directory&&result.rechecked){
  fs.mkdirSync(directory,{recursive:true});
  fs.writeFileSync(path.join(directory,'verified.json'),JSON.stringify({version:1,passed:true,fingerprint:result.codeFingerprint})+'\n');
 }
 if(process.env.GITHUB_ENV&&!result.retryRequired){fs.appendFileSync(process.env.GITHUB_ENV,'COURTWATCH_APPROVED_FINGERPRINT='+result.codeFingerprint+'\n'+(result.rechecked?'COURTWATCH_RELEASE_RECHECKED=true\n':''));}
 console.log('RELEASE_SAFETY_GATE='+JSON.stringify(result));
}

