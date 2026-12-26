import {readJson,writeJson} from './itf-common.mjs';
import {applySystemCoverage} from './itf-system-coverage.mjs';
import {extraordinaryLane} from './itf-coverage-queue-plan.mjs';
const old='J-J60-BEL-2026-004',file='dist/v3/itf_t1_queue_status.json',system='dist/v3/itf_system_diagnostics.json';
const q=await readJson(file),d=await readJson(system),c=q.coverage,a=q.audit;
applySystemCoverage(d,q,q.today);
for(const key of ['ordinary','waiting','extraordinary']){
 const group=q[key],row=group.tournaments.find(t=>t.competitionId===old);
 if(!row)continue;
 if(!row.needsInventory||row.acquiredDraws||row.missingDraws||row.missingEvents.length)throw Error('Unexpected Arlon evidence');
 group.tournaments=group.tournaments.filter(t=>t!==row);
 group.total--;
 if(--group.byStatus[row.status]===0)delete group.byStatus[row.status];
 const lane=c[key==='extraordinary'?(extraordinaryLane(old)==='a'?'extraordinaryA':'extraordinaryB'):key];
 lane.total--;lane.inventoryRequired--;c.catalogChecked--;c.unverifiable--;
 if(key==='waiting'){c.futureUnverifiable--;a.futureUnverifiable--;}
 else{c.actionableUnverifiable--;a.actionableUnverifiable--;a[key==='ordinary'?'urgentUnverifiable':'concludedUnverifiable']--;}
 q.readyForT1=!a.actionableUnverifiable&&!a.blocked;
}
const next=applySystemCoverage(d,q,q.today);
if(JSON.stringify([q,next]).includes(old))throw Error('Withdrawn ID remains');
await writeJson(file,q);await writeJson(system,next);
console.log('ARLON_ADMIN_OK',next.checks.tMinus1.technicalPendingCompetitionIds);
