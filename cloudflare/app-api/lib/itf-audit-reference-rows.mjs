import {referenceComparableRows} from './opponent-entry-reference-comparison.mjs';
import {hydrateOpponentProfileRows} from './opponent-profile-r2-cli.mjs';

// Published immutable versions already passed readback. Reconstruct only when
// every source byte matches the stored reference; otherwise read R2 as before.
export async function verifiedItfAuditRows(rows,desired,{archive}={}){
 const compared=referenceComparableRows(rows,desired);
 return {rows:await hydrateOpponentProfileRows(compared.rows,{archive}),metrics:{...compared.metrics,r2Reads:compared.metrics.changedOrRetainedReferences}};
}
