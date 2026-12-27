import {createHash} from 'node:crypto';
import {parseProfileReference,profileSourceText} from './opponent-profile-r2-format.mjs';
// Compare the complete incoming source against an immutable reference. Identical
// contents need no R2 download; changed versions still publish with readback before
// D1 updates. Legacy aliases retain their exact prior reference and identity.
export function referenceComparableRows(rows,incoming){
 const desired=new Map(incoming.map(r=>[r.circuit+'|'+r.sourcePlayerId,r]));
 let references=0,identical=0;
 const result=rows.map(row=>{
  const reference=parseProfileReference(row.payload);if(!reference)return row;
  references++;
  if(reference.circuit!==row.circuit||reference.source_player_id!==row.source_player_id)throw Error('opponent_reference_comparison_identity');
  const candidate=desired.get(row.circuit+'|'+row.source_player_id),marked={...row,_opponentR2Reference:row.payload};
  if(!candidate)return marked;
  const payload=JSON.stringify({circuit:candidate.circuit,sourcePlayerId:candidate.sourcePlayerId,normalizedName:candidate.normalizedName,displayName:candidate.displayName,tournaments:candidate.tournaments,...(candidate.withdrawnTournaments?.length?{withdrawnTournaments:candidate.withdrawnTournaments}:{})});
  const text=profileSourceText({...row,payload});
  if(reference.bytes!==Buffer.byteLength(text)||reference.sha256!==createHash('sha256').update(text).digest('hex'))return marked;
  identical++;return {...marked,payload};
 });
 return {rows:result,metrics:{references,identical,changedOrRetainedReferences:references-identical,r2Reads:0}};
}
