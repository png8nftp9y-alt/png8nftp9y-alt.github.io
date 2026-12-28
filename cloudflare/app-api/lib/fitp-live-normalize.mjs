export function fitpScore(raw){
 const s=String(raw||'').trim();
 if(/^(?:n\s*\.?\s*d\.?|w\s*\/?\s*o\.?)$/i.test(s))return 'W/O';
 return s.split(/\s+/).map(v=>{
  if(/^\d\d$/.test(v))return v[0]+'-'+v[1];
  if(/^10[0-8]$/.test(v))return '10-'+v[2];
  if(/^[0-8]10$/.test(v))return v[0]+'-10';
  if(/^\d{4}$/.test(v)&&Math.abs(+v.slice(0,2)-Number(v.slice(2)))===2)return v.slice(0,2)+'-'+v.slice(2);
  return v;
 }).join(' ');
}
const key=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim().split(' ').sort().join(' ');
export function cleanFitpRows(rows){
 const list=rows.map(m=>{
  if(m.source!=='fitp_oop'||!(m.score||m.result))return m;
  const score=fitpScore(m.score||m.result);
  return {...m,score,result:score,retirementChecked:true,...(score==='W/O'?{status:'walkover',walkover:true}:{})};
 });
 return list.filter(m=>{
  if(m.source!=='fitp_oop'||m.score||!m.date||(!m.opponentPending&&m.opponent!=='Avversario da definire'))return true;
  return !list.some(r=>r!==m&&r.source===m.source&&r.playerId===m.playerId&&r.competitionId===m.competitionId&&r.date===m.date&&r.matchType===m.matchType&&r.opponent&&!r.opponentPending&&r.opponent!=='Avversario da definire'&&
   ((m.court&&key(m.court)===key(r.court)&&((m.courtMatchNumber&&m.courtMatchNumber===r.courtMatchNumber)||(m.time&&m.time===r.time)))||
   (m.time&&r.time===m.time&&m.opponentOptions?.some(n=>key(n)===key(r.opponent)))));
 });
}
