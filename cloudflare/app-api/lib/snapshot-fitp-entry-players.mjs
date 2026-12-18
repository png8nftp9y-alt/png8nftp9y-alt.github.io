import {playerCircuitIdentities} from './player-circuit-profiles.mjs';
// FITP entry history must be read for every selected player, including the
// configured TCL players. Match-history scope remains independent and unchanged.
export function snapshotFitpEntryPlayers(nativePlayers,players,configuredIds){
 const result=new Map(nativePlayers.filter(p=>configuredIds.has(p.id)||p.sourceKey).map(p=>[p.id,p]));
 for(const p of players){
  const link=playerCircuitIdentities(p).find(l=>l.circuit==='fitp'&&/^\d{6,12}$/.test(l.profileId));
  if(!link)continue;
  const prior=result.get(p.id);
  if(prior?.membershipCard&&String(prior.membershipCard)!==link.profileId)throw Error('snapshot_fitp_identity_conflict');
  result.set(p.id,{...(prior||{id:p.id,name:p.name,sourceCircuit:'fitp',sourcePlayerId:link.profileId}),membershipCard:link.profileId});
 }
 return [...result.values()];
}
