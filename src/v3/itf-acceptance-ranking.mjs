// Ranking captured in the acceptance response, never a current weekly-rank lookup.
export function itfAcceptanceRanking(player={}){
 for(const value of [player.juniorRanking,player.acceptanceRanking,player.singlesRank,player.rank]){
  if(!/^[1-9]\d*$/.test(String(value??'').trim()))continue;
  const rank=Number(value);if(Number.isSafeInteger(rank))return rank;
 }
 return null;
}
