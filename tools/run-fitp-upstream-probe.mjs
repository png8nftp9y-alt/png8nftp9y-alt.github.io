import {spawn} from 'node:child_process';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {cases,inspectFitp} from './fitp-upstream-probe.mjs';import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),folder=await fs.mkdtemp(path.join(os.tmpdir(),'courtwatch-fitp-probe-'));
const config=path.join(folder,'wrangler.json');await fs.writeFile(config,JSON.stringify({name:'courtwatch-fitp-diag-20261208',main:path.join(root,'tools/fitp-upstream-probe.mjs'),compatibility_date:'2026-08-29'}));
const report={direct:{},cloudflare:{}};
for(const [name,id] of Object.entries(cases)){try{report.direct[name]=await inspectFitp(id);}catch(error){report.direct[name]={error:['TimeoutError','AbortError'].includes(error.name)?error.name:'probe_fetch_failed'};}}
const child=spawn(path.join(root,'cloudflare/app-api/node_modules/.bin/wrangler'),['dev','--remote','--config',config,'--port','8799','--ip','127.0.0.1'],{cwd:root,env:{...process.env,CI:'true',WRANGLER_SEND_METRICS:'false'},stdio:['ignore','pipe','pipe']});
let exited=false;child.on('exit',()=>{exited=true});child.stdout.on('data',()=>{});child.stderr.on('data',()=>{});
try{
 const deadline=Date.now()+150000;let ready=false;
 while(Date.now()<deadline&&!exited){try{const r=await fetch('http://127.0.0.1:8799/health',{signal:AbortSignal.timeout(2000)});const d=await r.json();if(d.probe==='fitp-upstream-v1'&&d.colo){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,1000));}
 if(!ready)throw Error('remote_preview_not_ready');
 for(const name of Object.keys(cases)){const response=await fetch('http://127.0.0.1:8799/?case='+name,{signal:AbortSignal.timeout(25000)});report.cloudflare[name]=await response.json();}
 console.log('FITP_UPSTREAM_PROBE='+JSON.stringify(report));
}catch(error){console.log('FITP_UPSTREAM_PROBE='+JSON.stringify({...report,error:error.message==='remote_preview_not_ready'?error.message:'remote_probe_failed'}));process.exitCode=1;}
finally{child.kill('SIGTERM');setTimeout(()=>{if(!exited)child.kill('SIGKILL')},3000).unref();await fs.rm(folder,{recursive:true,force:true});}
