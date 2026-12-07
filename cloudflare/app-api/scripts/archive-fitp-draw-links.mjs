// Private R2 publication only. No D1 writes or player-specific allowlist.
import fs from 'node:fs/promises';
import {privateR2Client} from '../lib/private-r2-client.mjs';
import {runFitpDrawArchive} from '../lib/fitp-draw-archive-publish.mjs';
const tournaments=[];
for(const path of ['history/fitp_tournament_archive.json','dist/v3/source_fitp_tournaments.json']){
 const doc=JSON.parse(await fs.readFile(new URL('../../../'+path,import.meta.url),'utf8'));
 if(!Array.isArray(doc.tournaments))throw Error('fitp_draw_archive_catalogue_invalid');
 tournaments.push(...doc.tournaments);
}
const report=await runFitpDrawArchive({tournaments,archive:privateR2Client()});
console.log('FITP_DRAW_ARCHIVE='+JSON.stringify(report));
if(report.failed||report.incomplete)process.exitCode=1;
