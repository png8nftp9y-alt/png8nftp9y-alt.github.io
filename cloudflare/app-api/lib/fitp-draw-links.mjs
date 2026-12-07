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
export async function loadFitpDrawLinks(competitionId, fetcher=fetch, {withParticipants=false,reuseParticipants=[],sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}) {
  if (!GUID.test(competitionId)) {const error=new Error('invalid_fitp_competition_id');error.status=400;throw error;}
  let detail,lastError;
  for(let attempt=0;attempt<2;attempt++){
    try{
      const response=await fetcher('https://dp-myfit-test-function-v2.azurewebsites.net/api/v3/puc/competizione/dettaglio',{
        method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json',Origin:'https://www.fitp.it',Referer:'https://www.fitp.it/Tornei/Dettaglio-Competizione?competitionId='+competitionId,'User-Agent':'Mozilla/5.0 CourtWatch/fitp-draw-links'},
        body:JSON.stringify({competitionUid:competitionId}),signal:AbortSignal.timeout(8000)
      });
      if(!response.ok)throw Error('fitp_unavailable_http_'+response.status);
      detail=await response.json();
      if(typeof detail==='string')detail=JSON.parse(detail);
      if(!detail||!Array.isArray(detail.Tournaments))throw Error('fitp_invalid_response');
      break;
    }catch(error){lastError=error;detail=null;if(attempt===0)await sleep(300);}
  }
  if(!detail)throw lastError;
  if(detail.CompetitionUid&&String(detail.CompetitionUid).toUpperCase()!==competitionId.toUpperCase())throw Error('fitp_competition_mismatch');
  const draws=fitpDrawLinks(detail,competitionId);
  const nameKey=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim().split(/\s+/).sort().join(' ');
  const ambiguousNames=new Map();
  for(const tournament of detail.Tournaments){const counts=new Map();for(const person of tournament.Participants||[]){const key=nameKey([person.Name,person.Surname].join(' '));if(key)counts.set(key,(counts.get(key)||0)+1);}ambiguousNames.set(String(tournament.TournamentId),new Set([...counts].filter(([,count])=>count>1).map(([key])=>key)));}
  if(withParticipants){
    const deadline=Date.now()+20000,previous=new Map(reuseParticipants.filter(r=>r.participantsLoaded===true&&!r.participantsStale).map(r=>[r.tournamentId+'|'+r.phaseId,r]));
    for(let i=0;i<Math.min(draws.length,48)&&Date.now()<deadline;i+=4)await Promise.all(draws.slice(i,i+4).map(async row=>{
      const key=row.tournamentId+'|'+row.phaseId,reused=previous.get(key);
      if(reused){Object.assign(row,{participants:reused.participants.map(person=>({...person,nameAmbiguous:person.nameAmbiguous||ambiguousNames.get(row.tournamentId)?.has(nameKey(person.name))||false})),participantsLoaded:true});return;}
      const saved=participantCache.get(key);
      if(saved&&Date.now()-saved.at<300000){Object.assign(row,{participants:saved.participants.map(person=>({...person,nameAmbiguous:person.nameAmbiguous||ambiguousNames.get(row.tournamentId)?.has(nameKey(person.name))||false})),participantsLoaded:true});return;}
      try{
        const query=new URLSearchParams({tournamentId:row.tournamentId,phaseId:row.phaseId});
        let participants=null;
        for(let attempt=0;attempt<2&&Date.now()<deadline;attempt++){
          try{
            const response=await fetcher('https://dp-myfit-test-function-v2.azurewebsites.net/api/v3/puc/competizione/tabellone?'+query,{headers:{Accept:'application/json',Origin:'https://www.fitp.it',Referer:row.url,'User-Agent':'Mozilla/5.0 CourtWatch/fitp-draw-links'},signal:AbortSignal.timeout(Math.max(1,Math.min(8000,deadline-Date.now())))});
            if(response.ok)participants=fitpDrawParticipants(await response.json());
          }catch{}
          if(participants!==null)break;
          if(attempt===0&&Date.now()+300<deadline)await sleep(300);
        }
        if(participants===null)return;
        for(const person of participants)if(ambiguousNames.get(row.tournamentId)?.has(nameKey(person.name)))person.nameAmbiguous=true;
        Object.assign(row,{participants,participantsLoaded:true});participantCache.set(key,{at:Date.now(),participants});
        if(participantCache.size>128)participantCache.delete(participantCache.keys().next().value);
      }catch{}
    }));
  }
  return {competitionId,draws,participantsComplete:withParticipants&&draws.every(row=>row.participantsLoaded===true),checkedAt:new Date().toISOString()};
}
