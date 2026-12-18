import {itfBye,itfWalkover} from '../../../src/v3/itf-match-display.mjs';
import {playerCircuitIdentities} from './player-circuit-profiles.mjs';
import {normalizePlayerName,playerNameKey} from './player-circuit-profiles.mjs';
const parse=value=>{try{return JSON.parse(value||'{}')}catch{return{}}};
export async function boundedRows(db,sql,values,extra=[]){
 const out=[];for(let i=0;i<values.length;i+=40){const batch=values.slice(i,i+40);try{out.push(...((await db.prepare(sql.replace('$MARKS',batch.map(()=>'?').join(','))).bind(...batch,...extra).all()).results||[]))}catch(e){if(!/no such table/i.test(e.message))throw e}}return out;
}
export async function otherCircuitOpponentHistory(db,{name,asOf,excludeMatchId='',identity}){
 const n=normalizePlayerName(name).toLowerCase(),variants=[...new Set([n,n.split(' ').reverse().join(' ')])];if(!n)return[];
 const linked=playerCircuitIdentities(identity||{}),native=linked.filter(p=>['fitp','itf'].includes(p.circuit));
 if(linked.length&&!native.length)return[];
 const condition=native.length?'(self.source_player_id IN ('+native.map(()=>'?').join(',')+') AND ('+native.map(()=>'(m.circuit=? AND self.source_player_id=?)').join(' OR ')+'))':`self.normalized_name IN (${variants.map(()=>'?').join(',')})`;
 const values=native.length?[...native.map(p=>p.profileId),...native.flatMap(p=>[p.circuit,p.profileId])]:variants;
 const sources=(await db.prepare(`SELECT m.tournament_id,MAX(COALESCE(t.end_date,t.start_date,m.played_date)) AS last_date FROM match_participants self CROSS JOIN matches m ON m.id=+self.match_id CROSS JOIN tournaments t ON t.id=m.tournament_id WHERE ${condition} AND m.circuit IN ('itf','fitp') AND m.played_date<=? AND m.id<>? AND COALESCE(json_extract(t.payload,'$.endDate'),json_extract(t.payload,'$.startDate'),m.played_date)<? GROUP BY m.tournament_id ORDER BY last_date DESC,m.tournament_id LIMIT 3`).bind(...values,asOf,excludeMatchId,asOf).all()).results||[];
 if(!sources.length)return[];const ids=sources.map(x=>x.tournament_id),rows=(await db.prepare(`SELECT DISTINCT m.id,m.circuit,m.tournament_id,m.played_date,m.payload,t.payload AS tournament_payload,t.source_tournament_id FROM match_participants self CROSS JOIN matches m ON m.id=+self.match_id CROSS JOIN tournaments t ON t.id=m.tournament_id WHERE ${condition} AND m.tournament_id IN (${ids.map(()=>'?').join(',')}) AND m.played_date<=? AND m.id<>? ORDER BY m.played_date,m.id`).bind(...values,...ids,asOf,excludeMatchId).all()).results||[],people=await boundedRows(db,'SELECT * FROM match_participants WHERE match_id IN ($MARKS)',rows.map(x=>x.id)),groups=new Map(),target=playerNameKey(name);
 for(const r of rows){const m=parse(r.payload),t=parse(r.tournament_payload),p=people.filter(x=>x.match_id===r.id),self=p.find(x=>native.length?native.some(n=>n.circuit===r.circuit&&n.profileId.toLowerCase()===String(x.source_player_id).toLowerCase()):playerNameKey(x.display_name)===target),decorate=x=>({name:x.display_name,nationality:x.nationality||'',profileId:x.source_player_id||''}),raw=String(m.score||m.result||''),score=self?.team_index===1?raw.split(/\s+/).map(set=>set.replace(/^(\d+(?:\(\d+\))?)-(\d+(?:\(\d+\))?)$/,'$2-$1')).join(' '):raw;
  const group=groups.get(r.tournament_id)||{id:r.tournament_id,circuit:r.circuit,competitionId:t.competitionId||r.source_tournament_id||m.competitionId,name:t.tournamentName||t.name||m.tournamentName||'Torneo',location:t.location||m.location||'',startDate:t.startDate||r.played_date,endDate:t.endDate||r.played_date,surface:t.surface||m.surface||'',matches:[]};
  if(r.circuit==='itf'&&itfBye(m))continue;
  const winningTeams=new Set(p.filter(x=>Number(x.is_winner)===1).map(x=>x.team_index));
  group.matches.push({matchId:r.id,circuit:r.circuit,walkover:itfWalkover(m),eventClassificationCode:m.eventClassificationCode,roundNumber:m.roundNumber,date:r.played_date,event:m.event||m.draw||'',round:m.round||m.roundName||'',drawUrl:m.drawUrl||'',score:itfWalkover(m)?'W/O':score,status:itfWalkover(m)||winningTeams.size===1?'completed':m.status||'',outcomeConfirmed:winningTeams.size===1,won:winningTeams.size===1&&self?winningTeams.has(self.team_index):undefined,partners:p.filter(x=>self&&x.team_index===self.team_index&&x!==self).map(decorate),opponents:p.filter(x=>self&&x.team_index!==self.team_index).map(decorate)});groups.set(r.tournament_id,group);
 }return [...groups.values()];
}
