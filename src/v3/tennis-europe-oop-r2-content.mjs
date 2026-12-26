import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
export function contentHash(snapshot){
  if(snapshot?.status!=='green')throw new Error('Europe OOP snapshot is not green');
  // Only the root acquisition timestamp is excluded. Every other field counts.
  const {generatedAt,...content}=snapshot;
  if(!generatedAt||!Number.isFinite(Date.parse(generatedAt)))throw new Error('Invalid OOP acquisition timestamp');
  return createHash('sha256').update(JSON.stringify(canonical(content))).digest('hex');
}
export function refreshCheckedAt(snapshot,pointer){
  if(!pointer.lastCheckedAt)return snapshot; // Legacy pointers remain readable.
  const checked=Date.parse(pointer.lastCheckedAt);
  if(!Number.isFinite(checked)||checked<Date.parse(snapshot.generatedAt))throw new Error('Invalid OOP last check');
  if(pointer.contentSha256!==contentHash(snapshot))throw new Error('OOP content fingerprint mismatch');
  return {...snapshot,generatedAt:pointer.lastCheckedAt};
}
// A verified day without active tournaments is valid; missing acquisitions are not.
export function verifyLiveSnapshot(snapshot){
  const c=snapshot?.counts;
  const fail=reason=>{throw new Error('Europe OOP live validation failed: '+reason+' counts='+JSON.stringify(c??null));};
  if(snapshot?.status!=='green'||!c||!Number.isSafeInteger(c.matches)||c.matches<0||c.failures!==0||c.winnerUnresolved!==0)fail('status_or_counts');
  if(!Array.isArray(snapshot.matches)||snapshot.matches.length!==c.matches)fail('match_count_mismatch');
  if(snapshot.failures!==undefined&&(!Array.isArray(snapshot.failures)||snapshot.failures.length))fail('source_failures');
  if(c.queued!==undefined||c.processed!==undefined){
    if(!Number.isSafeInteger(c.queued)||c.queued<0||c.processed!==c.queued)fail('incomplete_queue');
  }
  if(c.matches===0){
    const checkedAt=Date.parse(snapshot.generatedAt);
    const day=snapshot.evaluatedOn||(Number.isFinite(checkedAt)?new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome'}).format(new Date(checkedAt)):'');
    const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
    const futureOnly=date(day)&&Number.isSafeInteger(c.queued)&&c.queued>0&&c.processed===c.queued&&Array.isArray(snapshot.tournaments)&&snapshot.tournaments.length===c.queued&&snapshot.tournaments.every(t=>date(t.startDate)&&t.startDate>day)&&Array.isArray(snapshot.players)&&snapshot.players.length===0&&Array.isArray(snapshot.failures)&&snapshot.failures.length===0;
    if(futureOnly)return {status:'verified',mode:'future_without_published_matches',counts:c};
    if(c.queued!==0||c.processed!==0||!Array.isArray(snapshot.tournaments)||snapshot.tournaments.length!==0||!Array.isArray(snapshot.players)||snapshot.players.length!==0||!Array.isArray(snapshot.failures)||snapshot.failures.length!==0||!/^\d{4}-\d{2}-\d{2}$/.test(snapshot.evaluatedOn||''))fail('empty_without_complete_inventory');
  }
  return {status:'verified',mode:c.matches===0?'empty_live':'populated_live',counts:c};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [command,file,pointerFile]=process.argv.slice(2),snapshot=JSON.parse(fs.readFileSync(file,'utf8'));
  if(command==='verify-live')console.log('TE_OOP_RESTORE='+JSON.stringify(verifyLiveSnapshot(snapshot)));
  else if(command==='hash')console.log(contentHash(snapshot));
  else if(command==='refresh')fs.writeFileSync(file,JSON.stringify(refreshCheckedAt(snapshot,JSON.parse(fs.readFileSync(pointerFile,'utf8'))),null,2)+'\n');
  else throw new Error('Usage: hash SNAPSHOT | refresh SNAPSHOT POINTER | verify-live SNAPSHOT');
}
