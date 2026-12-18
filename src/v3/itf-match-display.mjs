// Pure source-evidence rules shared by saved OOP projection and presentation.
export function itfQualifying(m={}){m=m||{};return /^S?Q\s*\d+$/i.test(String(m.round||m.roundName||'').trim())||/^Q(?:UAL(?:IFYING|IFICATION)?)?$/i.test(String(m.eventClassificationCode||''))||/(?:^|-)Q(?:-|$)|qualif/i.test([m.event,m.draw,m.round,m.roundName,m.phase].filter(Boolean).join(' '));}
export function itfRoundOrdinal(m={}){m=m||{};const r=String(m.round||m.roundName||'').trim(),words={first:1,second:2,third:3,fourth:4,fifth:5,sixth:6};const word=r.match(/\b(first|second|third|fourth|fifth|sixth)\s+round\b/i),n=r.match(/\b([1-9])(?:st|nd|rd|th)\s+round\b/i)||r.match(/\bround\s+([1-9])\b/i)||r.match(/^(?:S?Q|R)\s*([1-9])$/i);return /quarter|semi|final|\b[QS]F\b|^F$/i.test(r)?0:word?words[word[1].toLowerCase()]:n?Number(n[1]):!r&&Number.isInteger(Number(m.roundNumber))&&Number(m.roundNumber)>0?Number(m.roundNumber):0;}
export function itfRoundPresentation(m={}){m=m||{};const n=itfRoundOrdinal(m);if(itfQualifying(m))return {code:n?'SQ'+n:'Q',full:n?'Qualification round '+n:'Qualification'+(m.round?' · '+m.round:'')};return n?{code:'R'+n,full:'Round '+n}:null;}
export function itfEventCode(m={}){m=m||{};const raw=[m.playerTypeCode,m.gender,m.event,m.draw].filter(Boolean).join(' ');const female=/\b(?:G|W)(?:\b|[SD])|girls?|women|female|femmin/i.test(raw),male=!female&&/\b(?:B|M)(?:\b|[SD])|boys?|men|male|maschi/i.test(raw),doubles=m.matchType==='doubles'||m.matchTypeCode==='D'||/doubles?|doppio|(?:^|[-\s])[BGMWX]-?D(?:\b|\d)/i.test(raw),singles=m.matchType==='singles'||m.matchTypeCode==='S'||/singles?|singolare|(?:^|[-\s])[BGMW]-?S(?:\b|\d)/i.test(raw);return (female||male)&&(doubles||singles)?(female?'W':'M')+(doubles?'D':'S'):'';}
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
