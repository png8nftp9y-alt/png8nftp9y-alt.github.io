// Runs inside the real app page against every Europe match in a saved snapshot.
export function europePresentationCoverage(matches){
 const counts={matches:0,participants:0,sourceRankings:0,missingSourceRankings:0,renderedRankings:0,lostRankings:0,sourceLabels:0,lostLabels:0,agendaRankingLeaks:0,personalLabelLeaks:0};
 const dom=html=>{const el=document.createElement('div');el.innerHTML=html;return el;};
 for(const m of matches.filter(m=>circuit(m)==='tennis-europe')){
  counts.matches++;
  const own=dom(playerTeamHtml(m)),op=dom(opponentHtml(m,{op:m.opponent||''}));
  const expected=[m.playerTeRanking,...(m.partnerTeRankings||[]),...(m.opponentTeRankings||[])].filter(r=>Number.isInteger(Number(r))&&Number(r)>0);
  counts.sourceRankings+=expected.length;counts.renderedRankings+=own.querySelectorAll('.teRanking').length+op.querySelectorAll('.teRanking').length;
  const ranks=[...own.querySelectorAll('.teRanking'),...op.querySelectorAll('.teRanking')].map(e=>e.textContent);
  const remaining=[...ranks];for(const rank of expected){const i=remaining.indexOf('n°'+Number(rank)+' TE');if(i<0)counts.lostRankings++;else remaining.splice(i,1);}
  counts.personalLabelLeaks+=own.querySelectorAll('.participantDesignation').length+op.querySelectorAll('.participantDesignation').length;
  const agenda=dom(agendaPlayerTeamLinksHtml(m)+opponentHtml(m,{op:m.opponent||''},true));
  counts.agendaRankingLeaks+=agenda.querySelectorAll('.teRanking').length;
  const values=[m.playerSeed,m.playerEntryType,...(m.partnerSeeds||[]),...(m.partnerEntryTypes||[]),...(m.opponentSeeds||[]),...(m.opponentEntryTypes||[])].filter(Boolean).map(String);
  const shown=[...agenda.querySelectorAll('.participantDesignation')].map(e=>e.textContent);
  counts.sourceLabels+=values.length;for(const value of values){const i=shown.indexOf(value);if(i<0)counts.lostLabels++;else shown.splice(i,1);}
  counts.participants+=1+String(m.partner||'').split(/\s*\/\s*/).filter(Boolean).length+(m.opponentOptions||String(m.opponent||'').split(/\s*\/\s*/)).filter(Boolean).length;
 }
 counts.missingSourceRankings=counts.participants-counts.sourceRankings;
 return counts;
}
