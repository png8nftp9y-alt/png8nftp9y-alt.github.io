export const conditionsKey='fitp/conditions-v1/index.json';
export function eventKey(raw){
 const s=String(raw||'').toUpperCase().replace(/\s+/g,' ').trim();
 const short=s.match(/^(SM|SF|DM|DF|DX)\s*U?(O?\d{1,2})?$/);
 if(short)return short[1]+(short[2]||'');
 const parts=s.match(/^(SINGOLARE|DOPPIO) (MASCHILE|FEMMINILE|MISTO)\b/);
 if(!parts)return '';
 const age=s.match(/\b(UNDER|OVER|U)\s*(\d{1,2})\b/);
 return parts[1][0]+(parts[2]==='MISTO'?'X':parts[2][0])+(age?(age[1]==='OVER'?'O':'')+age[2]:'');
}
export function parseRules(text){
 const labels=new Set(),byEvent={},missing=new Set();
 const str=text.replace(/[’‘]/g,"'").replace(/[–—]/g,'-');
 const indoor=/\bcamp[oi]\s+(?:al coperto|all'aperto\s*\/\s*al coperto)/i.test(str);
 const outdoor=/\bcamp[oi]\s+(?:al coperto\s*\/\s*)?all'aperto/i.test(str);
 const environment=[indoor&&'INDOOR',outdoor&&'OUTDOOR'].filter(Boolean).join(' / ');
 let pos=-1,lines=[],seen=0,unread=0;
 function commit(){
  if(!lines.length)return;
  seen++;
  const event=eventKey(lines.map(l=>l.trim().split(/\s{2,}/)[0]).join(' ').replace(/^Tabellone Finale\s+/i,''));
  const tail=lines.map(l=>l.slice(Math.max(0,pos-3)).trim()).join(' ').replace(/\s+/g,' ').toUpperCase();
  const match=tail.match(/\b(TERRA\s+(?:ROSSA|VERDE|BATTUTA|SINTETICA)|ERBA\s+(?:SINTETICA|NATURALE)|SINTETICO|CEMENTO|RESINA|ASFALTO|ERBA|CARPET|MOQUETTE|PLAY[- ]?IT|GREEN SET|HARD)\b/);
  lines=[];
  if(!match){unread++;missing.add(event);return;}
  const value=match[1];
  labels.add(value);
  if(event){
   if(byEvent[event]&&byEvent[event]!==value)missing.add(event);
   byEvent[event]=value;
  }
 }
 for(const line of str.split(/\r?\n/)){
  if(/Gara.*Campi.*Superficie/i.test(line)){commit();pos=line.search(/Superficie/i);continue;}
  if(pos<0)continue;
  if(/^\s*(?:Criterio|Gli incontri|Il torneo|\d{1,2}\)|Note:)/i.test(line)){commit();pos=-1;continue;}
  if(/^\s*(?:Tabellone Finale\s+)?(?:Singolare|Doppio)\b/i.test(line)){commit();lines.push(line);}
  else if(lines.length&&line.trim()&&lines.length<5)lines.push(line);
 }
 commit();
 for(const k of missing)delete byEvent[k];
 return {surface:[...labels].sort((a,b)=>Number(b.startsWith('TERRA'))-Number(a.startsWith('TERRA'))).join(' / '),byEvent,environment,seen,unread};
}
const cache=new WeakMap();
export async function attachFitpConditions(bucket,...groups){
 if(!bucket?.get||!groups.some(rows=>rows.some(t=>t.circuit==='fitp')))return;
 try{
  let saved=cache.get(bucket);
  if(!saved||saved.until<Date.now()){
   const pending=Promise.resolve(bucket.get(conditionsKey)).then(r=>r?.json());
   saved={pending,until:Date.now()+120000};cache.set(bucket,saved);
  }
  const index=await saved.pending;
  if(!index)return;
  for(const rows of groups)for(const t of rows){
   if(t.circuit!=='fitp'||t.manualEvent)continue;
   const rule=[t.sourceCompetitionId,t.competitionId,t.sourceTournamentId].map(x=>index[String(x||'').toUpperCase()]).find(Boolean);
   if(!rule)continue;
   const key=[t.categoryCode,t.event,t.draw,t.category].map(eventKey).sort((a,b)=>b.length-a.length)[0];
   const surface=rule.byEvent?.[key]||(!rule.unread?rule.surface:'');
   if(surface)t.surface=surface;
   if(rule.environment)t.fitpEnvironment=rule.environment;
   if(rule.surface)t.fitpConditions={surface:rule.unread?'':rule.surface,byEvent:rule.byEvent};
  }
 }catch{cache.delete(bucket);console.warn('fitp_conditions_unavailable');}
}
