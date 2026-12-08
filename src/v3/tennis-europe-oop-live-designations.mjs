import {acquireTournamentDesignations,isExcludedTeam,oopDrawId} from './tennis-europe-designation-archive.mjs';
import {reconcileDesignations} from './tennis-europe-designation-reconciliation.mjs';

// Read only the exact OOP documents already fetched by the live engine.
export async function captureLiveDesignations(tournament,listingHtml,dayDocuments,today,completeness={}){
 if(isExcludedTeam(tournament))return null;
 if(!dayDocuments.length&&completeness.status==='not_published')return null;
 const base=`https://te.tournamentsoftware.com/tournament/${tournament.competitionId}/matches`;
 const documents=new Map([[base,listingHtml],...dayDocuments.map(d=>[`${base}/${d.date}`,d.html])]);
 const snapshot=await acquireTournamentDesignations(tournament,async url=>{
  if(!documents.has(url))throw Error('live_oop_document_missing: '+url);
  return documents.get(url);
 },today);
 snapshot.reconciliation=reconcileDesignations(snapshot);
 if(snapshot.status!=='captured'||snapshot.reconciliation.status!=='verified'){
  const error=new Error('live_oop_designations_incomplete: '+tournament.competitionId);
  error.designations={status:snapshot.status,issues:[...snapshot.issues,...snapshot.reconciliation.issues]};throw error;
 }
 return snapshot;
}

// Never carry a player's qualifying seed into the main draw or doubles.
export function applyLiveDesignations(matches,snapshot){
 if(!snapshot)return matches;
 const cards=snapshot.pages.flatMap(p=>p.cards);
 for(const match of matches){
  for(const field of ['players','possibleOpponentPlayers'])for(const player of match[field]||[]){player.seed=null;player.entryType='';player.designation='';delete player.designationEvidence;}
  const drawId=oopDrawId(match.drawUrl||'',snapshot.competitionId);
  const candidates=cards.filter(c=>c.date===match.date&&c.drawId===drawId&&c.event===match.event&&c.round===match.round);
  const matchIds=[...(match.players||[]),...(match.possibleOpponentPlayers||[])].map(p=>String(p.id)).sort().join('|');
  const exact=candidates.filter(c=>c.players.map(p=>String(p.id)).sort().join('|')===matchIds);
  const card=exact.length===1?exact[0]:null;
  if(!card)continue; // Draw-only recovered matches never supply OOP labels.
  const evidence={sourcePolicy:'oop_only',sourceUrl:card.sourceUrl,sourceHash:card.sourceHash,date:card.date,drawId:card.drawId,event:card.event,round:card.round};
  match.designationEvidence=evidence;
  for(const field of ['players','possibleOpponentPlayers'])for(const player of match[field]||[]){
   const source=card.players.find(p=>String(p.id)===String(player.id));if(!source)continue;
   player.seed=source.seed;player.entryType=source.entryType;
   player.designation=source.entryType||String(source.seed||'');
   player.designationEvidence=evidence;
  }
 }
 return matches;
}
