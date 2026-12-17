import fs from 'node:fs/promises';
import {partitionGlobalItfCalendar} from './itf-global-calendar-partitions.mjs';
import {FROM,TODAY,HORIZON_DAYS,REGIONS,regionFor,addDays,iso,writeJson} from './itf-common.mjs';
const region=process.env.ITF_REGION_SHARD;
const doc=JSON.parse(await fs.readFile('dist/v3/calendar-global/tournaments-global.json','utf8'));
const out=partitionGlobalItfCalendar(doc,{region,regionFor,regions:[...Object.keys(REGIONS),'other'],coverageFrom:FROM,coverageUntil:iso(addDays(new Date(TODAY+'T00:00:00Z'),HORIZON_DAYS))});
await writeJson(`dist/v3/shards/itf/tournaments-${region}.json`,out);
console.log(JSON.stringify({...out,tournaments:undefined},null,2));
