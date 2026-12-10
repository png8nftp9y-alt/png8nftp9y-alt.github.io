import {parseProfileReference} from './opponent-profile-r2-format.mjs';
// D1_READ_ONLY: guarded. Reconcile current rows through the actual Worker reader.
import {readOpponentProfilePayload} from './opponent-profile-r2-reader.mjs';
export async function verifyOpponentProfilesR2({query,archive,onProgress=async()=>{}}){
 const counts=await query('SELECT COUNT(*) AS total FROM opponent_entry_profiles'),totalAtStart=Number(counts[0]?.total);
 if(!Number.isSafeInteger(totalAtStart)||totalAtStart<0)throw Error('opponent_verify_total');
 const report={status:'running',totalAtStart,verified:0,verifiedBytes:0,r2Reads:0,d1Fallbacks:0,remoteWrites:0,referenceProfiles:0,legacyProfiles:0};let cursor=['',''];
 for(;;){
  const rows=await query('SELECT circuit,source_player_id,normalized_name,display_name,payload,updated_at FROM opponent_entry_profiles WHERE (circuit,source_player_id)>(?,?) ORDER BY circuit,source_player_id LIMIT 10',cursor);
  if(!Array.isArray(rows)||rows.length>10)throw Error('opponent_verify_page');
  for(let i=0;i<rows.length;i+=4){
   const batch=rows.slice(i,i+4),results=await Promise.allSettled(batch.map(row=>readOpponentProfilePayload(row,{archive,requireR2:true,onStorage:s=>{if(s==='r2')report.r2Reads++;else report.d1Fallbacks++;}})));
   const bad=results.find(r=>r.status==='rejected');if(bad)throw bad.reason;
   report.referenceProfiles+=batch.filter(r=>parseProfileReference(r.payload)).length;report.legacyProfiles+=batch.filter(r=>!parseProfileReference(r.payload)).length;report.verified+=batch.length;report.verifiedBytes+=results.reduce((n,r)=>n+new TextEncoder().encode(r.value).length,0);
  }
  Object.assign(report,{remainingAtStart:Math.max(0,totalAtStart-report.verified),percentOfInitialTotal:totalAtStart?Number((100*report.verified/totalAtStart).toFixed(2)):100,done:rows.length<10});await onProgress({...report});
  if(rows.length<10)break;const last=rows.at(-1),next=[last.circuit,last.source_player_id];
  if(JSON.stringify(next)===JSON.stringify(cursor))throw Error('opponent_verify_cursor');cursor=next;
 }
 report.status='verified_current_rows_in_r2';report.note='Reference profiles require only compact D1 identities/checksums; legacyProfiles still read full D1 source for comparison. Mutable table, not a snapshot. No content fallback or writes. Reference-only proof requires legacyProfiles=0.';return report;
}
