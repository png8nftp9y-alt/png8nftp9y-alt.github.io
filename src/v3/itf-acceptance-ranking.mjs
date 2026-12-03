// Ranking captured in the acceptance response, never a current weekly-rank lookup.
export function itfAcceptanceRanking(player={}){
 for(const value of [player.juniorRanking,player.acceptanceRanking,player.singlesRank,player.rank]){
  if(!/^[1-9]\d*$/.test(String(value??'').trim()))continue;
  const rank=Number(value);if(Number.isSafeInteger(rank))return rank;
 }
 return null;
}

// Only explicit source evidence certifies an unranked acceptance entry.
// Missing, empty, zero and malformed values are unavailable, never inferred N/R.
export function itfAcceptanceRankingStatus(player={}){
 if(itfAcceptanceRanking(player)!==null)return 'ranked';
 if(player.acceptanceRankingStatus==='unranked')return 'unranked';
 for(const value of [player.juniorRanking,player.acceptanceRanking,player.singlesRank,player.rank]){
  if(typeof value==='string'&&/^(?:N\s*\/\s*R|NR|UNRANKED|NOT RANKED)$/i.test(value.trim()))return 'unranked';
 }
 return 'unavailable';
}
