// Preserve an explicit clock even when the official label includes relative text.
export function oopSchedule(label){
 const text=String(label||''),clocks=[...text.matchAll(/\b(\d{1,2})[:.](\d{2})(?:\s*([AP])\.?M\.?)?/gi)];
 const times=clocks.map(m=>{let h=Number(m[1]),minutes=Number(m[2]);if(minutes>59||h>23||m[3]&&(h<1||h>12))throw Error('itf_oop_invalid_time');if(m[3])h=h%12+(m[3].toUpperCase()==='P'?12:0);return String(h).padStart(2,'0')+':'+m[2];});
 if(new Set(times).size>1)throw Error('itf_oop_ambiguous_time');
 return {time:times[0]||'',scheduleLabel:text,notBefore:/\bnot\s+before\b/i.test(text),followedBy:/\bfollowed\s+by\b/i.test(text),afterRest:/\bafter\s+(?:suitable\s+)?rest\b/i.test(text)};
}
const positive=v=>Number.isInteger(Number(v))&&Number(v)>0?Number(v):null;
// Use the full official court list, before projection to monitored players.
// A repeated/missing source number is kept as evidence; list order supplies the
// court position rather than numbering only the visible monitored matches.
export function annotateOopCourtSchedule(rows){
 const groups=new Map();
 for(const row of rows){const key=JSON.stringify([row.date,String(row.court||'').trim().toLowerCase()]),list=groups.get(key)||[];list.push(row);groups.set(key,list);}
 for(const list of groups.values()){
  const numbers=list.map(r=>positive(r.sourceCourtMatchNumber??r.courtMatchNumber)),native=numbers.every(Boolean)&&new Set(numbers).size===numbers.length;
  list.forEach((row,i)=>{row.courtMatchNumber=native?numbers[i]:i+1;row.courtMatchNumberSource=native?'official_match_number':'official_oop_court_sequence';});
  list.sort((a,b)=>a.courtMatchNumber-b.courtMatchNumber);
  const first=list.find(r=>r.time);let anchor=null;
  for(const row of list){
   row.overallMatchNumber=row.courtMatchNumber;row.overallFromTime=first?.time||'';row.overallFromMatchNumber=first?.courtMatchNumber||null;
   row.relativeFromTime=anchor?.time||'';row.relativeAnchorMatchNumber=anchor?.courtMatchNumber||null;
   row.relativeMatchNumber=anchor?row.courtMatchNumber-anchor.courtMatchNumber+1:null;
   if(row.time)anchor=row;
  }
 }
 return rows;
}
