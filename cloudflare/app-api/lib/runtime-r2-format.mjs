// Content-addressed private objects; the D1 manifest remains the release authority.
const prefix='runtime/documents/v1/';
export function runtimeObjectKey(path,hash){
 if(!/^(?:dist\/v3\/[a-z0-9_]+\.json|history\/itf_official_metadata\.json)$/.test(path)||! /^[a-f0-9]{64}$/.test(hash))throw Error('runtime_r2_invalid_identity');
 return prefix+hash+'/'+path;
}
export function assertRuntimeObject(record,object){
 if(object?.version!==1||object.path!==record.path||object.hash!==record.hash||object.bytes!==record.bytes||typeof object.encoded!=='string'||!Number.isSafeInteger(object.bytes)||object.bytes<1)throw Error('runtime_r2_identity_mismatch');
 if(record.key&&record.key!==runtimeObjectKey(record.path,record.hash))throw Error('runtime_r2_invalid_key');
 return object;
}
