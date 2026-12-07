import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {VERSION,SOURCE_POLICY} from './tennis-europe-designation-archive.mjs';
export function canReparseArchivedOop(record,tournament,today){return [2,3].includes(record?.version)&&record.sourcePolicy===SOURCE_POLICY&&record.status==='captured'&&tournament.endDate<today;}
export function cachedOopDocuments(record,body,competitionId){
 const digest=value=>createHash('sha256').update(value).digest('hex');
 if(digest(body)!==record.sha256)throw Error('cached_oop_checksum_mismatch');
 const snapshot=JSON.parse(gunzipSync(body));
 if(snapshot.competitionId!==competitionId||snapshot.sourcePolicy!==SOURCE_POLICY||snapshot.version>=VERSION||snapshot.status!=='captured'||!Array.isArray(snapshot.documents)||!snapshot.documents.length)throw Error('cached_oop_scope_unverified');
 const documents=new Map();
 for(const doc of snapshot.documents){if(typeof doc.html!=='string'||digest(doc.html)!==doc.sha256)throw Error('cached_oop_document_hash_mismatch');documents.set(doc.url,doc.html);}
 return async url=>{if(!documents.has(url))throw Error('cached_oop_document_missing');return documents.get(url);};
}
