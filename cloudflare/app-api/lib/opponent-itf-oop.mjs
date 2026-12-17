import {readItfOop,mergeItfOopMatches} from './itf-oop.mjs';
import {playerCircuitIdentities} from './player-circuit-profiles.mjs';
export async function opponentItfOopHistory(archive,person,existing=[],excludeMatchId=''){
 const native=playerCircuitIdentities(person).find(p=>p.circuit==='itf')?.profileId;if(!native)return existing;
 const owner={...person,id:person.id||person.canonicalId||'itf:'+native},oop=await readItfOop(archive,[owner],()=>native),map=new Map();
 for(const t of existing){const key=(t.circuit||'tennis-europe')+'|'+String(t.competitionId||'').toUpperCase(),previous=map.get(key);map.set(key,previous?{...previous,...t,matches:mergeItfOopMatches(previous.matches||[],t.matches||[])}:{...t});}
 for(const t of oop.tournaments){const key='itf|'+t.competitionId,previous=map.get(key)||{};const incoming=oop.matches.filter(m=>m.competitionId===t.competitionId&&(!excludeMatchId||![m.id,m.matchId,m.sourceMatchId].includes(excludeMatchId)));const matches=mergeItfOopMatches((previous.matches||[]).map(m=>({...m,circuit:m.circuit||previous.circuit||'itf',playerId:m.playerId||owner.id,competitionId:m.competitionId||t.competitionId})),incoming);map.set(key,{...t,...previous,circuit:'itf',matches,historyMatchCount:matches.length,historyEvidence:'acquired_itf_oop'});}
 return [...map.values()];
}
