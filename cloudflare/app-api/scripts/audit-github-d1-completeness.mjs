import {privateR2Client} from '../lib/private-r2-client.mjs';
import {relationScope,cachedDrawScope,projectionScope} from './github-d1-audit-scope.mjs';
// D1_READ_ONLY: guarded
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {readProjectionRows} from './read-audit-projection.mjs';
import {openReadOnlyD1} from '../lib/read-only-d1-client.mjs';
import {runtimeDocumentReader} from '../lib/runtime-document-reader.mjs';
import {RUNTIME_DOCUMENT_FILES,encodeDocument} from '../lib/runtime-document-plan.mjs';
import {projectionComparison,catalogueComparison,relationComparison,identity,historicalRelations} from './github-d1-reconciliation.mjs';
const root=fileURLToPath(new URL('../../../',import.meta.url)),out=root+'dist/v3/audits/github-d1-completeness.json';
const report={status:'running',sourceCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),startedAt:new Date().toISOString(),writes:0,projections:{},catalogues:{},relations:{},documents:[],limitations:['Read-only audit runs outside the writer queue; a changed generation marker prevents a matching verdict. This is not a database-wide transaction.', 'Not an assertion that every GitHub file is stored byte-for-byte in D1.','Missing projection IDs or differing payloads require review for replacement IDs and independently newer D1 versions.','Player/tournament relations are checked by circuit/player/competition, not acceptance timeline or event-level equality.','ITF draw manifests are checked by competition/event and chunk count; full raw-document hashes are outside this audit.','R2-only participant caches and documents are not GitHub files and are outside this comparison.']};
const read=async p=>JSON.parse(await fs.readFile(root+p,'utf8'));
async function pages(query,table,columns,key='id'){const rows=[];let after=key==='seq'?0:'';while(true){const batch=await query(`SELECT ${columns} FROM ${table} WHERE ${key}>? ORDER BY ${key} LIMIT 200`,[after]);rows.push(...batch);if(batch.length<200)break;after=batch.at(-1)[key];}return rows;}
try{
 report.stage='open_database';
 const {query,db}=await openReadOnlyD1();
 const generationMarker=async()=>JSON.stringify(await query("SELECT id,generated_at,counts_json FROM generations WHERE id='current'"));
 report.stage='generation_marker_before';
 const beforeGeneration=await generationMarker();
 report.stage='runtime_release_pointer';
 const reader=runtimeDocumentReader(db,privateR2Client()),release=await reader.release();report.releaseSourceCommit=release.sourceCommit;
 report.stage='runtime_documents';
 const storedDocuments=new Map();for(const path of RUNTIME_DOCUMENT_FILES){report.currentSource=path;const value=await reader.get(path);storedDocuments.set(path,value);const current=encodeDocument(path,await read(path)),record=release.documents.find(d=>d.path===path);report.documents.push({path,verifiedInD1:record.storage!=='r2',storage:record.storage||'d1',verifiedStoredContent:true,sameAsGitHub:current.hash===record.hash});}
 report.stage='canonical_projections';
 const tableRows={};
 for(const [table,list]of [['players','players'],['tournaments','tournaments'],['entries','entries'],['schedules','schedules'],['matches','matches'],['results','results']]){
  report.currentSource=table;const source=(await read('dist/v3/universal/'+table+'.json'))[list];if(!Array.isArray(source))throw Error('invalid_source:'+table);
  const {expected,...scope}=projectionScope(table,source);
  const rows=table==='tournaments'?await pages(query,table,'id,circuit,source_tournament_id,payload'):await readProjectionRows(query,table,expected.map(row=>row.id));tableRows[table]=rows;report.projections[table]={...projectionComparison(expected,rows),source:'dist/v3/universal/'+table+'.json',...scope};
 }
 report.stage='historical_catalogues_and_relations';delete report.currentSource;
 const app=await pages(query,'app_tournaments','seq,player_id,competition_id,circuit,payload','seq'),storedRelations=app.map(r=>({...JSON.parse(r.payload),circuit:r.circuit,playerId:r.player_id,competitionId:r.competition_id}));
 const nativeTournaments=tableRows.tournaments.map(r=>({...JSON.parse(r.payload),circuit:r.circuit,sourceTournamentId:r.source_tournament_id}));
 for(const [circuit,path,source]of [['fitp','history/fitp_tournament_archive.json','dist/v3/source_fitp_tournaments.json'],['tennis-europe','history/tennis_europe_tournament_catalog.json','dist/v3/source_tennis_europe_tournaments_sharded.json']]){const doc=await read(path),expected=Array.isArray(doc.tournaments)?doc.tournaments:Object.values(doc.tournaments||{});if(!expected.length)throw Error('empty_catalogue:'+path);report.catalogues[circuit]={...catalogueComparison(expected,[...nativeTournaments.filter(r=>r.circuit===circuit),...(storedDocuments.get(source)?.tournaments||[])]),source:path};}
 for(const [path,field,circuit]of [['history/player_tournaments.json','entries','fitp'],['history/itf_historical_player_tournaments.json','entries','itf'],['history/itf_player_tournament_db.json','relations','itf'],['history/tennis_europe_player_tournament_db.json','relations','tennis-europe']]){const doc=await read(path),rows=historicalRelations(doc,field,path);const scope=relationScope(rows);report.relations[path]={...relationComparison(scope.expected.map(r=>({...r,circuit:r.circuit||circuit})),storedRelations),excluded:scope.excluded.map(r=>({playerId:r.playerId,competitionId:r.competitionId,reason:r.permanenceStatus}))};}
 report.stage='itf_draw_manifests';
 const drawSource=await read('history/itf_draw_target_db.json'),drawScope=cachedDrawScope(drawSource.tournaments||{}),expected=drawScope.expected;
 report.catalogues.itf={...catalogueComparison(Object.values(drawSource.tournaments||{}),[...nativeTournaments.filter(r=>r.circuit==='itf'),...(storedDocuments.get('dist/v3/source_itf_history_tournaments.json')?.tournaments||[]),...(storedDocuments.get('dist/v3/source_itf_tournaments.json')?.tournaments||[])]),source:'history/itf_draw_target_db.json'};
 const manifests=await query('SELECT competition_id,event,draw_key,content_sha256,chunk_count FROM itf_current_draw_documents');
 const keys=new Set(manifests.map(d=>identity(d.competition_id)+'|'+d.event));report.drawManifests={expected:expected.length,present:expected.filter(d=>keys.has(d.competitionId+'|'+d.event)).length,missing:expected.filter(d=>!keys.has(d.competitionId+'|'+d.event)),stored:manifests.length,excluded:drawScope.excluded,fullContentVerified:false};
 const inventory=execFileSync('git',['ls-files','history/*.json'],{cwd:root,encoding:'utf8'}).trim().split('\n');report.historyFiles=[];
 for(const path of inventory){const bytes=await fs.readFile(root+path);report.historyFiles.push({path,sha256:createHash('sha256').update(bytes).digest('hex'),coverage:path==='history/itf_official_metadata.json'?'verified runtime document':path==='history/itf_draw_target_db.json'?'populated draw manifest presence; raw payload not certified':path in report.relations?'player/tournament relation presence':['history/fitp_tournament_archive.json','history/tennis_europe_tournament_catalog.json'].includes(path)?'tournament identifier presence':/audit|queue/.test(path)?'operational motor evidence; not a historical app record':'UNVERIFIED'});}
 report.missingIdentifiers=Object.values(report.projections).reduce((n,s)=>n+s.missing.length,0)+Object.values(report.catalogues).reduce((n,s)=>n+s.missing.length,0)+Object.values(report.relations).reduce((n,s)=>n+s.missing.length,0)+report.drawManifests.missing.length;
 report.differingProjectionPayloads=Object.values(report.projections).reduce((n,s)=>n+s.different.length,0);report.releaseDifferences=report.documents.filter(d=>!d.sameAsGitHub).map(d=>d.path);
 for(const [kind,groups]of Object.entries({projections:report.projections,catalogues:report.catalogues,relations:report.relations,draws:{manifests:report.drawManifests}}))for(const [name,section]of Object.entries(groups))console.log('GITHUB_D1_FINDINGS='+JSON.stringify({kind,name,expected:section.expected,present:section.present,missingCount:section.missing.length,missingPreview:section.missing.slice(0,25),differentCount:section.different?.length||0,differentPreview:section.different?.slice(0,25)||[]}));
 report.stage='generation_marker_after';
 report.concurrentGenerationChanged=beforeGeneration!==await generationMarker();
 report.status=report.concurrentGenerationChanged||report.missingIdentifiers||report.differingProjectionPayloads||report.releaseDifferences.length||report.historyFiles.some(d=>d.coverage==='UNVERIFIED')?'needs_review':'checked_scopes_match';
}catch(error){report.status='error';report.error=String(error.message);process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await fs.mkdir(root+'dist/v3/audits',{recursive:true});await fs.writeFile(out,JSON.stringify(report,null,2)+'\n');console.log('GITHUB_D1_COMPLETENESS='+JSON.stringify({status:report.status,sourceCommit:report.sourceCommit,releaseSourceCommit:report.releaseSourceCommit,missingIdentifiers:report.missingIdentifiers,differingProjectionPayloads:report.differingProjectionPayloads,releaseDifferences:report.releaseDifferences,writes:0,stage:report.stage,currentSource:report.currentSource,error:report.error}));}
