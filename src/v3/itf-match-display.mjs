// Pure source-evidence rules shared by saved OOP projection and presentation.
// Exact match evidence from dist/v3/universal/matches.json at 766c082d48e5f7b9c48786c526dd3bc3d41136d6.
// The official draw calls 40 qualifying matches Quarter-finals, but four are round 2.
export function itfArchivedQualificationRound(m={}){
 m=m||{};
 const competition=String(m.competitionId||'').toUpperCase();
 const id=String(m.sourceMatchId||m.itfOopMatchId||String(m.matchId||m.id||'').match(/_(\d+)$/)?.[1]||'');
 if(!competition||!id)return null;
 const rows=[
  ['J-J100-LAT-2026-004','B-S-Q-KO',3,['1183805494','1183805495','1183805496','1183805497']],
  ['J-J100-LAT-2026-004','G-S-Q-KO',2,['1183805561','1183805562','1183805563','1183805564']],
  ['J-J30-NCA-2026-005','B-S-Q-KO',3,['1183810252','1183810253','1183810254','1183810255']],
  ['J-J30-PAR-2026-003','B-S-Q-KO',3,['1183799885','1183799886','1183799887','1183799888']],
  ['J-J30-PAR-2026-003','G-S-Q-KO',3,['1183799944','1183799945','1183799946','1183799947']],
  ['J-J30-REU-2026-001','B-S-Q-KO',3,['1183805376','1183805377','1183805378','1183805379']],
  ['J-J60-ROU-2026-003','B-S-Q-KO',3,['1183801353','1183801354','1183801355','1183801356']],
  ['J-J60-ROU-2026-003','G-S-Q-KO',3,['1183801412','1183801413','1183801414','1183801415']],
  ['J-J60-TPE-2026-002','B-S-Q-KO',3,['1183800252','1183800253','1183800254','1183800255']],
  ['J-J60-TPE-2026-002','G-S-Q-KO',3,['1183800311','1183800312','1183800313','1183800314']]
 ];
 const row=rows.find(([c,, ,ids])=>c===competition&&ids.includes(id));
 return row?{event:row[1],number:row[2]}:null;
}
export function itfNativeMatchEvent(m={}){
 m=m||{};
 const code=[m.event,m.draw,m.nativeDrawEvent,m.matchId,m.id].map(x=>String(x||'').match(/(?:^|_|\b)([BGMW]-[SD]-[MQ]-(?:KO|RR))(?=$|_|\b)/i)?.[1]).find(Boolean);
 return code?.toUpperCase()||'';
}
export function itfQualifying(m={}){
 m=m||{};
 const archived=itfArchivedQualificationRound(m),native=itfNativeMatchEvent(m);
 return Boolean(archived)||/^S?Q\s*\d+$/i.test(String(m.round||m.roundName||'').trim())||/^Q(?:UAL(?:IFYING|IFICATION)?)?$/i.test(String(m.eventClassificationCode||''))||/-Q-/.test(native)||/(?:^|-)Q(?:-|$)|qualif/i.test([m.event,m.draw,m.round,m.roundName,m.phase].filter(Boolean).join(' '));
}
export function itfRoundOrdinal(m={}){
 m=m||{};
 const words={first:1,second:2,third:3,fourth:4,fifth:5,sixth:6};
 for(const value of [m.round,m.roundName,m.roundGroupDesc]){
  const r=String(value||'').trim(),word=r.match(/\b(first|second|third|fourth|fifth|sixth)\s+round\b/i),n=r.match(/\b([1-9])(?:st|nd|rd|th)\s+round\b/i)||r.match(/\bround\s+([1-9])\b/i)||r.match(/^(?:S?Q|R)\s*([1-9])$/i);
  if(!/quarter|semi|final|\b[QS]F\b|^F$/i.test(r)){if(word)return words[word[1].toLowerCase()];if(n)return Number(n[1]);}
 }
 return ![m.round,m.roundName,m.roundGroupDesc].some(Boolean)&&Number.isInteger(Number(m.roundNumber))&&Number(m.roundNumber)>0?Number(m.roundNumber):0;
}
export function itfQualificationStage(m={}){
 const raw=String(m.round||m.roundName||m.roundGroupDesc||'').trim();
 const size=Number(raw.match(/(?:round\s+of|\br)\s*(128|64|32|16|8|4|2)\b/i)?.[1]);
 return size||(/quarter|\bqf\b/i.test(raw)?8:/semi|\bsf\b/i.test(raw)?4:/\bfinals?\b|^f$/i.test(raw)?2:0);
}
export function itfQualificationOrdinal(m={},contexts=[]){
 const archived=itfArchivedQualificationRound(m),stage=itfQualificationStage(m),explicit=itfRoundOrdinal(m),sourceNumber=Number(m.roundNumber);
 // Official draw numbers beat misleading knockout stage labels in qualifying.
 if(explicit)return explicit;
 if(archived&&(!stage||stage===8))return archived.number;
 if(Number.isInteger(sourceNumber)&&sourceNumber>=1&&sourceNumber<=9)return sourceNumber;
 if(!stage||!m.competitionId)return 0;
 const competition=String(m.competitionId).toUpperCase(),event=itfEventCode(m);
 if(!event)return 0;
 const peers=contexts.flat().filter(x=>x&&x!==m&&String(x.competitionId||'').toUpperCase()===competition&&itfEventCode(x)===event&&itfQualifying(x));
 const ownDraw=String(m.drawId||''),ownNative=itfNativeMatchEvent(m);
 const scoped=peers.filter(x=>(!ownDraw||!x.drawId||String(x.drawId)===ownDraw)&&(!ownNative||!itfNativeMatchEvent(x)||itfNativeMatchEvent(x)===ownNative));
 const known=new Set(),earlier=new Set();
 for(const x of scoped){
  const s=itfQualificationStage(x),a=itfArchivedQualificationRound(x),rawN=Number(x.roundNumber),n=itfRoundOrdinal(x)||a?.number||(Number.isInteger(rawN)&&rawN>=1&&rawN<=9?rawN:0);
  if(!n)continue;
  if(s){const delta=Math.log2(s/stage),candidate=n+delta;if(Number.isInteger(candidate)&&candidate>=1&&candidate<=9)known.add(candidate);}
  else earlier.add(n);
 }
 if(known.size===1)return [...known][0];
 if(known.size>1)return 0;
 // An observed sequential numbered phase followed by the named qualifying
 // quarter-final supports the next round; do not guess from a lone Q1.
 if(stage===8&&earlier.size===2&&earlier.has(1)&&earlier.has(2))return 3;
 return 0;
}
export function itfRoundPresentation(m={},...contexts){
 m=m||{};
 if(itfQualifying(m)){const n=itfQualificationOrdinal(m,contexts);return {code:n?'SQ'+n:'Q',full:n?'Qualification round '+n:'Qualification'};}
 const n=itfRoundOrdinal(m);return n?{code:'R'+n,full:'Round '+n}:null;
}
export function itfEventCode(m={}){m=m||{};const raw=[m.playerTypeCode,m.gender,m.event,m.draw,itfNativeMatchEvent(m),itfArchivedQualificationRound(m)?.event].filter(Boolean).join(' ');const female=/\b(?:G|W)(?:\b|[SD])|girls?|women|female|femmin/i.test(raw),male=!female&&/\b(?:B|M)(?:\b|[SD])|boys?|men|male|maschi/i.test(raw),doubles=m.matchType==='doubles'||m.matchTypeCode==='D'||/doubles?|doppio|(?:^|[-\s])[BGMWX]-?D(?:\b|\d)/i.test(raw),singles=m.matchType==='singles'||m.matchTypeCode==='S'||/singles?|singolare|(?:^|[-\s])[BGMW]-?S(?:\b|\d)/i.test(raw);return (female||male)&&(doubles||singles)?(female?'G':'B')+(doubles?'D':'S'):'';}
export function itfWalkover(m={}){m=m||{};return m.walkover===true||/^(?:WO|W\/O|WALKOVER)$/i.test(String(m.resultStatusCode||'').replace(/[.\s]/g,''))||/\bwalk\s*over\b|\bw\s*\/\s*o\b/i.test([m.resultStatus,m.resultStatusDesc,m.resultType,m.completedBy,m.score,m.result,m.status].filter(Boolean).join(' '));}
export function itfBye(m={}){m=m||{};
 if(m.bye===true||m.isBye===true||/^BYE$/i.test(String(m.resultStatusCode||'')))return true;
 const teams=m.teams||[];if(teams.some(t=>t.isBye===true||/^BYE$/i.test(String(t.entryStatus||''))||(t.players||[]).some(p=>/^BYE$/i.test(String(p?.name||[p?.givenName,p?.familyName].filter(Boolean).join(' '))))))return true;
 // A confirmed first-round advancement into an empty KO bracket slot is not
 // a future match against an unknown opponent. Never infer W/O from a blank score.
 if(itfWalkover(m)||itfRoundOrdinal(m)!==1||!/-KO\b|^KO$/i.test(String(m.event||m.draw||m.structure||'')))return false;
 // Older cached opponent projections retained the positive advancement but not
 // the raw teams. A win with no opposing person is the same empty bracket slot.
 if(teams.length!==2)return !m.score&&!m.result&&m.won===true&&Array.isArray(m.opponents)&&m.opponents.length===0;
 const populated=teams.map(t=>(t.players||[]).some(p=>p&&String(p.name||[p.givenName,p.familyName].filter(Boolean).join(' ')).trim()));
 if(populated.filter(Boolean).length!==1||m.score||m.result||teams.some(t=>String(t.score||'').trim()||(t.scores||[]).some(s=>s?.score!=null)))return false;
 const winning=teams.map((t,i)=>t.isWinner===true?i:-1).filter(i=>i>=0),winner=winning.length===1?winning[0]:Number.isInteger(m.winnerTeam)&&m.winnerTeam>=0?m.winnerTeam:-1;
 return winner>=0&&populated[winner]===true;
}
