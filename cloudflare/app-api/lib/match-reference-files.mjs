// Local transport manifest: keeps TE source-plan hashes unchanged. No remote writes.
import fs from 'node:fs/promises';
import {payloadHash} from './match-reference-import.mjs';
export const referenceManifestPath=file=>file+'.match-r2.json';
function validate(manifest){
 if(manifest?.version!==1||typeof manifest.sourceSql!=='string'||typeof manifest.preparedSql!=='string'||payloadHash(manifest.sourceSql)!==manifest.sourceSha256||payloadHash(manifest.preparedSql)!==manifest.preparedSha256)throw Error('match_reference_manifest_integrity');
 return manifest;
}
async function manifest(file){try{return validate(JSON.parse(await fs.readFile(referenceManifestPath(file),'utf8')));}catch(error){if(error.code==='ENOENT')return null;throw error;}}
export async function originalMatchSql(file,current){
 const m=await manifest(file);if(!m)return current;
 const hash=payloadHash(current);if(hash===m.sourceSha256||hash===m.preparedSha256)return m.sourceSql;
 return current; // A genuinely new source is revalidated and archived from scratch.
}
export async function preparedMatchSql(file,current){
 const m=await manifest(file);if(!m)return current;
 if(payloadHash(current)!==m.sourceSha256)throw Error('match_reference_source_changed');return m.preparedSql;
}
export async function stageMatchReferenceSql(files,sqlTexts,prepared,{prepareOnly=false}={}){
 for(let i=0;i<files.length;i++){
  const file=files[i],m={version:1,sourceSql:sqlTexts[i],sourceSha256:payloadHash(sqlTexts[i]),preparedSql:prepared[i],preparedSha256:payloadHash(prepared[i])},target=referenceManifestPath(file);
  await fs.writeFile(target+'.tmp',JSON.stringify(m));await fs.rename(target+'.tmp',target);
 }
 if(!prepareOnly)for(let i=0;i<files.length;i++){await fs.writeFile(files[i]+'.tmp',prepared[i]);await fs.rename(files[i]+'.tmp',files[i]);}
}
