import fs from 'node:fs/promises';
import {repairAcquiredSchedules} from './itf-oop-schedule-repair.mjs';
import {awsOopStore} from './itf-oop-store.mjs';
import {createOopBrowserSource} from './itf-oop-browser.mjs';
import {createOopReader} from './itf-oop-http.mjs';
const mode=process.argv[2];let result,browser;
try{browser=await createOopBrowserSource();const deadline=Date.now()+12*60000,get=createOopReader({read:browser.read,deadline,onFailure:e=>console.warn(JSON.stringify(e))});result=await repairAcquiredSchedules({mode,store:awsOopStore(),get,deadline,retryGaps:process.env.ITF_SCHEDULE_RETRY_GAPS==='true'});}
catch(error){result={mode,status:'red',repairComplete:false,remaining:null,reason:error.message};}
finally{await browser?.close();}
await fs.mkdir('dist/v3/itf-oop',{recursive:true});await fs.writeFile(`dist/v3/itf-oop/schedule-repair-${mode}.json`,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,`\n## ITF orari ${mode}\n\nCompletato: **${result.repairComplete}**, rimanenti: ${result.remaining}, lacune: ${result.gaps??'?'}\n\n\`\`\`json\n${JSON.stringify(result,null,2)}\n\`\`\`\n`);
if(result.status==='red'||result.gaps>0)process.exitCode=2;
