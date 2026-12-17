import {readItfDrawText} from './itf-draw-document-reader.mjs';
import {officialItfPlayerId} from './itf-oop.mjs';
const native=p=>officialItfPlayerId(p)||(/^800\d{6}$/.test(String(p.id||''))?String(p.id):'');
const entry=v=>{const s=String(v||'').toUpperCase().replace(/[^A-Z]/g,'');return ({Q:'Q',QUALIFIER:'Q',QUALIFIED:'Q',WC:'WC',WILDCARD:'WC',LL:'LL',LUCKYLOSER:'LL'})[s]||'';};
const seed=v=>/^\d{1,2}$/.test(String(v||''))&&Number(v)>0?Number(v):null;
const cache=new Map();
function eventPrefix(m){const text=String(m.event||m.draw||''),sex=/^B(?:OY|[-SD])/i.test(text)?'B':/^G(?:IRL|[-SD])/i.test(text)?'G':'',kind=m.matchType==='doubles'||/double|doppio|^[BG]-D-/i.test(text)?'D':'S',phase=String(m.eventClassificationCode||'').toUpperCase()||(/qualif|^[BG]-[SD]-Q-/i.test(text)?'Q':/^[BG]-[SD]-M-/i.test(text)?'M':'');return sex&&phase?`${sex}-${kind}-${phase}`:'';}
export async function enrichItfOopDrawLabels(db,archive,matches){
 const selected=matches.filter(m=>m.source==='itf_oop'),groups=new Map();
 for(const m of selected){const id=String(m.competitionId||'').toUpperCase(),list=groups.get(id)||[];list.push(m);groups.set(id,list);}
 const headers=new Map(),unavailable=new Set(),ids=[...groups.keys()];
 // Exact indexed competition seeks, at most 40 bind parameters per request.
 for(let offset=0;offset<ids.length;offset+=40){const batch=ids.slice(offset,offset+40);
  try{const where=batch.length===1?'competition_id=?':'competition_id IN ('+batch.map(()=>'?').join(',')+')',versions=(await db.prepare('SELECT draw_key,content_sha256,competition_id,event,chunk_count,content_bytes FROM itf_draw_documents WHERE '+where+' ORDER BY event,observed_at DESC,content_sha256 DESC').bind(...batch).all()).results||[];
   for(const v of versions){const key=String(v.competition_id||'').toUpperCase(),list=headers.get(key)||[];list.push(v);headers.set(key,list);}
  }catch(error){for(const id of batch)unavailable.add(id);if(!/no such table/i.test(error.message))console.error('itf_oop_labels_read_failed',error);}
 }
 for(const [competitionId,rows]of groups){
  if(unavailable.has(competitionId)){for(const m of rows)m.itfDrawLabelsStatus='unavailable';continue;}
  const versions=headers.get(competitionId)||[];
  const done=new Set();
  for(const version of versions){if(done.has(version.event))continue;done.add(version.event);const wanted=rows.filter(m=>eventPrefix(m)&&String(version.event).startsWith(eventPrefix(m)+'-'));if(!wanted.length)continue;
   const key=version.draw_key+'|'+version.content_sha256;let labels=cache.get(key);
   try{if(!labels){const doc=JSON.parse(await readItfDrawText(db,version,{archive}));if(doc.error||doc.failureType||String(doc.competitionId).toUpperCase()!==competitionId||doc.event!==version.event)continue;labels=new Map();
    for(const match of doc.matches||[])for(const team of match.teams||[])for(const p of team.players||[]){if(!p)continue;const id=native(p);if(!id)continue;const value={seed:seed(team.seeding??p.seeding??p.seed),entryType:entry(team.entryStatus||p.entryStatus||p.entryType)},previous=labels.get(id);if(previous&&(previous.seed&&value.seed&&previous.seed!==value.seed||previous.entryType&&value.entryType&&previous.entryType!==value.entryType)){labels.set(id,{conflict:true});continue;}if(previous?.conflict)continue;labels.set(id,{seed:value.seed||previous?.seed||null,entryType:value.entryType||previous?.entryType||''});}
    cache.set(key,labels);while(cache.size>12)cache.delete(cache.keys().next().value);
   }}catch(error){for(const m of wanted)m.itfDrawLabelsStatus='unavailable';console.error('itf_oop_labels_document_failed',{competitionId,event:version.event,reason:error.message});continue;}
   for(const m of wanted){const own=labels.get(m.playerItfProfileId);if(own&&!own.conflict){m.playerSeed=seed(m.playerSeed)||own.seed;m.playerEntryType=entry(m.playerEntryType)||own.entryType;}
    for(const role of ['partner','opponent']){const ids=m[role+'ItfProfileIds']||m[role+'SourceIds']||[];m[role+'Seeds']=ids.map((id,i)=>seed(m[role+'Seeds']?.[i])||(!labels.get(id)?.conflict?labels.get(id)?.seed:null)||null);m[role+'EntryTypes']=ids.map((id,i)=>entry(m[role+'EntryTypes']?.[i])||(!labels.get(id)?.conflict?labels.get(id)?.entryType:'')||'');}
    m.itfDrawLabelsStatus='verified_draw';m.itfDrawLabelsEvent=version.event;
   }
  }
 }
 return matches;
}
