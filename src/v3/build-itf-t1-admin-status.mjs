import {applySystemCoverage} from './itf-system-coverage.mjs';
import {withCurrentCoverageCatalog} from './itf-incremental-coverage.mjs';
import {TODAY,readJson,writeJson} from './itf-common.mjs';
import {t1Candidates} from './itf-t1-candidates.mjs';
import {AUDIT_CRITERION} from './itf-audit-acquisition-policy.mjs';
import {buildCoverageQueuePlan,coverageDiagnostic} from './itf-coverage-queue-plan.mjs';

const catalog=await readJson('dist/v3/source_itf_tournaments.json',{tournaments:[]});
const state=await readJson('history/itf_draw_target_db.json',{tournaments:{}});
const strictAudit=await withCurrentCoverageCatalog(process.env.ITF_AUDIT_STATE_FILE?await readJson(process.env.ITF_AUDIT_STATE_FILE,{tournaments:[]}):{tournaments:[]});
if(strictAudit.criterion===AUDIT_CRITERION){
 const baseline=await readJson('src/v3/itf-audit-baseline-20261001.json',null);
 const plan=buildCoverageQueuePlan(strictAudit,baseline,TODAY);
 const queue=coverageDiagnostic(plan);
 await writeJson('dist/v3/itf_t1_queue_status.json',queue);
 const diagnostic=await readJson('dist/v3/itf_system_diagnostics.json',null);
 if(diagnostic)await writeJson('dist/v3/itf_system_diagnostics.json',applySystemCoverage(diagnostic,queue,TODAY));
 console.log('ITF_T1_QUEUE_STATUS='+JSON.stringify(plan.summary));
 process.exit(0);
}
const windowEnd=new Date(Date.parse(TODAY+'T00:00:00Z')+3*864e5).toISOString().slice(0,10);
const details=t=>{const id=String(t.competitionId||'').toUpperCase(),row=state.tournaments?.[id]||{},inventory=row.eventInventory||[],cache=row.eventCache||{},missing=inventory.filter(item=>{const saved=cache[item.event]||{};return !saved.populated&&! saved.terminalAlternative&&saved.resolution!=='declared_but_unused'}).length;return{competitionId:id,tournamentName:t.tournamentName||row.tournamentName||'',startDate:t.startDate||row.startDate||'',endDate:t.endDate||row.endDate||'',status:row.decision||'unprocessed',knownDraws:inventory.length,acquiredDraws:Object.values(cache).filter(item=>item?.populated).length,missingDraws:inventory.length?missing:null,checkedAt:row.checkedAt||null}};
strictAudit.tournaments=(strictAudit.tournaments||[]).filter(t=>t.competitionId!=='J-J60-BEL-2026-004');
const legacyOrdinary=t1Candidates((catalog.tournaments||[]).filter(t=>t.competitionId!=='J-J60-BEL-2026-004'),state.tournaments||{},TODAY,windowEnd,[]).filter(t=>!(state.tournaments?.[t.competitionId]?.decision==='pending'&&t.endDate<TODAY)).map(details);
const strictDetails=(t,status)=>({competitionId:t.competitionId,tournamentName:t.tournamentName,startDate:t.startDate,endDate:t.endDate,status,knownDraws:t.declaredDraws,acquiredDraws:t.acquiredDraws,missingDraws:t.missingDraws,missingEvents:t.missingEvents||[],checkedAt:t.reconciledAt||strictAudit.reconciledAt||strictAudit.generatedAt||null});
const strictOrdinary=(strictAudit.tournaments||[]).filter(t=>t.classification==='missing_draws'&&t.endDate>=TODAY&&t.startDate<=windowEnd).map(t=>strictDetails(t,'missing'));
const strictExtraordinary=(strictAudit.tournaments||[]).filter(t=>t.classification==='missing_draws'&&t.endDate<TODAY).map(t=>strictDetails(t,'missing'));
const ordinary=strictAudit.tournaments?.length?strictOrdinary:legacyOrdinary,urgentUnverifiable=(strictAudit.tournaments||[]).filter(t=>t.classification==='unverifiable'&&t.endDate>=TODAY&&t.startDate<=windowEnd),concludedUnverifiable=(strictAudit.tournaments||[]).filter(t=>t.classification==='unverifiable'&&t.endDate<TODAY);
const reasonTotals=rows=>Object.fromEntries([...Map.groupBy(rows.flatMap(row=>row.missingEvents||[]),item=>item.reasonCode)].map(([key,items])=>[key,items.length]));
const extraordinary=strictAudit.tournaments?.length?strictExtraordinary:[];
const doc={version:4,generatedAt:new Date().toISOString(),today:TODAY,windowEnd,criterion:'preso solo con tutte le righe occupate da giocatore/coppia o BYE; ogni riga vuota e mancante',ordinary:{tournaments:ordinary,total:ordinary.length,missingDraws:ordinary.reduce((sum,row)=>sum+Number(row.missingDraws||0),0),acquiredDraws:ordinary.reduce((sum,row)=>sum+Number(row.acquiredDraws||0),0),missingByReason:reasonTotals(ordinary),byStatus:Object.fromEntries([...Map.groupBy(ordinary,row=>row.status)].map(([key,rows])=>[key,rows.length]))},audit:{urgentUnverifiable:urgentUnverifiable.length,concludedUnverifiable:concludedUnverifiable.length,actionableUnverifiable:urgentUnverifiable.length+concludedUnverifiable.length},extraordinary:{tournaments:extraordinary,total:extraordinary.length,missingDraws:extraordinary.reduce((sum,row)=>sum+Number(row.missingDraws||0),0),acquiredDraws:extraordinary.reduce((sum,row)=>sum+Number(row.acquiredDraws||0),0),missingByReason:reasonTotals(extraordinary)}};
await writeJson('dist/v3/itf_t1_queue_status.json',doc);
console.log('ITF_T1_QUEUE_STATUS='+JSON.stringify(doc));
