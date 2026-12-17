import {matchCliHydrator} from '../lib/match-data-r2-cli.mjs';
import {syncIdentityReview} from '../lib/identity-review-queue.mjs';
import {cachedReadCheck,readCheckVersion} from '../lib/d1-read-check-cache.mjs';
import {includedPlayerIdSourceSql} from '../lib/player-id-audit-scope.mjs';
import {recoverProfileEvidence,validOfficialId,matchProfileCandidates} from '../lib/player-profile-evidence.mjs';
import {buildIncrementalSyncPlan} from '../lib/d1-incremental-sync.mjs';
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {buildIdentityMapping,identityMappingSql} from '../lib/player-identity-mapping.mjs';
import {playerNameKey,normalizePlayerName} from '../lib/player-circuit-profiles.mjs';
import {sqlString} from '../../../src/v3/itf-draw-document-d1.mjs';
// D1_WRITE_POLICY: incremental
// buildIncrementalSyncPlan is enforced by buildIdentityMapping; checkpoint follows writes.
const reviewedIdentityDecisions=JSON.parse(await fs.readFile(new URL('../data/identity-review-decisions-20261025.json',import.meta.url),'utf8')).groups;
const sources=[['observed_players','source_key'],['search_acquired_players','source_key'],['app_players','id'],['user_app_player_additions','courtwatch_id']];
const projection=table=>table==='app_players'||table==='user_app_player_additions'?`'courtwatch|'||${table==='app_players'?'id':'courtwatch_id'} AS source_key,'courtwatch' AS circuit,${table==='app_players'?'id':'courtwatch_id'} AS official_id,json_extract(payload,'$.name') AS display_name,UPPER(json_extract(payload,'$.name')) AS normalized_name,payload`:'source_key,circuit,official_id,display_name,normalized_name,payload';
async function write(query,statements){let batch=[],bytes=0;for(const sql of statements){const size=Buffer.byteLength(sql);if(size>90000)throw Error('identity_statement_too_large');if(batch.length&&(batch.length>=20||bytes+size>90000)){await query(batch.join('\n'));batch=[];bytes=0}batch.push(sql);bytes+=size}if(batch.length)await query(batch.join('\n'));}
async function allRows(query,table,key){const result=[];let after='';while(true){const batch=await query(`SELECT ${projection(table)},${key} AS scan_key FROM ${table} WHERE ${key}>${sqlString(after)} ORDER BY ${key} LIMIT 1000`);result.push(...batch);if(batch.length<1000)break;const next=batch.at(-1).scan_key;if(next<=after)throw Error('identity_scan_cursor_failed');after=next;}return result;}
async function byKeys(query,table,key,keys){const result=[];for(let i=0;i<keys.length;i+=40)result.push(...await query(`SELECT ${projection(table)} FROM ${table} WHERE ${key} IN (${keys.slice(i,i+40).map(sqlString).join(',')})`));return result;}
export async function recoverMissingProfiles(query,{evidenceVersion=2,limit=Infinity,archive}={}){
 const hydrate=matchCliHydrator(archive);
 let repaired=0,examined=0;
 for(const table of ['observed_players','search_acquired_players']){let after='';while(true){
  if(examined>=limit)return{examined,repaired,limited:true};const batchLimit=Math.min(100,limit-examined);const rows=await query(`SELECT s.source_key,s.circuit,s.official_id,s.display_name,s.normalized_name,s.payload,l.canonical_id,person.payload AS canonical_payload FROM player_circuit_identities l CROSS JOIN ${table} s ON s.source_key=l.source_key JOIN player_identity_people person ON person.canonical_id=l.canonical_id WHERE s.source_key>${sqlString(after)} AND l.profile_url='' AND ${includedPlayerIdSourceSql('s')} AND NOT EXISTS(SELECT 1 FROM player_profile_recovery_checked c WHERE c.source_table=${sqlString(table)} AND c.source_key=s.source_key AND c.source_payload=s.payload AND c.evidence_version=${Number(evidenceVersion)}) AND s.circuit IN ('fitp','tennis-europe','itf') ORDER BY s.source_key LIMIT ${batchLimit}`);if(!rows.length)break;after=rows.at(-1).source_key;examined+=rows.length;
  const people=[...new Set(rows.map(r=>r.canonical_id))],known=[];for(let i=0;i<people.length;i+=40)known.push(...await query(`SELECT circuit,official_id,display_name,nationality,profile_url,birth_year FROM player_circuit_identities WHERE canonical_id IN (${people.slice(i,i+40).map(sqlString).join(',')}) AND profile_url<>''`));
  const variants=[...new Set(rows.flatMap(r=>{const n=normalizePlayerName(r.display_name);return[n,n.toLowerCase(),n.split(' ').reverse().join(' '),n.split(' ').reverse().join(' ').toLowerCase()]}))],raw=[];
  for(let i=0;i<variants.length;i+=40){let cursorM='',cursorP='';while(true){const batch=await query(`SELECT p.match_id,p.participant_key,p.source_player_id,p.display_name,p.nationality,p.payload,m.payload AS match_payload,m.circuit FROM match_participants p JOIN matches m ON m.id=p.match_id WHERE p.normalized_name IN (${variants.slice(i,i+40).map(sqlString).join(',')}) AND (p.match_id>${sqlString(cursorM)} OR (p.match_id=${sqlString(cursorM)} AND p.participant_key>${sqlString(cursorP)})) ORDER BY p.match_id,p.participant_key LIMIT 1000`);raw.push(...batch);if(batch.length<1000)break;cursorM=batch.at(-1).match_id;cursorP=batch.at(-1).participant_key;}}
  const teNames=[...new Set(rows.filter(r=>r.circuit==='tennis-europe').map(r=>normalizePlayerName(r.display_name)))],ranked=[];
  for(let i=0;i<teNames.length;i+=40){const chunk=teNames.slice(i,i+40);const variants=[...new Set(chunk.flatMap(n=>[n,n.toLowerCase(),n.split(' ').reverse().join(' '),n.split(' ').reverse().join(' ').toLowerCase()]))];const names=variants.map(sqlString).join(',');ranked.push(...await query(`SELECT DISTINCT profile_id AS officialId,display_name AS name,nationality,'tennis-europe' AS circuit FROM tennis_europe_ranking_history WHERE normalized_name IN (${names})`));ranked.push(...await query(`SELECT profile_id AS officialId,normalized_name AS name,nationality,'tennis-europe' AS circuit FROM tennis_europe_player_aliases WHERE normalized_name IN (${names})`));}
  const hydrated=await hydrate(raw);
  const parse=p=>JSON.parse(p||'{}'),candidates=[...ranked,...hydrated.flatMap(r=>matchProfileCandidates(r.circuit,parse(r.match_payload))),...known.map(r=>({circuit:r.circuit,name:r.display_name,officialId:r.official_id,profileUrl:r.profile_url,nationality:r.nationality,birthYear:r.birth_year})),...hydrated.map(r=>({...parse(r.payload),circuit:r.circuit,name:r.display_name,source_player_id:r.source_player_id,nationality:r.nationality||parse(r.payload).nationality}))];
  const incoming=rows.map(r=>{const payload=parse(r.payload),evidence=recoverProfileEvidence(r.circuit,{...payload,nationality:payload.nationality||payload.country||parse(r.canonical_payload).nationality||'',name:r.display_name,officialId:r.official_id},candidates.filter(c=>c.circuit===r.circuit));return evidence?{...r,official_id:evidence.officialId,payload:JSON.stringify({...payload,...evidence})}:r;});
  const plan=buildIncrementalSyncPlan({current:rows,incoming,keyOf:r=>r.source_key,sourceComplete:true});const statements=plan.updates.map(({before,after:r})=>`UPDATE ${table} SET official_id=${sqlString(r.official_id)},payload=${sqlString(r.payload)} WHERE source_key=${sqlString(r.source_key)} AND payload=${sqlString(before.payload)} AND official_id=${sqlString(before.official_id)} AND (official_id IS NOT ${sqlString(r.official_id)} OR payload IS NOT ${sqlString(r.payload)});`);await write(query,statements);const verified=new Map();for(let i=0;i<incoming.length;i+=40){for(const r of await query(`SELECT source_key,official_id,payload FROM ${table} WHERE source_key IN (${incoming.slice(i,i+40).map(r=>sqlString(r.source_key)).join(',')})`))verified.set(r.source_key,r);}
  const applied=incoming.filter(r=>verified.get(r.source_key)?.payload===r.payload&&verified.get(r.source_key)?.official_id===r.official_id);const appliedKeys=new Set(applied.map(r=>r.source_key));repaired+=plan.updates.filter(u=>appliedKeys.has(u.after.source_key)).length;
  // Evidence checkpoint follows verified writes; unchanged failures are not scraped again.
  const checks=applied.map(r=>({source_table:table,source_key:r.source_key,source_payload:r.payload,evidence_version:evidenceVersion})),existing=[];for(let i=0;i<checks.length;i+=40)existing.push(...await query(`SELECT * FROM player_profile_recovery_checked WHERE source_table=${sqlString(table)} AND source_key IN (${checks.slice(i,i+40).map(r=>sqlString(r.source_key)).join(',')})`));const checkpoint=buildIncrementalSyncPlan({current:existing,incoming:checks,keyOf:r=>r.source_table+'|'+r.source_key,sourceComplete:true});await write(query,[...checkpoint.inserts,...checkpoint.updates.map(u=>u.after)].map(r=>`INSERT INTO player_profile_recovery_checked(source_table,source_key,source_payload,evidence_version) VALUES(${sqlString(r.source_table)},${sqlString(r.source_key)},${sqlString(r.source_payload)},${Number(r.evidence_version)}) ON CONFLICT(source_table,source_key) DO UPDATE SET source_payload=excluded.source_payload,evidence_version=excluded.evidence_version WHERE source_payload IS NOT excluded.source_payload OR evidence_version IS NOT excluded.evidence_version;`));
 console.log('PROFILE_RECOVERY_PROGRESS='+JSON.stringify({examined,repaired,evidenceVersion}));
 }}return{examined,repaired};
}
export async function profileRecoveryAudit(query){
 const byCircuit=await query(`SELECT circuit,COUNT(*) AS source_links,COUNT(DISTINCT canonical_id) AS people FROM player_circuit_identities WHERE circuit IN ('fitp','tennis-europe','itf') AND profile_url='' AND ${includedPlayerIdSourceSql()} GROUP BY circuit`);
 const residual=[];let after='';while(true){const rows=await query(`SELECT source_key,canonical_id,circuit,official_id,display_name,nationality,birth_year FROM player_circuit_identities WHERE source_key>${sqlString(after)} AND profile_url='' AND ${includedPlayerIdSourceSql()} AND circuit IN ('fitp','tennis-europe','itf') ORDER BY source_key LIMIT 1000`);for(const r of rows)residual.push({...r,reason:validOfficialId(r.circuit,r.official_id)?'official_id_without_profile_url':'official_id_not_available'});if(rows.length<1000)break;after=rows.at(-1).source_key;}
 const excluded=Number((await query(`SELECT COUNT(*) AS n FROM player_circuit_identities WHERE NOT (${includedPlayerIdSourceSql()})`))[0]?.n||0);
 return{byCircuit,unresolved:residual.length,residual,excluded};
}

