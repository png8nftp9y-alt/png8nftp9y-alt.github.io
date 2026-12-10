// Shared immutable identity: identical in the Worker and Node publishers.
export const OPPONENT_PROFILE_FIELDS=['circuit','source_player_id','normalized_name','display_name','payload','updated_at'];
export function assertProfileIdentity(circuit,id){if(typeof circuit!=='string'||!circuit||circuit.length>128||typeof id!=='string'||!id||id.length>1024)throw Error('opponent_archive_identity');}
export function profileArchiveKey(circuit,id,hash){
 assertProfileIdentity(circuit,id);if(!/^[a-f0-9]{64}$/.test(hash))throw Error('opponent_archive_hash');
 return 'opponent-profiles/v1/'+hash+'/'+encodeURIComponent(circuit)+'/'+encodeURIComponent(id)+'.json';
}
export function profileSourceText(row){
 if(!row||OPPONENT_PROFILE_FIELDS.some(k=>typeof row[k]!=='string'))throw Error('opponent_archive_row');
 assertProfileIdentity(row.circuit,row.source_player_id);
 const payload=JSON.parse(row.payload);if(!payload||Array.isArray(payload)||typeof payload!=='object')throw Error('opponent_archive_payload');
 return JSON.stringify(Object.fromEntries(OPPONENT_PROFILE_FIELDS.map(k=>[k,row[k]])));
}
export const PROFILE_REFERENCE_TAG='$courtwatchProfileR2';
export function parseProfileReference(payload){
 if(typeof payload!=='string')return null;
 let value;try{value=JSON.parse(payload);}catch{if(payload.includes(PROFILE_REFERENCE_TAG))throw Error('opponent_reference_invalid');return null;}
 if(!value||typeof value!=='object'||!Object.hasOwn(value,PROFILE_REFERENCE_TAG))return null;
 if(value[PROFILE_REFERENCE_TAG]!==1||!/^[a-f0-9]{64}$/.test(value.sha256)||!Number.isSafeInteger(value.bytes)||value.bytes<1||value.bytes>1000000000)throw Error('opponent_reference_invalid');
 assertProfileIdentity(value.circuit,value.source_player_id);return value;
}
export function profileReference(row,sha256,bytes){const value={[PROFILE_REFERENCE_TAG]:1,circuit:row.circuit,source_player_id:row.source_player_id,sha256,bytes};const text=JSON.stringify(value);parseProfileReference(text);return text;}
