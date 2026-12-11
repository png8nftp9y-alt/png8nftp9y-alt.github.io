import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {applyLiveDesignations} from './tennis-europe-oop-live-designations.mjs';
import {isExcludedTeam} from './tennis-europe-designation-archive.mjs';
const PREFIX='tennis-europe/oop-designations/v2';
const hash=b=>createHash('sha256').update(b).digest('hex');
const norm=v=>String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]+/g,' ').trim().toLowerCase();
const iso=v=>String(v||'').replaceAll('-','');
async function batches(items,fn){const out=[];for(let i=0;i<items.length;i+=4)out.push(...await Promise.all(items.slice(i,i+4).map(fn)));return out;}
export async function hydrateAgendaDesignationArchive({historical,live,registry,read,write}){
 const names=new Set((registry.players||[]).filter(p=>(p.circuits||[]).some(c=>norm(c)==='tennis europe')).map(p=>norm(p.name)));
 const liveIds=new Set((live.matches||[]).map(m=>m.id)),teams=new Set((historical.tournaments||[]).filter(isExcludedTeam).map(t=>t.competitionId.toUpperCase()));
 const matches=(historical.matches||[]).filter(m=>!liveIds.has(m.id)&&m.competitionId&&!teams.has(m.competitionId.toUpperCase())&&iso(m.date)>='20251218'&&(m.players||[]).some(p=>names.has(norm(p.name))));
 const ids=[...new Set(matches.map(m=>m.competitionId.toUpperCase()))].sort();if(!ids.length)return {tournaments:0,matches:0};
 const indexes=await batches([...Array(16).keys()],async shard=>{const bytes=await read(`${PREFIX}/shards/${shard}.json`);if(!bytes)throw Error('historical_designation_index_missing');return JSON.parse(bytes);});
 const all=Object.assign({},...indexes.map(i=>i.tournaments||{}));
 const records=ids.map(id=>{const r=all[id]||Object.entries(all).find(([key])=>key.toUpperCase()===id)?.[1];if(!r||r.sourcePolicy!=='oop_only'||r.status!=='captured'||r.reconciliation?.status!=='verified'||!/^[a-f0-9]{64}$/.test(r.sha256||'')||r.key!==`${PREFIX}/objects/${id}/${r.sha256}.json.gz`)throw Error('historical_designation_record_unverified: '+id);return {id,key:r.key,sha256:r.sha256};});
 const signature=hash(JSON.stringify(records)),cacheKey=`${PREFIX}/app-labels/${signature}.json`;
 let cached=await read(cacheKey),compact;
 if(cached){const envelope=JSON.parse(cached);if(envelope.signature!==signature||hash(JSON.stringify(envelope.data))!==envelope.sha256)throw Error('historical_designation_cache_corrupt');compact=envelope.data;}
 else{
  compact=await batches(records,async r=>{const bytes=await read(r.key);if(!bytes||hash(bytes)!==r.sha256)throw Error('historical_designation_object_corrupt');const snapshot=JSON.parse(gunzipSync(bytes));if(snapshot.competitionId.toUpperCase()!==r.id||snapshot.sourcePolicy!=='oop_only'||snapshot.status!=='captured'||snapshot.reconciliation?.status!=='verified')throw Error('historical_designation_snapshot_unverified');return {competitionId:r.id,pages:snapshot.pages.map(p=>({cards:p.cards.map(c=>({date:c.date,drawId:c.drawId,event:c.event,round:c.round,sourceUrl:c.sourceUrl,sourceHash:c.sourceHash,players:c.players.map(({id,seed,entryType})=>({id,seed,entryType}))}))}))};});
  const body=Buffer.from(JSON.stringify({signature,sha256:hash(JSON.stringify(compact)),data:compact}));await write(cacheKey,body);const verified=await read(cacheKey);if(!verified||hash(verified)!==hash(body))throw Error('historical_designation_cache_readback_mismatch');
 }
 for(const snapshot of compact)applyLiveDesignations(matches.filter(m=>m.competitionId.toUpperCase()===snapshot.competitionId).map(m=>({...m,date:iso(m.date)})),snapshot);
 const matched=matches.filter(m=>(m.players||[]).some(p=>p.designationEvidence?.sourcePolicy==='oop_only'));
 const people=matched.flatMap(m=>m.players||[]);
 return {tournaments:ids.length,matches:matches.length,matchedMatches:matched.length,unmatchedMatches:matches.length-matched.length,seededParticipants:people.filter(p=>p.seed).length,Q:people.filter(p=>p.entryType==='Q').length,LL:people.filter(p=>p.entryType==='LL').length,WC:people.filter(p=>p.entryType==='WC').length,sourcePolicy:'oop_only',cacheKey};
}
