import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
const context=vm.createContext({circuit:m=>m.circuit||'tennis-europe'});
vm.runInContext(source.slice(source.indexOf('function agendaKey('),source.indexOf('function clearDemographicFilters(')),context);
Object.assign(context,{agendaCourtMatchNumber:m=>m.courtMatchNumber||0,matchMeta:m=>({isDouble:m.matchType==='doubles'}),agendaTeamNames:m=>[m.playerName,m.partner,m.opponent].filter(Boolean).sort()});
vm.runInContext(source.slice(source.indexOf('function sameAgendaMatch('),source.indexOf('function agendaMatchRows(')),context);
vm.runInContext(source.slice(source.indexOf('function calendarCacheSnapshot('),source.indexOf('function openProjectionDatabase(')),context);
test('Palumbo OOP survives the shared loader used by Agenda, player and tournament views',()=>{
 const row={id:'match_itf_oop_1183810181',matchId:'match_itf_oop_1183810181',sourceMatchId:'1183810181',source:'itf_oop',circuit:'itf',playerId:'evan-palumbo',competitionId:'J-J30-NCA-2026-005',date:'2026-12-16',opponent:'Caiden Lin',score:'',time:'09:00'};
 const rows=context.mergeKnownMatches([],[row]);assert.equal(rows.length,1);assert.equal(rows[0].sourceMatchId,'1183810181');
 const update={...row,time:'11:00',court:'Court 3',score:'6-2 6-3',outcomeConfirmed:true,won:true};
 const changed=context.mergeKnownMatches(rows,[update]);assert.equal(changed.length,1);assert.equal(changed[0].time,'11:00');assert.equal(changed[0].score,'6-2 6-3');
 assert.equal(changed.filter(m=>m.playerId==='evan-palumbo').length,1);assert.equal(changed.filter(m=>m.competitionId==='J-J30-NCA-2026-005').length,1);assert.equal(context.mergeAgenda([],changed).length,1);
 const normalized=context.normalizeMatchProjection({matches:changed,agenda:changed,results:changed});assert.equal(normalized.matches.length,1);assert.equal(normalized.agenda.length,1);assert.equal(normalized.results.length,1);
 const cached=context.calendarCacheSnapshot(normalized,1);assert.equal(cached.matches.length,1);const restored=context.normalizeMatchProjection(cached);assert.equal(restored.matches.length,1);assert.equal(restored.agenda.length,1);
});
test('unrelated FITP/raw undated ITF matches retain the established loader behavior',()=>{
 assert.equal(context.mergeKnownMatches([{id:'draw',circuit:'itf'},{id:'fitp',circuit:'fitp'},{id:'te',circuit:'tennis-europe'}]).length,1);
});
