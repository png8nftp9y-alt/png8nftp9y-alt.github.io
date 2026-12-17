// Pure source-clock/court calculations shared by acquisition, Worker and browser.
export function agendaSourceDate(value){const s=String(value||'');return /^\d{8}$/.test(s)?s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6):s.slice(0,10);}
export function agendaSourceMinutes(match){
 for(const value of [match.time,match.scheduleLabel,match.scheduleQualifier,match.officialScheduleLabel]){
  const text=String(value||''),found=[...text.matchAll(/\b(\d{1,2})[:.](\d{2})(?:\s*([AP])\.?M\.?)?/gi)],times=[];
  for(const m of found){let h=Number(m[1]),n=Number(m[2]);if(h>23||n>59||m[3]&&(h<1||h>12))return Infinity;if(m[3])h=h%12+(m[3].toUpperCase()==='P'?12:0);times.push(h*60+n);}
  if(times.length)return new Set(times).size===1?times[0]:Infinity;
 }
 return Infinity;
}
export function agendaSourcePosition(m){for(const v of [m.courtMatchNumber,m.matchNumber,m.orderOfPlayPosition,m.courtOrder,m.matchOrder,m.overallMatchNumber,m.relativeMatchNumber]){const n=Number(v);if(Number.isInteger(n)&&n>0)return n;}return 0;}
export function agendaPositionDuration(n){return n<=2?90:n<=4?105:120;}
export function agendaLocalMinutes(m){
 const explicit=agendaSourceMinutes(m);if(Number.isFinite(explicit))return explicit;
 const position=agendaSourcePosition(m);if(!position)return Infinity;
 const from=m.scheduleAnchorTime||m.relativeFromTime||m.overallFromTime||'',anchor=agendaSourceMinutes({time:from});
 const inferred=Number(m.relativeMatchNumber)>0?position-Number(m.relativeMatchNumber)+1:0;
 const start=Number(m.scheduleAnchorMatchNumber||m.relativeAnchorMatchNumber||inferred||m.overallFromMatchNumber||1);
 if(!Number.isFinite(anchor)||!Number.isInteger(start)||start<1)return Infinity;
 let estimate=anchor;for(let n=Math.min(start,position);n<Math.max(start,position);n++)estimate+=(position>=start?1:-1)*agendaPositionDuration(n);
 return estimate>=0&&estimate<1440?estimate:Infinity;
}
export function agendaMinutesClock(n){return Number.isFinite(n)?String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0'):'';}
export function agendaTimingInput(m){return JSON.stringify([agendaSourceDate(m.date),agendaLocalMinutes(m)]);}
export function annotateCourtAnchors(rows){
 const groups=new Map();for(const m of rows){const key=JSON.stringify([m.competitionId||'',agendaSourceDate(m.date),String(m.court||'').trim().toLowerCase()]),list=groups.get(key)||[];list.push(m);groups.set(key,list);}
 for(const list of groups.values()){
  list.sort((a,b)=>agendaSourcePosition(a)-agendaSourcePosition(b));
  const timed=list.filter(m=>Number.isFinite(agendaSourceMinutes(m))&&agendaSourcePosition(m)>0),first=timed[0];let previous=null;
  for(const m of list){const pos=agendaSourcePosition(m),nearest=[...timed].sort((a,b)=>Math.abs(agendaSourcePosition(a)-pos)-Math.abs(agendaSourcePosition(b)-pos)||(agendaSourcePosition(a)>pos)-(agendaSourcePosition(b)>pos)||agendaSourcePosition(a)-agendaSourcePosition(b))[0];
   m.overallMatchNumber=pos||null;m.overallFromTime=first?agendaMinutesClock(agendaSourceMinutes(first)):'';m.overallFromMatchNumber=first?agendaSourcePosition(first):null;
   m.relativeAnchorMatchNumber=previous?agendaSourcePosition(previous):null;m.relativeFromTime=previous?agendaMinutesClock(agendaSourceMinutes(previous)):'';m.relativeMatchNumber=previous?pos-agendaSourcePosition(previous)+1:null;
   m.scheduleAnchorMatchNumber=nearest?agendaSourcePosition(nearest):null;m.scheduleAnchorTime=nearest?agendaMinutesClock(agendaSourceMinutes(nearest)):'';
   if(timed.includes(m))previous=m;
  }
 }
 return rows;
}
