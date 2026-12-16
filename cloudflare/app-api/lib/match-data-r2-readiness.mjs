// R2-only samples of the runtime reader; never a current-row parity or cutover certificate.
import {MATCH_TABLES,matchDataRowText} from './match-data-r2-format.mjs';
import {MATCH_ARCHIVE_CHECKPOINT,MATCH_ARCHIVE_DATABASE,readMatchDataPack} from './match-data-r2-archive.mjs';
import {createMatchR2Reader,matchReference,validMatchPack} from './match-data-r2-reader.mjs';
export async function verifyMatchR2Reads({archive,legacyKeys={},onProgress=()=>{}}){
 const stored=await archive.get(MATCH_ARCHIVE_CHECKPOINT);if(!stored)throw Error('match_read_checkpoint_missing');const checkpoint=await stored.json();
 if(checkpoint?.version!==2||checkpoint.databaseId!==MATCH_ARCHIVE_DATABASE||checkpoint.done!==true||Object.keys(MATCH_TABLES).some(t=>{const s=checkpoint.tables?.[t];return !s||s.scanDone!==true||!Array.isArray(s.pending)||s.pending.length||!Number.isSafeInteger(s.examined)||s.examined<0||!(s.packHead===null||validMatchPack(t,s.packHead));}))throw Error('match_read_copy_incomplete');
 const report={status:'running',d1Reads:0,d1Writes:0,r2Writes:0,scope:'head-pack and first legacy-object samples',checkpointUpdatedAt:checkpoint.updatedAt||null,cutoverAuthorized:false,tables:{}},reader=createMatchR2Reader(archive);
 for(const table of Object.keys(MATCH_TABLES)){
  const state=checkpoint.tables[table],summary={packed:0,legacy:0,examples:[]};report.tables[table]=summary;
  if(state.packHead){const pack=await readMatchDataPack({archive,table,key:state.packHead});for(const item of pack.rows){const reference=await matchReference(table,item.row,{pack:state.packHead}),row=await reader.read(reference);if(matchDataRowText(table,row)!==matchDataRowText(table,item.row))throw Error('match_read_parity');summary.packed++;if(!summary.examples.length)summary.examples.push(reference);}}
  const keys=legacyKeys[table]||[];if(!Array.isArray(keys)||keys.length>1)throw Error('match_read_legacy_sample');
  for(const key of keys){if(!new RegExp('^match-data/v1/objects/'+table+'/[a-f0-9]{64}\\.json$').test(key))throw Error('match_read_legacy_key');const object=await archive.get(key);if(!object)throw Error('match_read_legacy_missing');const value=await object.json();if(value?.version!==1||value.table!==table||!Number.isSafeInteger(value.bytes)||value.bytes<1||value.bytes>64*1024*1024||typeof value.encoded!=='string')throw Error('match_read_legacy_format');
   const {gunzipSync}=await import('node:zlib'),decoded=JSON.parse(gunzipSync(Buffer.from(value.encoded,'base64'),{maxOutputLength:value.bytes+1}).toString('utf8')),reference=await matchReference(table,decoded.row);if(key!==`match-data/v1/objects/${table}/${reference.sha256}.json`)throw Error('match_read_legacy_identity');const row=await reader.read(reference);if(matchDataRowText(table,row)!==matchDataRowText(table,decoded.row))throw Error('match_read_parity');summary.legacy++;summary.examples.push(reference);
  }
  if(state.examined>0&&!summary.packed&&!summary.legacy)throw Error('match_read_sample_missing:'+table);await onProgress(structuredClone(report));
 }
 report.status='r2_reader_samples_verified';return report;
}