export async function syncPlayerIdentities(query,{allowBulk=false,maxChanges=5000,pendingSources=null}={}){
 if(pendingSources!==null&&(!Array.isArray(pendingSources)||pendingSources.length>1000||pendingSources.some(r=>!sources.some(([t])=>t===r.source_table)||typeof r.source_key!=='string'||!r.source_key)))throw Error('identity_pending_scope_invalid');
 const pending=[];for(const [table]of sources){const scope=pendingSources===null?null:pendingSources.filter(r=>r.source_table===table).map(r=>r.source_key);if(scope&&!scope.length)continue;let after='';while(true){const batch=await query(`SELECT * FROM player_identity_pending_sources WHERE source_table=${sqlString(table)} AND source_key>${sqlString(after)}${scope?' AND source_key IN ('+scope.map(sqlString).join(',')+')':''} ORDER BY source_key LIMIT 1000`);pending.push(...batch);if(batch.length<1000)break;after=batch.at(-1).source_key;}}
 if(!pending.length)return{status:'unchanged',writes:0,pending:0};
 const full=pending.length>500,rows=[];
 for(const [table,key]of sources){const keys=pending.filter(p=>p.source_table===table).map(p=>p.source_key);const selected=full?await allRows(query,table,key):keys.length?await byKeys(query,table,key,keys):[];for(const row of selected)rows.push(row);}
 let currentLinks=[],currentPeople=[],currentAliases=[];
 if(full){for(const [table,key,target]of [['player_circuit_identities','source_key',currentLinks],['player_identity_people','canonical_id',currentPeople],['player_identity_aliases','alias_id',currentAliases]]){let after='';while(true){const batch=await query(`SELECT * FROM ${table} WHERE ${key}>${sqlString(after)} ORDER BY ${key} LIMIT 1000`);target.push(...batch);if(batch.length<1000)break;after=batch.at(-1)[key];}}}
 else{
  const names=[...new Set(rows.map(r=>playerNameKey(r.display_name)))];
  for(let i=0;i<names.length;i+=40)currentLinks.push(...await query(`SELECT * FROM player_circuit_identities WHERE name_key IN (${names.slice(i,i+40).map(sqlString).join(',')})`));
  for(let i=0;i<rows.length;i+=40){const chunk=rows.slice(i,i+40);currentLinks.push(...await query(`SELECT * FROM player_circuit_identities WHERE source_key IN (${chunk.map(r=>sqlString(r.source_key)).join(',')}) OR (${chunk.filter(r=>r.official_id).map(r=>`(circuit=${sqlString(r.circuit)} AND official_id=${sqlString(r.official_id)})`).join(' OR ')||'0'})`));}
  const ids=[...new Set(currentLinks.map(r=>r.canonical_id))];for(let i=0;i<ids.length;i+=40){const chunk=ids.slice(i,i+40).map(sqlString).join(',');currentLinks.push(...await query(`SELECT * FROM player_circuit_identities WHERE canonical_id IN (${chunk})`));currentPeople.push(...await query(`SELECT * FROM player_identity_people WHERE canonical_id IN (${chunk})`));currentAliases.push(...await query(`SELECT * FROM player_identity_aliases WHERE canonical_id IN (${chunk})`));}
 }
 currentLinks=[...new Map(currentLinks.map(r=>[r.source_key,r])).values()];
 // Reload original retained records so metadata is preserved during small delta updates.
 if(!full){const known=new Set(rows.map(r=>r.source_key));for(const [table,key]of sources){const keys=currentLinks.filter(r=>!known.has(r.source_key)&&(table==='app_players'||table==='user_app_player_additions'?r.source_key.startsWith('courtwatch|'):true)).map(r=>table==='app_players'||table==='user_app_player_additions'?r.source_key.slice(11):r.source_key);if(keys.length)for(const row of await byKeys(query,table,key,keys))rows.push(row);}}
 const loaded=new Set(rows.map(r=>r.source_key));
 // Preserve retained acquired evidence, including sources no longer in current indexes.
 for(const r of currentLinks)if(!loaded.has(r.source_key))rows.push({...r,payload:JSON.stringify({birthYear:r.birth_year,nationality:r.nationality,profileUrl:r.profile_url})});
 const confirmedLinks=(await query("SELECT value FROM app_state WHERE key LIKE 'confirmedPlayerCircuitLink:%' ORDER BY key")).map(r=>JSON.parse(r.value));
 const plan=buildIdentityMapping(rows,{currentLinks,currentPeople,currentAliases,sourceComplete:true,confirmedLinks}),statements=identityMappingSql(plan);const changedRecords=Object.values(plan.plans).reduce((n,p)=>n+p.inserts.length+p.updates.length,0);if(!allowBulk&&changedRecords>maxChanges)throw Error('identity_bulk_write_blocked:'+changedRecords+'; explicit allow_bulk_identity_writes required');await write(query,statements);
 // Read back every affected link and its canonical person before acknowledging sources.
 let audit;
 if(full){
 audit=(await query(`SELECT (SELECT COUNT(*) FROM player_identity_people p WHERE EXISTS(SELECT 1 FROM player_circuit_identities l WHERE l.canonical_id=p.canonical_id)) AS people,(SELECT COUNT(*) FROM player_circuit_identities) AS links,(SELECT COUNT(*) FROM player_circuit_identities WHERE circuit IN ('fitp','tennis-europe','itf') AND profile_url='') AS sources_without_official_profile,(SELECT COUNT(*) FROM observed_players o WHERE NOT EXISTS(SELECT 1 FROM player_circuit_identities l WHERE l.source_key=o.source_key)) AS missing_observed,(SELECT COUNT(*) FROM search_acquired_players s WHERE NOT EXISTS(SELECT 1 FROM player_circuit_identities l WHERE l.source_key=s.source_key)) AS missing_acquired`))[0];
 if(audit.missing_observed||audit.missing_acquired){await query("UPDATE player_identity_sync SET status='pending' WHERE id='current' AND status<>'pending'");throw Error('identity_mapping_coverage_failed');}
 }else{
  const keys=[...new Set(rows.map(r=>r.source_key))],saved=[];
  for(let i=0;i<keys.length;i+=40)saved.push(...await query(`SELECT l.source_key,l.canonical_id,l.circuit,l.official_id,l.profile_url,p.canonical_id AS saved_person FROM player_circuit_identities l LEFT JOIN player_identity_people p ON p.canonical_id=l.canonical_id WHERE l.source_key IN (${keys.slice(i,i+40).map(sqlString).join(',')})`));
  const mapped=new Map(saved.map(r=>[r.source_key,r]));
  const expected=new Map(plan.links.map(r=>[r.source_key,r]));
  if(keys.some(key=>{const actual=mapped.get(key),wanted=expected.get(key);return !actual?.saved_person||!wanted||actual.canonical_id!==wanted.canonical_id||actual.circuit!==wanted.circuit||actual.official_id!==wanted.official_id||actual.profile_url!==wanted.profile_url})){
   await query("UPDATE player_identity_sync SET status='pending' WHERE id='current' AND status<>'pending'");throw Error('identity_mapping_coverage_failed');
  }
  audit={people:new Set(saved.map(r=>r.canonical_id)).size,links:saved.length,sources_without_official_profile:saved.filter(r=>['fitp','itf','tennis-europe'].includes(r.circuit)&&!r.profile_url).length,missing_observed:0,missing_acquired:0};
 }
 audit.auditScope=full?'global':'affected_identity_groups';
 audit.identityReview=await syncIdentityReview(query,plan.links,{names:[...currentLinks,...plan.links].map(r=>r.name_key),sources:rows,previousLinks:currentLinks,confirmedLinks,reviewed:reviewedIdentityDecisions,sourceComplete:true});
 // Revision predicate retains a source changed while this snapshot was processed.
 const clears=[];for(let i=0;i<pending.length;i+=100)clears.push(`DELETE FROM player_identity_pending_sources WHERE (source_table,source_key,revision) IN (${pending.slice(i,i+100).map(p=>'('+sqlString(p.source_table)+','+sqlString(p.source_key)+','+Number(p.revision)+')').join(',')});`);await write(query,clears);
 const remaining=Number((await query('SELECT COUNT(*) AS total FROM player_identity_pending_sources'))[0].total);
 const status=remaining?'pending':'ready';await query(`INSERT INTO player_identity_sync(id,status) VALUES('current',${sqlString(status)}) ON CONFLICT(id) DO UPDATE SET status=excluded.status WHERE status IS NOT excluded.status;`);
 return{status,writes:statements.length,sqlStatements:statements.length,changedRecords,pending:remaining,...audit};
}
export function addD1Metrics(target,result){for(const r of result.result||[]){target.rowsWritten+=Number(r.meta?.rows_written||0);target.rowsRead+=Number(r.meta?.rows_read||0);}}
async function main(){const config=JSON.parse(await fs.readFile('wrangler.generated.jsonc','utf8')),db=config.d1_databases.find(d=>d.binding==='DB').database_id;
 const metrics={recovery:{rowsWritten:0,rowsRead:0},mapping:{rowsWritten:0,rowsRead:0},audit:{rowsWritten:0,rowsRead:0}};let phase='mapping';
 async function query(sql){for(let attempt=0;attempt<3;attempt++)try{const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/d1/database/${db}/query`,{method:'POST',headers:{Authorization:`Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({sql}),signal:AbortSignal.timeout(60000)}),result=await response.json();if(!response.ok||result.success!==true||!result.result?.every(r=>r.success))throw Error('identity_D1_query_failed_HTTP_'+response.status);addD1Metrics(metrics[phase],result);return result.result[0].results||[]}catch(error){if(attempt===2)throw error}}
 await fs.mkdir('tmp',{recursive:true});
 try{
 const request=(await query("SELECT status FROM player_profile_recovery_runs WHERE evidence_version=2"))[0];const oneTime=request?.status!=='complete';const repair=oneTime||process.env.REPAIR_MISSING_PROFILES==='true',allowBulk=oneTime||process.env.ALLOW_BULK_IDENTITY_WRITES==='true';
 if(repair&&!allowBulk)throw Error('profile_repair_requires_explicit_bulk_authorization');
 phase='recovery';const checked=await cachedReadCheck(query,'profile-evidence',await readCheckVersion(import.meta.url),()=>recoverMissingProfiles(query,{limit:repair?Infinity:200}),{force:repair,canCache:r=>!r.limited});const recovery=checked.reused?{examined:0,repaired:0,verifiedUnchanged:true}:checked.value;
 phase='mapping';const audit=await syncPlayerIdentities(query,{allowBulk});
 if(repair){phase='audit';const profiles=await profileRecoveryAudit(query);audit.profileRecovery={...recovery,unresolved:profiles.unresolved,byCircuit:profiles.byCircuit};await fs.writeFile('tmp/player-profile-unresolved.json',JSON.stringify(profiles)+'\n');}else audit.profileRecovery=recovery;
 audit.profileRecovery.cache={reused:checked.reused,saved:checked.cacheSaved,verifiedAt:checked.verifiedAt};audit.d1Metrics=metrics;await fs.writeFile('tmp/player-identity-sync.json',JSON.stringify(audit)+'\n');console.log(JSON.stringify(audit));if(audit.status==='pending')throw Error('identity_mapping_pending_sources');if(oneTime)await query("INSERT INTO player_profile_recovery_runs(evidence_version,status) VALUES(2,'complete') ON CONFLICT(evidence_version) DO UPDATE SET status=excluded.status WHERE status IS NOT excluded.status");
 }finally{await fs.writeFile('tmp/player-identity-d1-metrics.json',JSON.stringify(metrics)+'\n');console.log('IDENTITY_D1_METRICS='+JSON.stringify(metrics));}

}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
