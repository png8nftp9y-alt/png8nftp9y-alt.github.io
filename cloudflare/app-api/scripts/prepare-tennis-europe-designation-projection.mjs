import {openD1} from './sync-fitp-player-metadata.mjs';
import {allPersonalMembershipsSql} from '../lib/player-list-group.mjs';
import {hydrateAgendaDesignationArchive} from '../../../src/v3/tennis-europe-agenda-designation-archive.mjs';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
const read=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const [historical,live,registry]=await Promise.all([read('../../dist/v3/tennis_europe_oop_historical.json'),read('../../dist/v3/tennis_europe_oop_live.json'),read('../../players.json')]);
// Historical OOP-only captures are separate from the old match archive. Restore
// labels for monitored matches from immutable, hash-verified captures; a compact
// derived cache avoids redownloading original HTML on subsequent agenda runs.
if(!process.env.R2_ACCOUNT_ID||!process.env.R2_BUCKET)throw Error("designation_storage_configuration_missing");
{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'te-agenda-labels-'));
 const aws=args=>execFileSync('aws',['--endpoint-url',`https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,...args],{stdio:['ignore','pipe','pipe'],timeout:120000});
 let sequence=0;
 try{
  const storage={read:async key=>{const file=path.join(temp,String(sequence++));try{aws(['s3','cp',`s3://${process.env.R2_BUCKET}/${key}`,file,'--only-show-errors']);return await fs.readFile(file);}catch(error){if(/404|NoSuchKey|does not exist|Not Found/.test(String(error.stderr||error.message)))return null;throw error;}},write:async(key,body)=>{const file=path.join(temp,String(sequence++));await fs.writeFile(file,body);aws(['s3','cp',file,`s3://${process.env.R2_BUCKET}/${key}`,'--only-show-errors']);}};
  // Read only active TCL and Other list identities. Names never assign a seed.
  const {query}=await openD1({initializeSchema:false});
  const links=await query(`SELECT DISTINCT l.official_id,l.display_name FROM ${allPersonalMembershipsSql} u
    LEFT JOIN player_identity_aliases a ON a.alias_id=u.courtwatch_id
    CROSS JOIN player_circuit_identities l ON l.canonical_id=COALESCE(a.canonical_id,u.courtwatch_id)
    WHERE l.circuit='tennis-europe'`,[]);
  registry.observedTeIds=links.map(r=>r.official_id).filter(Boolean);
  registry.observedTeNames=links.map(r=>r.display_name).filter(Boolean);
  const {verifiedMatchIds=[],...report}=await hydrateAgendaDesignationArchive({historical,live,registry,...storage,auditJuly:process.env.GITHUB_EVENT_NAME==='push'});
  historical.verifiedMatchIds=verifiedMatchIds;
  const week=new Map();
  for(const match of [...historical.matches,...live.matches]){
   const date=String(match.date||'').replaceAll('-','').slice(0,8);
   if(date<'20260718'||date>'20260726')continue;
   for(const p of match.players||[]){
    const target=String(p.name||'').match(/\b(tigani|conticello|arginalli|arginelli|burato|dumitru)\b/i)?.[0]?.toLowerCase();
    if(!target)continue;
    week.set([match.id,p.id].join('|'),{date,target,event:match.event,round:match.round,competitionId:match.competitionId,verified:p.designationEvidence?.sourcePolicy==='oop_only',seed:p.seed??null,entry:p.entryType||''});
   }
  }
  console.log('TE_AGENDA_JULY='+JSON.stringify([...week.values()]));
  historical.designationProjection=report;
  await fs.writeFile('../../dist/v3/tennis_europe_oop_historical.json',JSON.stringify(historical));
  await fs.writeFile('designation-projection-report.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({designationArchive:report}));
 }finally{await fs.rm(temp,{recursive:true,force:true});}
}
