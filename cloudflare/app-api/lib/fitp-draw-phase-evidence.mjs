// Private reusable presence evidence; no bracket bodies or participant names are persisted.
const hex=/^[a-f0-9]{64}$/,guid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const nameKey=v=>String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim().split(/\s+/).sort().join(' ');
const hash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(n=>n.toString(16).padStart(2,'0')).join('');
export function phaseEvidenceKey(competitionId,row){
 if(!guid.test(competitionId)||!/^\d+$/.test(row.tournamentId)||!guid.test(row.phaseId))throw Error('fitp_phase_evidence_identity');
 return 'fitp/draw-phase-evidence/v1/'+competitionId.toUpperCase()+'/'+row.tournamentId+'/'+row.phaseId.toUpperCase()+'.json';
}
export function validatePhaseEvidence(value,competitionId,row){
 phaseEvidenceKey(competitionId,row);
 if(value?.version!==1||value.competitionId!==competitionId.toUpperCase()||value.tournamentId!==row.tournamentId||value.phaseId!==row.phaseId.toUpperCase()||!Number.isFinite(Date.parse(value.checkedAt))||!hex.test(value.fingerprint||'')||!['names','cards'].every(k=>Array.isArray(value[k])&&value[k].length<=10000&&value[k].every(v=>hex.test(v)))||Object.keys(value).some(k=>!['version','competitionId','tournamentId','phaseId','checkedAt','names','cards','fingerprint'].includes(k)))throw Error('fitp_phase_evidence_invalid');
 return value;
}
export async function buildPhaseEvidence(competitionId,row,participants,checkedAt=new Date().toISOString()){
 const names=new Set(),cards=new Set();
 for(const p of participants){
  if(p.membershipCard&&p.membershipCardComparable!==false){cards.add(await hash('card|'+p.membershipCard));continue;}
  const name=nameKey(p.name);if(!p.nameAmbiguous&&name.split(' ').length>=2)names.add(await hash('name|'+name));
 }
 const value={version:1,competitionId:competitionId.toUpperCase(),tournamentId:row.tournamentId,phaseId:row.phaseId.toUpperCase(),checkedAt,names:[...names].sort(),cards:[...cards].sort()};value.fingerprint=await hash(JSON.stringify(value));return validatePhaseEvidence(value,competitionId,row);
}
export async function phaseEvidenceCards(evidence,players){
 const names=new Set(evidence.names),cards=new Set(evidence.cards),owners=new Map(),found=new Set();
 for(const p of players)for(const value of [p.name,...(p.aliases||[])]){const n=nameKey(value),ids=owners.get(n)||new Set();ids.add(String(p.membershipCard));owners.set(n,ids);}
 for(const p of players){const card=String(p.membershipCard);
  if(cards.has(await hash('card|'+card))){found.add(card);continue;}
  for(const value of [p.name,...(p.aliases||[])]){const n=nameKey(value);if(owners.get(n)?.size===1&&names.has(await hash('name|'+n))){found.add(card);break;}}
 }
 return [...found].sort();
}
export async function readPhaseEvidence(archive,competitionId,row){
 const object=await archive.get(phaseEvidenceKey(competitionId,row));if(!object)return null;const value=validatePhaseEvidence(await object.json(),competitionId,row);
 const core={version:value.version,competitionId:value.competitionId,tournamentId:value.tournamentId,phaseId:value.phaseId,checkedAt:value.checkedAt,names:value.names,cards:value.cards};
 if(await hash(JSON.stringify(core))!==value.fingerprint)throw Error('fitp_phase_evidence_integrity');return value;
}
export async function writePhaseEvidence(archive,competitionId,row,participants){
 const evidence=await buildPhaseEvidence(competitionId,row,participants),key=phaseEvidenceKey(competitionId,row);await archive.put(key,JSON.stringify(evidence));
 const copy=await readPhaseEvidence(archive,competitionId,row);if(!copy||JSON.stringify(copy)!==JSON.stringify(evidence))throw Error('fitp_phase_evidence_readback_failed');return evidence;
}
