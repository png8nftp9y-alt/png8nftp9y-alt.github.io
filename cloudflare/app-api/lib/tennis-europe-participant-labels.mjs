// Flatten only the participants of this exact match. Seed and entry stay separate;
// rankings already present on a projection are never read or overwritten here.
const parsed=value=>{try{return typeof value==='string'?JSON.parse(value):value||{}}catch{return {}}};
const labels=(participant,match)=>{
 const raw=parsed(participant.payload),id=String(participant.source_player_id||raw.id||'');
 const source=(match.players||[]).filter(p=>id&&String(p.id).toLowerCase()===id.toLowerCase());
 const person=source.length===1?{...raw,...source[0]}:raw;
 const marker=String(person.designation||''),seed=Number(person.seed||(/^\d{1,2}$/.test(marker)?marker:0));
 return {seed:Number.isInteger(seed)&&seed>0&&seed<=32?seed:null,entryType:/^(Q|LL|WC)$/i.test(person.entryType||marker)?String(person.entryType||marker).toUpperCase():'',designation:marker};
};
export function nativeTennisEuropeLabels(match,own,partners,opponents){
 const self=labels(own,match),out={playerSeed:self.seed,playerEntryType:self.entryType,playerDesignation:self.designation};
 for(const [role,people] of [['partner',partners],['opponent',opponents]]){
  const values=people.map(p=>labels(p,match));
  out[role+'Seeds']=values.map(p=>p.seed);out[role+'EntryTypes']=values.map(p=>p.entryType);out[role+'Designations']=values.map(p=>p.designation);
  out[role+'SourceIds']=people.map(p=>String(p.source_player_id||parsed(p.payload).id||''));
 }
 const possible=match.possibleOpponentPlayers||[];
 out.possibleOpponentSeeds=possible.map(p=>labels({payload:p},match).seed);
 out.possibleOpponentEntryTypes=possible.map(p=>labels({payload:p},match).entryType);
 return out;
}

const personKey=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s*[[(](?:\d{1,2}|Q|WC|LL)[\])]\s*$/gi,'').replace(/[^a-z0-9]+/g,' ').trim().split(' ').sort().join(' ');
const roleNames=(m,role)=>role==='player'?[m.sourcePlayerName||m.playerName]:role==='partner'?String(m.partner||'').split(/\s*\/\s*/).filter(Boolean):m.opponentOptions||String(m.opponent||'').split(/\s*\/\s*/).filter(Boolean);
const field=(m,role,suffix,i)=>role==='player'?m['player'+suffix]:m[role+suffix+'s']?.[i];
// A relational history refresh is often partial. Carry forward known labels and
// dated rankings only for the same match and the same participant, even if the
// database returns doubles participants in a different order.
export function mergeTennisEuropeProjection(previous,current){
 if(!previous||current.circuit!=='tennis-europe')return {...previous,...current};
 if(previous.matchId&&current.matchId&&previous.matchId!==current.matchId)return {...current};
 const merged={...previous,...current},old=[];
 for(const role of ['partner','opponent'])for(const suffix of ['Seed','EntryType','Designation','TeRanking','TeRankingDate','TeProfileId','TeRankingCategory']){const field=role+suffix+'s';if(previous[field]||current[field])merged[field]=[...(current[field]||[])];}
 for(const role of ['player','partner','opponent'])roleNames(previous,role).forEach((name,index)=>old.push({role,index,name:personKey(name),id:String(role==='player'?previous.playerTeProfileId||'':previous[role+'SourceIds']?.[index]||previous[role+'TeProfileIds']?.[index]||'').toLowerCase()}));
 for(const role of ['player','partner','opponent'])roleNames(current,role).forEach((name,index)=>{
  const id=String(role==='player'?current.playerTeProfileId||'':current[role+'SourceIds']?.[index]||current[role+'TeProfileIds']?.[index]||'').toLowerCase(),nameKey=personKey(name);
  const byId=id?old.filter(p=>p.id===id):[],candidates=byId.length?byId:old.filter(p=>nameKey&&p.name===nameKey&&(!id||!p.id||id===p.id));
  if(candidates.length!==1)return;
  const prior=candidates[0],source=(current.players||[]).filter(p=>id?String(p.id).toLowerCase()===id:personKey(p.name)===nameKey),verified=source.length===1&&source[0].designationEvidence?.sourcePolicy==='oop_only';
  for(const suffix of ['Seed','EntryType','Designation','TeRanking','TeRankingDate','TeProfileId','TeRankingCategory']){
   const value=field(current,role,suffix,index),retained=field(previous,prior.role,suffix,prior.index),isLabel=['Seed','EntryType','Designation'].includes(suffix);
   const currentRank=field(current,role,'TeRanking',index),priorRank=field(previous,prior.role,'TeRanking',prior.index);
   const changedRankWithoutDate=suffix==='TeRankingDate'&&Number(currentRank)>0&&Number(currentRank)!==Number(priorRank)&&!value;
   const chosen=changedRankWithoutDate?'':!isLabel&&!(Number(currentRank)>0)&&Number(priorRank)>0?retained:value!==undefined&&value!==null&&value!==''?value:isLabel&&verified?value:retained;
   if(chosen===undefined)continue;
   if(role==='player')merged['player'+suffix]=chosen;
   else{const key=role+suffix+'s';merged[key]=[...(merged[key]||[])];merged[key][index]=chosen;}
  }
 });
 return merged;
}
