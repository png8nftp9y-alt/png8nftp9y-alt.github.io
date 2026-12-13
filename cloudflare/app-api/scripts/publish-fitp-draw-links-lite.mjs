import {loadFitpDrawLinks} from '../lib/fitp-draw-links.mjs';
import {pacedFitpFetch} from '../lib/fitp-paced-fetch.mjs';
import {publishFitpLinksLite} from '../lib/fitp-draw-links-lite-producer.mjs';
// D1_READ_ONLY: guarded. Existing FITP participant cache is read transiently; only links persist.
import fs from 'node:fs/promises';import {gunzipSync} from 'node:zlib';
import {openReadOnlyD1} from '../lib/read-only-d1-client.mjs';import {privateR2Client} from '../lib/private-r2-client.mjs';
import {selectedFitpLinksPlayers,fitpLinksTargets,runFitpLinksLite} from '../lib/fitp-draw-links-lite-producer.mjs';
const metrics={queries:0,rowsRead:0,rowsWritten:0},client=await openReadOnlyD1({onMetrics:results=>{for(const r of results){if(r.meta?.rows_written!==0)throw Error('fitp_links_unexpected_d1_write');metrics.queries++;metrics.rowsRead+=r.meta?.rows_read||0;}}});
const players=await selectedFitpLinksPlayers(client),cache=JSON.parse(gunzipSync(await fs.readFile(new URL('../../../history/fitp_participant_cache.json.gz',import.meta.url)),{maxOutputLength:1024*1024*1024}).toString('utf8'));
const transport={},fetcher=pacedFitpFetch(globalThis.fetch,{pauseMs:5000,cooldownMs:60000,metrics:transport,onResponse:row=>console.log('FITP_LINKS_RESPONSE='+JSON.stringify(row))});
const targets=fitpLinksTargets(cache,players),report=await runFitpLinksLite({onProgress:row=>console.log('FITP_LINKS_TOURNAMENT='+JSON.stringify(row)),concurrency:1,maxDurationMs:1200000,targets,players,archive:privateR2Client(),publish:(target,selected,archive)=>publishFitpLinksLite(target,selected,archive,{fetcher,load:(id,transport,options)=>loadFitpDrawLinks(id,transport,{...options,participantConcurrency:1,participantBudgetMs:600000,request:(url,buildInit)=>transport(url,buildInit)})})});
console.log('FITP_LINKS_LITE='+JSON.stringify({...report,selectedPlayers:players.length,metrics,transport}));
if(report.failed||report.incomplete)process.exitCode=1;
