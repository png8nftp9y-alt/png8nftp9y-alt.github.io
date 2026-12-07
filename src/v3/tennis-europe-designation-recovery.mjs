import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {VERSION,SOURCE_POLICY} from './tennis-europe-designation-archive.mjs';
export const WORKFLOW='courtwatch-tennis-europe-designations.yml';
export function resolveRecoveryDate(value='',now=new Date()){
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(now),date=value||today;
 if(!/^20\d{2}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||date<'2025-12-18'||date>today)throw Error('invalid_recovery_target_date');
 return date;
}
export function recoveryPlan(report,targetDate){
 const counts=report?.counts;
 const consistent=report?.version===VERSION&&report.sourcePolicy===SOURCE_POLICY&&report.targetDate===targetDate;
 const complete=consistent&&report.status==='verified_published_sources'&&Array.isArray(report.issues)&&!report.issues.length&&counts?.tournamentsExpected>0&&Number.isInteger(counts.tournamentsVerified)&&Number.isInteger(counts.awaitingPublication)&&counts.tournamentsVerified+counts.awaitingPublication===counts.tournamentsExpected&&counts.notYetRead===0&&counts.incomplete===0&&counts.stale===0;
 return {targetDate,continue:!complete,reason:complete?'target_coverage_verified':!consistent?'report_missing_or_wrong_target':'coverage_still_incomplete',counts:counts||null};
}
export async function continueRecovery({report,targetDate,listQueued,dispatch,runId,sourceSha,delay=async()=>{}}){
 const plan=recoveryPlan(report,targetDate);
 if(!plan.continue)return {...plan,dispatched:false};
 // A queued invocation of this same recovery is already a successor.
 const queued=await listQueued();
 if(queued.some(run=>String(run.id)!==String(runId)&&run.status==='queued'&&run.head_sha===sourceSha&&String(run.path||'').split('@')[0]==='.github/workflows/'+WORKFLOW))return {...plan,dispatched:false,alreadyQueued:true};
 await delay();
 await dispatch({ref:'main',inputs:{mode:'continuous',target_date:targetDate}});
 return {...plan,dispatched:true};
}
async function main(){
 const targetDate=resolveRecoveryDate(process.env.TE_LABEL_TARGET_DATE||'');
 if(process.argv[2]==='target'){
  if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,`target_date=${targetDate}\n`);
  console.log(JSON.stringify({targetDate}));return;
 }
 if(process.argv[2]!=='continue')throw Error('invalid_recovery_command');
 const repo=process.env.GITHUB_REPOSITORY;if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo||''))throw Error('repository_missing');
 let report=null;
 try{report=JSON.parse(await fs.readFile('dist/v3/tennis-europe-designations/completeness.json','utf8'));}catch{/* Missing reports keep the recovery active. */}
 const api=args=>execFileSync('gh',['api',...args],{encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000});
 const result=await continueRecovery({report,targetDate,runId:process.env.GITHUB_RUN_ID,sourceSha:process.env.GITHUB_SHA,
  listQueued:async()=>{try{return JSON.parse(api([`repos/${repo}/actions/workflows/${WORKFLOW}/runs?status=queued&per_page=100`])).workflow_runs||[];}catch(error){console.log(JSON.stringify({queueCheck:'unavailable',message:'Dispatch remains serialized by workflow concurrency'}));return[];}},
  delay:async()=>new Promise(resolve=>setTimeout(resolve,30000)),
  dispatch:async payload=>{
   let lastError;
   for(let attempt=1;attempt<=3;attempt++){
    try{execFileSync('gh',['api','--method','POST',`repos/${repo}/actions/workflows/${WORKFLOW}/dispatches`,'--input','-'],{input:JSON.stringify(payload),encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000});return;}
    catch(error){lastError=error;if(attempt<3)await new Promise(resolve=>setTimeout(resolve,attempt*1000));}
   }
   throw lastError;
  }
 });
 await fs.mkdir('dist/v3/tennis-europe-designations',{recursive:true});
 await fs.writeFile('dist/v3/tennis-europe-designations/continuation.json',JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result,null,2));
 if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,`\nRecupero OOP fino al ${targetDate}: ${result.continue?'continua automaticamente':'copertura verificata, prosecuzione terminata'}.\n`);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
