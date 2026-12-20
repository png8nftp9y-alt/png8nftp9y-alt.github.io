import {phaseEvidenceCards} from './fitp-draw-phase-evidence.mjs';
const GUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function fitpCategoryCode(tournament) {
  const name = String(tournament.TournamentDescription || '').trim();
  const gender = String(tournament.Gender || '').toUpperCase();
  const sex = /misto|mixed/i.test(name) ? 'X' : gender === 'F' || /femminil/i.test(name) ? 'F' : gender === 'M' || /maschil/i.test(name) ? 'M' : '';
  const kind = tournament.IsDoubleTournament === true || tournament.IsDoubleTournament === 1 || /doppio|doubles/i.test(name) ? 'D' : /singolare|singles/i.test(name) || tournament.IsDoubleTournament === false ? 'S' : '';
  let age = name.match(/\b(?:under\s*|u\s*)(\d{1,2})\b/i)?.[1] || '';
  if (!age && /^U\d{1,2}$/i.test(String(tournament.CategoryAge || '').trim())) age = String(tournament.CategoryAge).trim().slice(1);
  const senior = name.match(/\b(?:over\s*|o\s*)(\d{2})\b/i)?.[1];
  return kind && sex ? kind + sex + (age || (senior ? 'O' + senior : '')) : name || 'Tabellone';
}
export function fitpDrawLinks(detail, competitionId) {
  const rows = [], seen = new Set();
  for (const tournament of detail?.Tournaments || []) {
    const category = String(tournament.TournamentDescription || '');
    const categoryCode = fitpCategoryCode(tournament);
    const sections = [];
    for (const section of tournament.Sections || []) {
      const tournamentId = String(section.TournamentId ?? tournament.TournamentId ?? '');
      const phaseId = String(section.SectionCode || '');
      if (section.CompetitionId && String(section.CompetitionId).toUpperCase() !== competitionId.toUpperCase()) continue;
      if (!/^\d+$/.test(tournamentId) || !GUID.test(phaseId) || Number(section.IsGroup) === 1) continue;
      const url = `https://www.fitp.it/Tornei/Areas/Federtennis/Scripts/Puc/Tabellone_v3?tournamentId=${encodeURIComponent(tournamentId)}&phaseId=${encodeURIComponent(phaseId)}`;
      if (seen.has(url)) continue;
      seen.add(url);
      const phase = String(section.SectionDescription || section.SectionType || 'Tabellone').trim();
      const shortPhase = /inizial/i.test(phase) ? 'INIZIALE' : /intermedi/i.test(phase) ? 'INTERMEDIO' : /final|conclu|concu/i.test(phase) ? 'FINALE' : /inizial/i.test(section.SectionType || '') ? 'INIZIALE' : /final|conclu/i.test(section.SectionType || '') ? 'FINALE' : 'INTERMEDIO';
      sections.push({tournamentId,phaseId,category,categoryCode,phase,shortPhase,url});
    }
    if(sections.length===2){
      // Preserve each URL; only the compact two-draw display names change.
      const final=sections.findIndex(row=>/finale/i.test(row.phase));
      const finalIndex=final>=0?final:1;
      for(let i=0;i<sections.length;i++)sections[i].shortPhase=i===finalIndex?'FINALE':'INIZIALE';
    }
    for (const row of sections) rows.push({...row,label:categoryCode + (sections.length > 1 ? ' ' + row.shortPhase : '')});
  }
  const duplicates = new Map();
  for (const row of rows) duplicates.set(row.label,(duplicates.get(row.label)||0)+1);
  const positions = new Map();
  for (const row of rows) if (duplicates.get(row.label)>1) {const label=row.label;const n=(positions.get(label)||0)+1;positions.set(label,n);row.label += ' ' + n;}
  return rows;
}
const participantCache=new Map();
// Public bracket card values do not share the membership-card namespace of entry lists.
export function fitpDrawParticipants(body){
  if(typeof body==='string'){try{body=JSON.parse(body);}catch{return null;}}
  const draws=body?.results||body?.Results;if(!Array.isArray(draws))return null;
  const found=new Map();
  for(const draw of draws)for(const match of draw.partite||draw.Partite||[])for(const n of ['1','12','2','22']){
    const name=String(match['Nome'+n]||'').trim(),card=String(match['NumeroTessera'+n]||'').trim();
    if(name||card)found.set(card||name,{name,membershipCard:card,membershipCardComparable:false});
  }
  const values=[...found.values()],nameKey=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim().split(/\s+/).sort().join(' ');
  for(const person of values)person.nameAmbiguous=values.filter(other=>nameKey(other.name)===nameKey(person.name)).length>1;
  return values;
}
export async function loadFitpDrawLinks(competitionId, fetcher=fetch, {withParticipants=false,recoverLegacyEvidence=false,knownDraws=[],checkedPhases={},selectedCards=[],selectedPlayers=[],readEvidence,writeEvidence,participantConcurrency=4,participantBudgetMs=20000,request=(url,buildInit)=>fetcher(url,buildInit()),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}) {
  if (!GUID.test(competitionId)) {const error=new Error('invalid_fitp_competition_id');error.status=400;throw error;}
  // Match the native FITP request; never interpret an empty/invalid body as no draws.
  let detail;
  for(let attempt=0;attempt<3;attempt++){
    const response=await request('https://dp-myfit-test-function-v2.azurewebsites.net/api/v3/puc/competizione/dettaglio',()=>({
      method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json',Origin:'https://www.fitp.it',Referer:'https://www.fitp.it/Tornei/Ricerca-tornei','User-Agent':'Mozilla/5.0 CourtWatch/fitp-draw-links'},
      body:JSON.stringify({competitionUid:competitionId}),signal:AbortSignal.timeout(15000)
    }));
    if(!response.ok)throw new Error('fitp_unavailable_http_'+response.status);
    const text=await response.text();
    let failure='';
    if(!text.trim())failure='fitp_detail_empty_response';
    else{try{detail=JSON.parse(text);}catch{failure='fitp_detail_invalid_json';}}
    if(!failure)break;
    if(attempt===2)throw new Error(failure);
    await wait(500*(attempt+1));
  }
  if (!detail || !Array.isArray(detail.Tournaments)) throw new Error('fitp_invalid_response');
  if (detail.CompetitionUid && String(detail.CompetitionUid).toUpperCase() !== competitionId.toUpperCase()) throw new Error('fitp_competition_mismatch');
  const draws=fitpDrawLinks(detail,competitionId);
  const nameKey=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim().split(/\s+/).sort().join(' ');
  const ambiguousNames=new Map();
  for(const tournament of detail.Tournaments){const counts=new Map();for(const person of tournament.Participants||[]){const key=nameKey([person.Name,person.Surname].join(' '));if(key)counts.set(key,(counts.get(key)||0)+1);}ambiguousNames.set(String(tournament.TournamentId),new Set([...counts].filter(([,count])=>count>1).map(([key])=>key)));}
  if(withParticipants){
    const batchSize=Math.max(1,Math.min(4,participantConcurrency)),deadline=Date.now()+participantBudgetMs;
    const known=new Map(knownDraws.map(row=>[row.url,row]));
    const pending=[];
    for(const row of draws){
      const saved=known.get(row.url),checked=checkedPhases[row.url]||[],evidence=readEvidence?await readEvidence(row):null;
      if(evidence){Object.assign(row,{playerCards:await phaseEvidenceCards(evidence,selectedPlayers),participantsReused:true,evidenceVerified:true});continue;}
      if((saved||Object.hasOwn(checkedPhases,row.url))&&!(recoverLegacyEvidence&&selectedCards.some(card=>!saved?.playerCards?.includes(String(card))&&!checked.includes(String(card))))){
        Object.assign(row,{playerCards:[...(saved?.playerCards||[])],participantsReused:selectedCards.length>0&&selectedCards.every(card=>saved?.playerCards?.includes(String(card))||checked.includes(String(card))),legacyEvidenceMissing:true,unresolvedCards:selectedCards.filter(card=>!saved?.playerCards?.includes(String(card))&&!checked.includes(String(card)))});continue;
      }
      pending.push(row);
    }
    for(let i=0;i<pending.length&&Date.now()<deadline;i+=batchSize)await Promise.all(pending.slice(i,i+batchSize).map(async row=>{
      const key=row.tournamentId+'|'+row.phaseId,saved=participantCache.get(key);
      if(saved&&Date.now()-saved.at<300000){Object.assign(row,{participants:saved.participants.map(person=>({...person,nameAmbiguous:person.nameAmbiguous||ambiguousNames.get(row.tournamentId)?.has(nameKey(person.name))||false})),participantsLoaded:true});return;}
      try{
        const query=new URLSearchParams({tournamentId:row.tournamentId,phaseId:row.phaseId});
        const response=await request('https://dp-myfit-test-function-v2.azurewebsites.net/api/v3/puc/competizione/tabellone?'+query,()=>({headers:{Accept:'application/json',Origin:'https://www.fitp.it',Referer:row.url,'User-Agent':'Mozilla/5.0 CourtWatch/fitp-draw-links'},signal:AbortSignal.timeout(Math.max(1,Math.min(8000,deadline-Date.now())))}));
        if(!response.ok)return;const participants=fitpDrawParticipants(await response.json());if(participants===null)return;
        for(const person of participants)if(ambiguousNames.get(row.tournamentId)?.has(nameKey(person.name)))person.nameAmbiguous=true;
        Object.assign(row,{participants,participantsLoaded:true});participantCache.set(key,{at:Date.now(),participants});
        if(participantCache.size>128)participantCache.delete(participantCache.keys().next().value);
      }catch{}
    }));
    if(writeEvidence)for(const row of pending)if(row.participantsLoaded===true){if(row.participants?.length)await writeEvidence(row,row.participants);else row.participantsLoaded=false;}
  }
  return {competitionId,draws,participantsComplete:withParticipants&&draws.every(row=>row.participantsLoaded===true||row.participantsReused===true),checkedAt:new Date().toISOString()};
}
