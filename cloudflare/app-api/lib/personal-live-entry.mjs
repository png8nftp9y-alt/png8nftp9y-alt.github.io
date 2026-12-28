// FITP withdrawals are durable profile evidence, not an absent positive row.
// Carry them through the same projection so older calendar rows can be hidden.
export function personalProfileTournaments(profile,circuit){
 if(circuit!=='fitp')return profile.tournaments||[];
 const rows=new Map();
 for(const t of profile.tournaments||[])if(t.competitionId)rows.set(String(t.competitionId).toUpperCase(),personalTournamentWithdrawn(t)?t:{...t,status:t.status||'detected',cancelled:false,canceled:false});
 for(const t of profile.withdrawnTournaments||[])if(t.competitionId)rows.set(String(t.competitionId).toUpperCase(),{...t,status:'withdrawn',entryStatus:'withdrawn',calendarListLabel:''});
 return [...rows.values()];
}

export function personalTournamentWithdrawn(entry){
 return entry?.cancelled===true||entry?.canceled===true||/withdrawn|removed|excluded|cancelled|canceled|ritirat|annullat/i.test([entry?.status,entry?.entryStatus,entry?.tournamentStatus,entry?.acceptanceList,entry?.source?.status].join(' '))||/^(W|WITHDRAWN)(?:-|$)/i.test(String(entry?.acceptanceCode||''));
}
export function mergePersonalHistoryTournament(history,previous){
 const merged={...history,...previous,calendarState:history.calendarState,entryStatus:history.entryStatus,calendarListLabel:''};
 if(hasPersonalDrawPresence(history)&&['itf','tennis-europe'].includes(merged.circuit))return personalLiveEntry(merged);
 if(personalTournamentWithdrawn(previous))return {...merged,status:previous.status||'withdrawn',entryStatus:'withdrawn',calendarListLabel:''};
 return merged;
}
export function hasPersonalDrawPresence(entry){
 return entry?.drawConfirmed===true||/(?:draw_confirmed|official_draw|confirmed_in_official_draw|started_confirmed_in_draw)/i.test(`${entry?.calendarState||''} ${entry?.entryStatus||''}`);
}
export function personalLiveEntry(entry,today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome'}).format(new Date())){
 const result={...entry};
 const cancelled=entry?.cancelled===true||entry?.canceled===true||/cancelled|canceled|annullat/i.test([entry?.status,entry?.entryStatus,entry?.tournamentStatus,entry?.source?.status].join(' '));
 if((!cancelled||['itf','tennis-europe'].includes(entry.circuit))&&hasPersonalDrawPresence(entry)&&['itf','tennis-europe'].includes(entry.circuit)){
  // T-1: an official draw participant overrides the earlier acceptance withdrawal.
  return {...result,...(['itf','tennis-europe'].includes(entry.circuit)?{cancelled:false,canceled:false,drawConfirmed:true}:{}),status:/withdrawn|removed|excluded|ritirat|cancelled|canceled/i.test(String(entry.status||''))?'detected':entry.status,
   calendarState:'draw_confirmed',entryStatus:'official_draw',acceptanceCode:'',acceptancePosition:null,acceptanceList:'',calendarListLabel:''};
 }
 if(entry.status==='excluded'&&entry.entryStatus==='absent_from_draw'&&entry.calendarDecision==='removed_started_not_in_draw')return result;
 if(personalTournamentWithdrawn(entry))return {...result,status:'withdrawn',entryStatus:'withdrawn',calendarListLabel:''};
 // The configured Europe engine already uses this rule. Apply it to personal
 // projections too; an acceptance row or a generic player-list URL is not draw proof.
 const start=String(entry.qualificationStartDate||entry.startDate||'');
 if(entry.circuit==='tennis-europe'&&!entry.manual&&!entry.manualEvent&&/^\d{4}-\d{2}-\d{2}$/.test(start)&&Number.isFinite(Date.parse(start+'T00:00:00Z'))&&new Date(start+'T00:00:00Z').toISOString().slice(0,10)===start&&start<=today){
  return {...result,status:'excluded',entryStatus:'absent_from_draw',calendarDecision:'removed_started_not_in_draw',calendarListLabel:''};
 }
 if(!['itf','tennis-europe'].includes(entry.circuit))return result;
 const raw=String(entry.acceptanceCode||'').trim().toUpperCase();
 const code=({MAIN:'MD',QUALIFYING:'Q',ALTERNATES:'A',WITHDRAWN:'W'})[raw]||raw;
 const supported=['MD','Q','A','W','WC','LL'].includes(code);
 const position=entry.acceptancePosition;
 const validPosition=position!==null&&position!==undefined&&String(position).trim()!==''&&Number.isInteger(Number(position))&&Number(position)>0;
 result.acceptanceCode=code;
 result.acceptancePosition=validPosition?Number(position):null;
 result.calendarListLabel=supported?code+(validPosition?'-'+Number(position):''):'';
 result.acceptanceList=({MD:'Main',Q:'Qualifying',A:'Alternates',W:'Withdrawn'})[code]||'';
 if(hasPersonalDrawPresence(entry)){result.calendarListLabel='';return result;}
 result.calendarState='pre_tournament_acceptance';
 if(code==='W'){result.status='withdrawn';result.entryStatus='withdrawn';}
 return result;
}

export function mergePersonalLiveTournaments(current,incoming,playerId){
 const keyOf=(t,owner=t.playerId)=>`${owner}|${t.circuit}|${t.circuit==='fitp'?String(t.competitionId).toUpperCase():t.competitionId}`;
 const merged=new Map(current.map(t=>[keyOf(t),t]));
 for(const entry of incoming){
  const key=keyOf(entry,playerId),prior=merged.get(key),confirmed=hasPersonalDrawPresence(prior);
  const t=personalLiveEntry({...prior,...entry,playerId,...(confirmed&&(['itf','tennis-europe'].includes(entry.circuit)||!personalTournamentWithdrawn(entry))?{calendarState:'draw_confirmed',entryStatus:'official_draw'}:{})});
  merged.set(key,t);
 }
 return [...merged.values()];
}
