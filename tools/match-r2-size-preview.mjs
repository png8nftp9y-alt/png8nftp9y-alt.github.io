import {canaryD1Query} from './match-reference-canary.mjs';
import {privateR2Client} from '../cloudflare/app-api/lib/private-r2-client.mjs';
import {assertReadOnlyQuery} from '../cloudflare/app-api/lib/read-only-d1-query.mjs';
import {MATCH_TABLES,matchDataPage} from '../cloudflare/app-api/lib/match-data-r2-archive.mjs';
import {matchRowIdentity} from '../cloudflare/app-api/lib/match-data-r2-format.mjs';
import {shortToken} from '../cloudflare/app-api/lib/match-data-r2-reader.mjs';
import {createMatchPayloadHydrator} from '../cloudflare/app-api/lib/match-data-r2-hydration.mjs';
import {pathToFileURL} from 'node:url';

export async function preview(query,storage){
 const hydrate=createMatchPayloadHydrator({get:key=>storage.get(key)}),tables={};
 for(const [table,d] of Object.entries(MATCH_TABLES)){
  const stats=tables[table]={verified:0,skipped:0,currentBytes:0,shortBytes:0,originalBytes:0,savedBytes:0},seen=new Set();
  for(const start of ['', 'itf|','te|']){
   const {sql,params}=matchDataPage(table,start?d.keys.map(()=>start):[],16);
   assertReadOnlyQuery(sql);
   for(const row of await query(sql,params)){
    const id=JSON.stringify(matchRowIdentity(table,row));
    if(seen.has(id))continue;
    seen.add(id);
    const value=JSON.parse(row.payload),tag=value?.__cwMatchR2;
    if(!tag){stats.skipped++;continue;}
    if(tag.reference?.table!==table||JSON.stringify(tag.reference.keys)!==id)throw Error('preview_identity');
    const before=await hydrate(row.payload);
    tag.reference=shortToken(tag.reference);
    const candidate=JSON.stringify(value);
    if(await hydrate(candidate)!==before)throw Error('preview_mismatch');
    const saving=Buffer.byteLength(row.payload)-Buffer.byteLength(candidate);
    if(saving<=0)throw Error('preview_no_saving');
    stats.verified++;stats.currentBytes+=Buffer.byteLength(row.payload);stats.shortBytes+=Buffer.byteLength(candidate);
    stats.originalBytes+=Buffer.byteLength(before);stats.savedBytes+=saving;
   }
  }
  if(!stats.verified)throw Error('preview_no_sample_'+table);
 }
 return tables;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const metrics={requests:0,rowsRead:0,rowsWritten:0};
 const tables=await preview(canaryD1Query({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,metrics}),privateR2Client());
 if(metrics.rowsWritten!==0)throw Error('preview_write');
 console.log('MATCH_R2_SIZE_PREVIEW='+JSON.stringify({tables,metrics}));
}
