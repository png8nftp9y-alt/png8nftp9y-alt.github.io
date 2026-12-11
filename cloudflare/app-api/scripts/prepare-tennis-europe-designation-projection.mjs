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
  const report=await hydrateAgendaDesignationArchive({historical,live,registry,...storage});
  historical.designationProjection=report;
  await fs.writeFile('../../dist/v3/tennis_europe_oop_historical.json',JSON.stringify(historical));
  await fs.writeFile('designation-projection-report.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({designationArchive:report}));
 }finally{await fs.rm(temp,{recursive:true,force:true});}
}
