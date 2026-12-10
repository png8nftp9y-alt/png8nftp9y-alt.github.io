import {openReadOnlyD1} from '../lib/read-only-d1-client.mjs';
// D1_READ_ONLY: guarded
import fs from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {legacyAcceptanceCandidate} from '../lib/legacy-acceptance-profile-migration.mjs';
import {normalizePlayerName} from '../lib/player-circuit-profiles.mjs';
import {unresolvedSources} from './repair-archived-player-profiles.mjs';
import {sqlString} from '../../../src/v3/itf-draw-document-d1.mjs';
import {addD1Metrics} from './sync-player-identities.mjs';
const config=JSON.parse(await fs.readFile('wrangler.generated.jsonc','utf8')),db=config.d1_databases.find(d=>d.binding==='DB').database_id,metrics={rowsRead:0,rowsWritten:0};
const {query}=await openReadOnlyD1({databaseId:db,onMetrics:results=>{for(const r of results){metrics.rowsRead+=Number(r.meta?.rows_read||0);metrics.rowsWritten+=Number(r.meta?.rows_written||0);}}});
const doc=JSON.parse(gunzipSync(await fs.readFile(process.env.TE_NATIVE_ACCEPTANCE_CACHE))),sources=(await unresolvedSources(query)).filter(r=>r.circuit==='tennis-europe'),reasons={},results=[];
for(const source of sources){const n=normalizePlayerName(source.display_name),variants=[n,n.toLowerCase(),n.split(' ').reverse().join(' '),n.split(' ').reverse().join(' ').toLowerCase()];const entries=await query("SELECT source_player_id,display_name,payload FROM opponent_entry_profiles WHERE circuit='tennis-europe' AND normalized_name IN ("+variants.map(sqlString).join(',')+') LIMIT 101');const diagnostic={};if(entries.length>100)diagnostic.reason='entry_limit_exceeded';else legacyAcceptanceCandidate(source,entries,doc,diagnostic);reasons[diagnostic.reason]=(reasons[diagnostic.reason]||0)+1;results.push({index:results.length,...diagnostic})}
console.log(JSON.stringify({status:'read_only_evidence_check',examined:sources.length,reasons,results,metrics}));
