// Ranking captured in the acceptance response, never a current weekly-rank lookup.
export function itfAcceptanceRanking(player={}){
 for(const value of [player.juniorRanking,player.acceptanceRanking,player.singlesRank,player.rank]){
  if(!/^[1-9]\d*$/.test(String(value??'').trim()))continue;
  const rank=Number(value);if(Number.isSafeInteger(rank))return rank;
 }
 return null;
}

// Keep historical missing data separate from source unranked and retrieval errors.
export function itfAcceptanceRankingStatus(player={},{acquired=false}={}){
 if(itfAcceptanceRanking(player)!==null)return 'ranked';
 if(['unranked','error','unavailable'].includes(player.acceptanceRankingStatus))return player.acceptanceRankingStatus;
 const values=[player.juniorRanking,player.acceptanceRanking,player.singlesRank,player.rank];
 const present=values.filter(v=>v!==undefined&&v!==null&&String(v).trim()!=='');
 if(present.some(v=>typeof v==='string'&&/^(?:N\s*\/\s*A|ERROR|FAILED)$/i.test(v.trim())))return 'error';
 if(present.some(v=>typeof v==='string'&&/^(?:N\s*\/\s*R|NR|UNRANKED|NOT RANKED|[-–—])$/i.test(v.trim())))return 'unranked';
 // A nonempty value that cannot be parsed is a ranking acquisition error.
 if(present.some(v=>v!==0&&v!=='0'))return 'error';
 // Only the acquisition boundary may interpret an official empty ranking field.
 // Historical caches have lost that evidence and must remain blank.
 if(acquired){
  if(Object.hasOwn(player,'juniorRanking')&&(player.juniorRanking===null||typeof player.juniorRanking==='string'&&player.juniorRanking.trim()===''||player.juniorRanking===0||player.juniorRanking==='0'))return 'unranked';
  return 'error';
 }
 return 'unavailable';
}
