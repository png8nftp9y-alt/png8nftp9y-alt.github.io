import {decodeDocument} from './runtime-document-plan.mjs';
import {assertRuntimeObject,runtimeObjectKey} from './runtime-r2-format.mjs';
export async function verifyRuntimeR2Object(bucket,record){
 const object=await bucket.get(runtimeObjectKey(record.path,record.hash));
 if(!object)return null;
 const value=assertRuntimeObject(record,await object.json());
 const chunks=[];for(let i=0;i<value.encoded.length;i+=48000)chunks.push(value.encoded.slice(i,i+48000));
 decodeDocument({...record,chunks:chunks.length},chunks);
 return value;
}
export async function ensureRuntimeR2Version(bucket,document){
 // Validate complete local source before considering any upload.
 decodeDocument({...document,chunks:document.chunks.length},document.chunks);
 if(await verifyRuntimeR2Object(bucket,document))return false;
 const object={version:1,path:document.path,hash:document.hash,bytes:document.bytes,encoded:document.chunks.join(''),archivedAt:new Date().toISOString()};
 await bucket.put(runtimeObjectKey(document.path,document.hash),JSON.stringify(object));
 if(!await verifyRuntimeR2Object(bucket,document))throw Error('runtime_r2_readback_missing');
 return true;
}
