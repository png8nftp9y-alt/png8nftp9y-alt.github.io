// Retry publication without repeating official-site acquisition.
const fields=['venueName','address','qualificationStartDate'];
export function validateMetadataCheckpoint(result){
 if(!result||!Array.isArray(result.attempts)||!result.attempts.length||!result.metadata||typeof result.metadata!=='object'||Array.isArray(result.metadata))throw Error('Invalid metadata checkpoint');
 const seen=new Set();
 for(const a of result.attempts){
  const id=a.competitionId;
  if(!/^J-[A-Z0-9]+-[A-Z]{3}-(?:\d{4}-\d{3}|[A-Z0-9]{3}-\d{4})$/.test(id||'')||seen.has(id)||!Number.isFinite(Date.parse(a.checkedAt)))throw Error('Invalid metadata checkpoint attempt');
  seen.add(id);
  const row=result.metadata[id];
  if(row&&(typeof row!=='object'||Array.isArray(row)||(row.competitionId&&row.competitionId!==id)))throw Error('Metadata checkpoint identity conflict');
  if(row?.qualificationStartDate&&!/^\d{4}-\d{2}-\d{2}$/.test(row.qualificationStartDate))throw Error('Invalid metadata checkpoint date');
 }
 return result;
}
export function mergeMetadataCheckpoint(existing,result){
 validateMetadataCheckpoint(result);
 const merged=structuredClone(existing||{});
 for(const a of result.attempts){
  const id=a.competitionId,incoming=result.metadata[id];if(!incoming)continue;
  const previous=merged[id]||{};
  // Replaying an older artifact must not replace a more recent official observation.
  if(Date.parse(previous.observedAt)>Date.parse(incoming.observedAt||a.checkedAt))continue;
  const row={...previous};
  for(const field of fields){const value=incoming[field];if(typeof value==='string'&&value.trim())row[field]=value.trim();}
  if(fields.some(field=>row[field])){
   for(const field of ['sourceUrl','sourceField','observedAt'])if(incoming[field])row[field]=incoming[field];
   row.competitionId=id;merged[id]=row;
  }
 }
 return merged;
}
