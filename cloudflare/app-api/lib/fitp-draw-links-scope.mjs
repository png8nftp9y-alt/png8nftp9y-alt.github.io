// Ongoing acquisition stays separate from automatic, checkpointed historical recovery.
const guid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const tokens=value=>Array.isArray(value)?value.map(String):String(value||'').split(/[\s,;]+/).filter(Boolean);
const day=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
export function selectFitpLinksScope(targets,players,{mode='ongoing',playerIds=[],competitionIds=[],now=new Date()}={}){
 if(!['ongoing','history','history-auto'].includes(mode))throw Error('fitp_links_invalid_mode');
 const ids=new Set(tokens(playerIds)),competitions=new Set(tokens(competitionIds).map(id=>id.toUpperCase()));
 if(['ongoing','history-auto'].includes(mode)&&(ids.size||competitions.size))throw Error('fitp_links_live_selectors_forbidden');
 if(mode==='history'&&!ids.size&&!competitions.size)throw Error('fitp_links_history_selector_required');
 for(const id of competitions)if(!guid.test(id))throw Error('fitp_links_invalid_competition_selector');
 const byId=new Map(players.map(p=>[p.id,String(p.membershipCard)]));
 for(const id of ids)if(!byId.has(id))throw Error('fitp_links_unobserved_player_selector');
 for(const id of competitions)if(!targets.some(t=>t.competitionId===id||t.aliases.includes(id)))throw Error('fitp_links_unobserved_competition_selector');
 const cards=new Set([...ids].map(id=>byId.get(id))),today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const liveUntil=new Date(Date.parse(today+'T00:00:00Z')+3*86400000).toISOString().slice(0,10);
 return targets.filter(t=>day(t.startDate)&&day(t.endDate)&&t.startDate<=t.endDate&&
  (mode==='ongoing'?t.startDate<=liveUntil&&today<=t.endDate:t.endDate<today&&t.endDate>='2025-12-18')&&
  (!competitions.size||competitions.has(t.competitionId)||t.aliases.some(id=>competitions.has(id))))
  .map(t=>({...t,cards:ids.size?t.cards.filter(card=>cards.has(card)):[...t.cards]})).filter(t=>t.cards.length);
}
