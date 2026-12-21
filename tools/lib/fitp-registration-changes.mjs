const withdrawn=t=>t.cancelled===true||t.canceled===true||/withdrawn|removed|excluded|cancelled|canceled|ritirat/i.test([t.status,t.entryStatus,t.acceptanceCode].join(' '));
function state(profile){
 const map=new Map();
 for(const row of profile.tournaments||[])if(row.competitionId)map.set(String(row.competitionId).toUpperCase(),{...row,withdrawn:withdrawn(row)});
 for(const row of profile.withdrawnTournaments||[])if(row.competitionId)map.set(String(row.competitionId).toUpperCase(),{...row,withdrawn:true});
 return map;
}
export function registrationChanges(players,versions,{from,until}){
 const lo=Date.parse(from),hi=Date.parse(until);if(!Number.isFinite(lo)||!Number.isFinite(hi)||lo>hi)throw Error('invalid_audit_window');
 const events=[],coverage=[];
 for(const player of players){
  const rows=(versions.get(player.card)||[]).filter(v=>Number.isFinite(Date.parse(v.at))&&Date.parse(v.at)<=hi).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  let previous=null,previousAt=null;const before=rows.filter(v=>Date.parse(v.at)<lo);if(before.length){previous=state(before.at(-1).profile);previousAt=before.at(-1).at;}
  const baseline=Boolean(previous),inside=rows.filter(v=>Date.parse(v.at)>=lo);
  coverage.push({playerId:player.id,name:player.name,groups:player.groups,baselineBeforeWindow:baseline,versionsInsideWindow:inside.length,lastSnapshot:rows.at(-1)?.at||null});
  for(const snapshot of inside){
   const current=state(snapshot.profile);
   if(previous){
    for(const [id,t]of current){const old=previous.get(id);let kind=null;
     if(t.withdrawn&&old&&!old.withdrawn)kind='explicit_withdrawal';
     else if(!t.withdrawn&&(!old||old.withdrawn))kind=old?'reappeared':'appeared';
     if(kind)events.push({playerId:player.id,player:player.name,groups:player.groups,competitionId:id,tournament:t.name||t.tournamentName||'',kind,detectedBetween:{after:previousAt,by:snapshot.at},subscriptionDates:t.subscriptionDates||[],subscriptionRegistrations:t.subscriptionRegistrations||[]});
    }
    for(const [id,t]of previous)if(!t.withdrawn&&!current.has(id))events.push({playerId:player.id,player:player.name,groups:player.groups,competitionId:id,tournament:t.name||t.tournamentName||'',kind:'absent_from_next_profile_not_proven_withdrawal',detectedBetween:{after:previousAt,by:snapshot.at}});
   }
   previous=current;previousAt=snapshot.at;
  }
 }
 events.sort((a,b)=>a.detectedBetween.by.localeCompare(b.detectedBetween.by)||a.player.localeCompare(b.player));
 return {window:{from,until},coverage,events,latestAppearance:events.filter(e=>['appeared','reappeared'].includes(e.kind)).at(-1)||null,limitations:['Appearance is a detected profile transition, not necessarily a newly submitted FITP registration.','Disappearance alone is not certified as withdrawal.','A missing baseline prevents proving the first transition in the window.','Snapshot timestamps bound detection; they are not exact source registration times.']};
}
