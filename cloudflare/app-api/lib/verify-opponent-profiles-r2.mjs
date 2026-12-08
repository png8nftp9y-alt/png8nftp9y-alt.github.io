// D1_READ_ONLY: guarded. Reconcile current rows through the actual Worker reader.
import {readOpponentProfilePayload} from './opponent-profile-r2-reader.mjs';
export async function verifyOpponentProfilesR2({query,archive,onProgress=async()=>{}}){
 const counts=await query('SELECT COUNT(*) AS total FROM opponent_entry_profiles'),totalAtStart=Number(counts[0]?.total);
 if(!Number.isSafeInteger(totalAtStart)||totalAtStart<0)throw Error('opponent_verify_total');
 const report={status:'running',totalAtStart,verified:0,verifiedBytes:0,r2Reads:0,d1Fallbacks:0,remoteWrites:0};let cursor=['',''];
 for(;;){
  const rows=await query('SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE (circuit,source_player_id)>(?,?) ORDER BY circuit,source_player_id LIMIT 10',cursor);
  if(!Array.isArray(rows)||rows.length>10)throw Error('opponent_verify_page');
  for(let i=0;i<rows.length;i+=4){
   const batch=rows.slice(i,i+4),results=await Promise.allSettled(batch.map(row=>readOpponentProfilePayload(row,{archive,requireR2:true,onStorage:s=>{if(s==='r2')report.r2Reads++;else report.d1Fallbacks++;}})));
   const bad=results.find(r=>r.status==='rejected');if(bad)throw bad.reason;
   report.verified+=batch.length;report.verifiedBytes+=results.reduce((n,r)=>n+new TextEncoder().encode(r.value).length,0);
  }
  Object.assign(report,{remainingAtStart:Math.max(0,totalAtStart-report.verified),percentOfInitialTotal:totalAtStart?Number((100*report.verified/totalAtStart).toFixed(2)):100,done:rows.length<10});await onProgress({...report});
  if(rows.length<10)break;const last=rows.at(-1),next=[last.circuit,last.source_player_id];
  if(JSON.stringify(next)===JSON.stringify(cursor))throw Error('opponent_verify_cursor');cursor=next;
 }
 report.status='verified_current_rows_in_r2';report.note='Comparison reads current full D1 rows. No D1 fallback for serving the tested payloads, but D1 source content was read for comparison and selection. Mutable table, not a snapshot. Does not authorize D1 removal; metadata-only selection, other CLI consumers and final exact removal remain pending.';return report;
}
