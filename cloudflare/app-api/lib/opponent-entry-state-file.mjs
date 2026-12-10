import {createReadStream} from 'node:fs';
import {open,readFile,rename,rm} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';
const FORMAT='opponent-entry-state-ndjson-v1';
const validRow=row=>row&&typeof row.circuit==='string'&&typeof row.source_player_id==='string'&&typeof row.payload==='string';
// One row per serialization: never construct a single string for the full remote state.
export async function writeOpponentEntryStateFile(path,state){
 if(!Array.isArray(state.rows))throw Error('opponent_state_rows_invalid');
 const temp=path+'.partial-'+randomUUID();let file;
 try{
  file=await open(temp,'wx');
  await file.writeFile(JSON.stringify({format:FORMAT,...(state.profileStorageMode===undefined?{}:{profileStorageMode:state.profileStorageMode}),...(state.scopeBuckets===undefined?{}:{scopeBuckets:state.scopeBuckets})})+'\n');
  let count=0;
  for(const row of state.rows){if(!validRow(row))throw Error('opponent_state_row_invalid');await file.writeFile(JSON.stringify({row})+'\n');count++;}
  await file.writeFile(JSON.stringify({end:true,rows:count})+'\n');await file.close();file=null;
  await rename(temp,path);
 }catch(error){if(file)await file.close().catch(()=>{});await rm(temp,{force:true}).catch(()=>{});throw error;}
}
export async function readOpponentEntryStateFile(path){
 const stream=createReadStream(path),lines=createInterface({input:stream,crlfDelay:Infinity});
 try{
  let header=null,ended=false,count=0;const rows=[];
  for await(const line of lines){
   if(header===null){
    // Legacy fixtures/files remain supported; new production exports use row-wise reads.
    if(!line.startsWith('{"format":"'+FORMAT+'"')){
     const legacy=JSON.parse(await readFile(path,'utf8'));if(!Array.isArray(legacy.rows)||!legacy.rows.every(validRow))throw Error('opponent_state_legacy_invalid');return legacy;
    }
    header=JSON.parse(line);if(header.scopeBuckets!==undefined&&!Array.isArray(header.scopeBuckets))throw Error('opponent_state_scope_invalid');continue;
   }
   if(ended)throw Error('opponent_state_trailing_data');
   const record=JSON.parse(line);
   if(record.end===true){if(record.rows!==count)throw Error('opponent_state_count_mismatch');ended=true;continue;}
   if(!validRow(record.row))throw Error('opponent_state_row_invalid');rows.push(record.row);count++;
  }
  if(!header||!ended)throw Error('opponent_state_truncated');
  return {rows,...(header.profileStorageMode===undefined?{}:{profileStorageMode:header.profileStorageMode}),...(header.scopeBuckets===undefined?{}:{scopeBuckets:header.scopeBuckets})};
 }finally{lines.close();stream.destroy();}
}
