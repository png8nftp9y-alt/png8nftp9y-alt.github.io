import {pathToFileURL} from 'node:url';
const repo='png8nftp9y-alt/png8nftp9y-alt.github.io';
const incidents={oop:{id:47899930714,workflow_id:443366813,created_at:'2026-12-07T19:17:48Z'},index:{id:47899889743,workflow_id:377954613,created_at:'2026-12-07T19:17:09Z'}};
export async function verifyQueueRecovery(lane,request){
 const incident=incidents[lane];if(!incident)throw Error('unknown_queue_recovery_lane');
 const run=await request(`/actions/runs/${incident.id}`);
 if(run===null)return {state:'deleted',id:incident.id};
 if(Number(run.id)!==incident.id||Number(run.workflow_id)!==incident.workflow_id||run.created_at!==incident.created_at)throw Error('incident_identity_changed');
 if(run.status==='completed')return {state:'completed',id:incident.id};
 if(run.status!=='queued')throw Error('old_run_has_become_active');
 const jobs=await request(`/actions/runs/${incident.id}/jobs?per_page=1`);
 if(jobs?.total_count!==0||!Array.isArray(jobs.jobs)||jobs.jobs.length!==0)throw Error('old_run_has_jobs_or_unverified_jobs');
 return {state:'verified_zero_job_incident',id:incident.id};
}
async function main(){
 if(!process.env.GH_TOKEN)throw Error('missing_github_token');
 const request=async path=>{
  const response=await fetch(`https://api.github.com/repos/${repo}${path}`,{headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${process.env.GH_TOKEN}`,'X-GitHub-Api-Version':'2022-11-28'},signal:AbortSignal.timeout(30000)});
  if(response.status===404&& !path.includes('/jobs'))return null;
  if(!response.ok)throw Error('queue_verification_http_'+response.status);
  return response.json();
 };
 console.log(JSON.stringify(await verifyQueueRecovery(process.argv[2],request)));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
