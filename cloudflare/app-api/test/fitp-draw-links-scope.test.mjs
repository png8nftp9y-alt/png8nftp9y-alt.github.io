import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {selectFitpLinksScope} from '../lib/fitp-draw-links-scope.mjs';
const players=[{id:'one',membershipCard:'1111111111'},{id:'new-player',membershipCard:'2222222222'}];
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];
const make=(id,startDate,endDate,cards=players.map(p=>p.membershipCard))=>({competitionId:id,aliases:[],cards,startDate,endDate});
const rows=[make(ids[0],'2026-12-01','2026-12-13'),make(ids[1],'2026-12-12','2026-12-14'),make(ids[2],'2026-12-15','2026-12-20'),make(ids[3],'2025-11-01','2025-12-17')],now=new Date('2026-12-14T12:00:00Z');
test('ordinary mode includes only ongoing tournaments, even after a new observed player is added',()=>{
 const selected=selectFitpLinksScope(rows,players,{now});assert.deepEqual(selected.map(t=>t.competitionId),[ids[1]]);assert.deepEqual(selected[0].cards,players.map(p=>p.membershipCard));
 assert.equal(selectFitpLinksScope([make(ids[0],'','')],players,{now}).length,0);
});
test('targeted history finds the new observed players past tournaments without scanning unrelated players or ongoing/future events',()=>{
 const selected=selectFitpLinksScope(rows,players,{mode:'history',playerIds:'new-player',now});assert.deepEqual(selected.map(t=>t.competitionId),[ids[0]]);assert.deepEqual(selected[0].cards,['2222222222']);assert.equal(rows[0].cards.length,2);
});
test('historical tournament selector uses exact native ID or explicit alias and intersects a player selector',()=>{
 const alias='55555555-5555-4555-8555-555555555555',target={...rows[0],aliases:[alias]};
 const selected=selectFitpLinksScope([target],players,{mode:'history',competitionIds:alias.toLowerCase(),playerIds:'new-player',now});assert.equal(selected.length,1);assert.deepEqual(selected[0].cards,['2222222222']);
});
test('history requires an explicit observed scope; no broad or unknown selection can silently succeed',()=>{
 for(const options of [{mode:'history'},{mode:'other'},{mode:'history',playerIds:'unknown'},{mode:'history',competitionIds:'wrong'},{mode:'history',competitionIds:'99999999-9999-4999-8999-999999999999'},{mode:'ongoing',playerIds:'one'}])assert.throws(()=>selectFitpLinksScope(rows,players,{...options,now}));
});
test('the existing workflow explicitly runs ongoing links and history has only a manual scoped entrypoint and shares the writer lock',()=>{
 const root=new URL('../../../',import.meta.url),read=p=>fs.readFileSync(new URL(p,root),'utf8');
 const live=read('.github/workflows/courtwatch-v3-fitp-entries.yml'),history=read('.github/workflows/courtwatch-fitp-links-history.yml'),cli=read('cloudflare/app-api/scripts/publish-fitp-draw-links-lite.mjs');
 assert.match(live,/FITP_LINKS_MODE: ongoing/);assert.doesNotMatch(live,/FITP_LINKS_MODE: history/);
 assert.match(history,/workflow_dispatch:/);assert.doesNotMatch(history,/^  (schedule|push|workflow_run):/m);assert.match(history,/FITP_LINKS_MODE: history/);
 assert.match(history,/FITP_LINKS_PLAYER_IDS: \$\{\{ inputs.player_ids \}\}/);assert.match(history,/FITP_LINKS_COMPETITION_IDS: \$\{\{ inputs.competition_ids \}\}/);
 assert.match(history,/Require an explicit observed scope/);assert.match(history,/group: court-watch-v3-fitp-player-entries/);assert.match(live,/group: court-watch-v3-fitp-player-entries/);
 assert.match(cli,/selectFitpLinksScope\(allTargets,players/);assert.match(cli,/FITP_LINKS_MODE\|\|'ongoing'/);
});
