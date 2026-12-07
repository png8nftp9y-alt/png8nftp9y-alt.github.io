import fs from 'node:fs/promises';
import {resolveRecoveryDate} from './tennis-europe-designation-recovery.mjs';
import {summarizeDesignations} from './tennis-europe-designation-reconciliation.mjs';
const read=async p=>JSON.parse(await fs.readFile(p,'utf8'));
const reports=[];
for(let shard=0;shard<16;shard++){try{reports.push(await read(`dist/v3/tennis-europe-designations/shard-${shard}.json`));}catch{/* Missing shards remain explicit in the final report. */}}
const [catalog,map]=await Promise.all([read('history/tennis_europe_tournament_catalog.json'),read('dist/v3/source_tennis_europe_tournaments_sharded.json')]);
const today=resolveRecoveryDate(process.env.TE_LABEL_TARGET_DATE||'');
const report={...summarizeDesignations({catalog:catalog.tournaments,map,reports,today}),targetDate:today};
await fs.mkdir('dist/v3/tennis-europe-designations',{recursive:true});
await fs.writeFile('dist/v3/tennis-europe-designations/completeness.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({...report,failed:undefined,missing:undefined,stale:undefined,awaitingPublication:undefined},null,2));
if(report.status!=='verified_published_sources')process.exitCode=2;
