import {fitpScore} from '../../cloudflare/app-api/lib/fitp-live-normalize.mjs';
import {annotateCourtAnchors} from './agenda-time.mjs';
const clean=x=>String(x||'').trim(), norm=x=>clean(x).normalize('NFD').replace(/\p{M}/gu,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
const name=x=>norm(x).split(' ').sort().join(' ');
const months='GENNAIO FEBBRAIO MARZO APRILE MAGGIO GIUGNO LUGLIO AGOSTO SETTEMBRE OTTOBRE NOVEMBRE DICEMBRE'.split(' ');
export function day(s){
 const m=norm(s).match(/\b(\d{1,2}) ([A-Z]+|\d{1,2}) (20\d\d)\b/),iso=String(s).match(/(20\d\d)[-_.]?(\d\d)[-_.]?(\d\d)/);
 const v=iso?iso.slice(1).join('-'):m?[m[3],String(Number(m[2])||months.indexOf(m[2])+1).padStart(2,'0'),m[1].padStart(2,'0')].join('-'):'';
 return v&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v)?v:'';
}
export function scope(t,today){
 const a=Date.parse(t.startDate),b=Date.parse(t.endDate),d=Date.parse(today);
 return a<=b&&(d>=a-2*86400000&&d<=b+2*86400000);
}
export function parse(pages,file,onIssue){
 const out=[];
 for(const {header,cells} of pages){
 if(!cells.length)continue;
 // A tournament title may contain a date range before the daily heading.
 const daily=String(header||'').split(/\borario\s+di\b/i);
 const date=daily.length>1?(day(daily.at(-1))||day(file)):(day(file)||day(header));if(!date)throw Error('data OOP assente');
 const counts=new Map();
 for(const {court,lines,position} of cells){
 const separator=lines.findIndex(s=>/^vs\.?$/i.test(s));
 if(separator<1||!lines[separator+1]){if(onIssue){onIssue(court,position);continue;}throw Error('cella OOP non riconosciuta');}
 let categoryEnd=lines.findIndex(s=>/singolare|doppio/i.test(s));
 let category=lines[categoryEnd]||'';
 const next=lines[categoryEnd+1];
 if(categoryEnd>=0 && categoryEnd+2<separator && (/^(?:under|over|u|o)\s*\.?\s*\d{1,2}$/i.test(next)||
    (/\b(?:under|over|u|o)\s*$/i.test(category)&&/^\d{1,2}$/.test(next))))category+=' '+lines[++categoryEnd];
 const label=lines.slice(0,separator).join(' '),clock=label.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/);
 const pos=position||((counts.get(court)||0)+1);counts.set(court,pos);
 const start=Math.max(lines.indexOf("ORARIO_ASSENTE"),categoryEnd,lines.slice(0,separator).findLastIndex(s=>/orario (?:e campo )?da definire|\b(?:inizio|seguire|riposo|prima)\b|\d[:.]\d\d/i.test(s)));
 const a=lines.slice(start+1,separator).join(' '),b=lines.slice(separator+1).join(' ').split(/(?=giudice arbitro|ordine di gioco|avviso|pubblicato)/i)[0].trim();
 if(!a||!b){if(onIssue){onIssue(court,position);continue;}throw Error('partecipanti assenti');}
 out.push({schedulePending:/orario (?:e campo )?da definire/i.test(label),courtPending:court.startsWith('Campo da definire')||/orario e campo da definire/i.test(label),clockMissing:lines.includes("ORARIO_ASSENTE"),date,court,courtMatchNumber:pos,time:clock?clock[1].padStart(2,'0')+':'+clock[2]:'',followedBy:/seguire/i.test(label),notBefore:/non\s+prima/i.test(label),afterRest:/riposo/i.test(label),category,a,b});
 }
 }
 return annotateCourtAnchors(out);
}
function person(raw,seed){
 let s=clean(raw),entry=s.match(/^\s*[\[(]?(Q\d*|LL|WC)[\])]?(?:\s+|[-:]\s*)/i);
 s=s.slice(entry?.[0].length||0);
 let n=s.match(/^\s*[\[(](\d+)[\])]\s*/);
 return {name:s.slice(n?.[0].length||0).trim(),entry:entry?.[1].toUpperCase()||'',seed:Number(seed||n?.[1])||null};
}
// Use a unique official singles category per linked player, never a tournament title.
export function singlesCategories(detail,owners){
 const cards=new Map();
 for(const t of detail.Tournaments||[]){
  const gender=String(t.Gender||'').trim().toUpperCase();
  if(!/^[MF]$/.test(gender)||!/^singolare\b/i.test(String(t.TournamentDescription||'').trim()))continue;
  for(const p of t.Participants||[]){
   const card=String(p.MembershipCard||'').trim();
   if(!/^\d{6,12}$/.test(card))continue;
   if(!cards.has(card))cards.set(card,new Set());
   cards.get(card).add(gender);
  }
 }
 return Object.fromEntries(owners.flatMap(p=>{
  const choices=cards.get(String(p.membershipCard||'').trim());
  return choices?.size===1?[[p.id,[...choices][0]]]:[];
 }));
}
function sharePairSeed(team){
 if(team.length!==2)return team;
 const seeds=new Set(team.map(p=>p.seed).filter(Boolean));
 if(seeds.size===1)for(const p of team)p.seed=[...seeds][0];
 return team;
}
export function drawRows(link,body){
 const draws=body?.results||body?.Results;if(!Array.isArray(draws))throw Error('tabellone non leggibile');
 return draws.flatMap(d=>{
 const games=d.partite||d.Partite;if(!Array.isArray(games))throw Error('partite assenti');
 const max=Math.max(0,...games.map(m=>Number(m.Turno||m.turno)||0));
 const phase=/inizial|intermedi|final|unico/i.test(link.phase||d.sezione||'')?(link.phase||d.sezione):link.shortPhase||'';
 const rows=games.map(m=>{
 const teams=[1,2].map(n=>[String(n),n+'2'].map(i=>{
 const p=person(m['Nome'+i]||m['nome'+i],m['TestaSerie'+i]||m['TestaDiSerie'+i]||m['testaDiSerie'+i]);
 const card=clean(m['NumeroTessera'+i]||m['numeroTessera'+i]);
 if(/^\d{6,12}$/.test(card)&&!/^0+$/.test(card))p.drawCard=card;
 p.fitpRanking=clean(m['Categoria'+i]||m['categoria'+i]);
 if(!p.entry&&/^(true|1)$/i.test(String(m['PostoRiservato'+n]??m['postoRiservato'+n])))p.entry='Q';
 return p;
 }).filter(p=>p.name));
 const absent=[1,2].map(n=>/^(true|1)$/i.test(String(m['IsAssente'+n]??m['isAssente'+n])));
 const score=fitpScore(m.Risultato||m.risultato)||(absent[0]!==absent[1]?'W/O':'');
 const winner=[m.PrimoTeamVincitore??m.primoTeamVincitore,m.SecondoTeamVincitore??m.secondoTeamVincitore].map(x=>x===true||x===1||x==="1"||x==="true");
 if(score==='W/O'&&absent[0]!==absent[1]&&!winner.some(Boolean))winner[absent.indexOf(false)]=true;
 const turn=Number(m.Turno||m.turno);
 const roundLabel=/inizial/i.test(phase)?'Tabellone iniziale':/intermedi/i.test(phase)?'Tabellone intermedio':
 /final|unico/i.test(phase)&&turn>0?(['F','SF','QF','1/8'][max-turn]||turn+'° turno'):'';
 const retired=score!=='W/O'&&[1,2].some(n=>/^(true|1)$/i.test(String(m['IsRitirato'+n]??m['isRitirato'+n])));
 return {...link,position:Number(m.Posizione||m.posizione)||0,retired,roundLabel,reserved:[1,2].map(n=>/^(true|1)$/i.test(String(m['PostoRiservato'+n]??m['postoRiservato'+n]))),teams,score,win:winner[0]===winner[1]?-1:winner.indexOf(true),date:day(m.DataPartita||m.Data||m.dataPartita),round:clean(m.Turno||m.turno||m.DescrizioneTurno||m.descrizioneTurno||m.NomeTurno||m.nomeTurno||m.RoundName),native:clean(m.IdPartita||m.idPartita)};
 });
 // FITP assigns the seed to the pair, sometimes on only one participant.
 for(const g of rows)for(const team of g.teams)sharePairSeed(team);
 // Keep participant data local to one section. Never transfer across namesakes.
 const groups=new Map();
 for(const g of rows)for(const p of g.teams.flat()){
  const k=name(p.name);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(p);
 }
 for(const group of groups.values()){
  const ids=new Set(group.map(p=>p.drawCard).filter(Boolean));
  for(const p of group){
   const peers=ids.size<=1?group:group.filter(q=>p.drawCard&&p.drawCard===q.drawCard);
   for(const field of ['entry','seed','fitpRanking']){
    const values=new Set(peers.map(q=>q[field]).filter(Boolean));
    if(!p[field]&&values.size===1)p[field]=[...values][0];
   }
  }
 }
 for(const group of groups.values())for(const p of group)delete p.drawCard;
 return rows;
 });
}
const key=team=>name(team.map(x=>x.name).join(' '));
function fits(raw,team,games,g){
 const s=norm(raw);if(/^Q\d*$/.test(s))return team.some(p=>p.entry===s||s==='Q'&&/^Q\d*$/.test(p.entry));
 const options=raw.split(/\s+(?:o|oppure)\s+/i).map(x=>name(person(x).name));
 if(options.length===1)return options.includes(key(team));
 if(g.position&&Number(g.round)>1&&team.length===1){
  const branch=drawBranch(g,g.teams.indexOf(team),games,options.length);
  if(branch&&branchMatches(raw,branch))return true;
 }
 return options.length===2&&options.includes(key(team))&&games.some(x=>x.tournamentId===g.tournamentId&&x.phaseId===g.phaseId&&x.win>=0&&x.teams.every(t=>options.includes(key(t)))&&key(x.teams[x.win])===key(team));
}
function alternatives(raw){return raw.split(/\s+(?:o|oppure)\s+/i).map(x=>x.trim()).filter(Boolean)}
// Expand only the requested side of this exact phase. An assigned name or
// completed result prunes eliminated players, even when the PDF is unchanged.
function drawBranch(g,i,games,limit){
 const round=Number(g.round),team=g.teams[i];
 if(!g.position||!g.phaseId||!Number.isInteger(round)||round<1||limit<1)return null;
 const prev=round>1?games.filter(x=>x.phaseId===g.phaseId&&x.tournamentId===g.tournamentId&&Number(x.round)===round-1&&x.position===2*g.position-1+i):[];
 const slot={players:team,reserved:g.reserved?.[i],depth:0};
 if(prev.length!==1||limit===1)return team.length||slot.reserved?{leaves:[slot],live:[slot]}:null;
 const h=prev[0];
 const children=[0,1].map(side=>drawBranch(h,side,games,limit-1));
 if(children.some(v=>!v))return team.length||slot.reserved?{leaves:[slot],live:[slot]}:null;
 const leaves=children.flatMap(v=>v.leaves);
 if(leaves.length>limit)return null;
 const pool=h.win>=0&&h.score?children[h.win].live:children.flatMap(v=>v.live);
 if(team.length&&!pool.some(v=>key(v.players)===key(team)||v.reserved&&!v.players.length))return null;
 const live=team.length?[slot]:pool.map(v=>({...v,depth:v.depth+(h.win>=0&&h.score?0:1)}));
 return {leaves,live};
}
function branchMatches(raw,branch){
 const choices=alternatives(raw),leaves=branch.leaves.slice();
 if(choices.length!==leaves.length)return false;
 // Bind named players before assigning generic qualifier placeholders.
 choices.sort((a,b)=>Number(/^q\d*$/i.test(a))-Number(/^q\d*$/i.test(b)));
 for(const v of choices){
  const idx=leaves.findIndex(x=>/^q\d*$/i.test(v)?x.reserved||x.players.some(p=>/^Q\d*$/.test(p.entry)):key(x.players)===name(person(v).name));
  if(idx<0)return false;
  leaves.splice(idx,1);
 }
 return true;
}
function locateFuture(s,games){
 if(!/singolare/i.test(s.category)||![s.a,s.b].some(v=>alternatives(v).length>1))return null;
 const matches=[];
 for(const g of games){
  if(!g.position||!g.phaseId||!acceptsSlot(g.categoryCode,s)||g.score||g.date&&g.date!==s.date||Number(g.round)<2)continue;
  for(const order of [[s.a,s.b],[s.b,s.a]]){
   const branches=order.map((raw,i)=>{
    const count=alternatives(raw).length;
    if(count===1)return fits(raw,g.teams[i],games,g)?[{players:g.teams[i],depth:0}]:null;
    const branch=drawBranch(g,i,games,count);
    return branch&&branchMatches(raw,branch)?branch.live:null;
   });
   if(branches.every(Boolean))matches.push({g,branches,sides:branches.map(b=>b.flatMap(v=>v.players)),order});
  }
 }
 return matches.length===1?matches[0]:null;
}
export function phaseComplete(rows){
 const last=Math.max(0,...rows.map(g=>Number(g.round)||0));
 const finals=rows.filter(g=>Number(g.round)===last);
 return last>0&&finals.length===1&&finals.every(g=>g.win>=0&&!!g.score);
}
export function bindProfiles(detail,games,owners){
 const ids=new Map();
 function add(n,id){const k=name(n);if(!k||!/^\d{6,12}$/.test(String(id||'')))return;
 if(!ids.has(k))ids.set(k,new Set());ids.get(k).add(String(id));}
 const official=new Set(),ages=new Map();
 for(const t of detail.Tournaments||[]){
  const age=String(t.TournamentDescription||'').match(/\b(?:under|u)\s*(10|12|14|16|18)\b(?!\s*[/,&-]\s*(?:u|\d))/i)?.[1];
  if(!age||!/^singolare/i.test(t.TournamentDescription))continue;
  for(const p of t.Participants||[])if(p.MembershipCard){
   const id=String(p.MembershipCard);ages.set(id,Math.min(+age,ages.get(id)||99));
  }
 }
 for(const t of detail.Tournaments||[])for(const p of t.Participants||[])if(p.Name&&p.Surname){official.add(name(p.Name+' '+p.Surname));add(p.Name+' '+p.Surname,p.MembershipCard);}
 for(const p of owners)if(!official.has(name(p.name)))add(p.name,p.membershipCard);
 for(const g of games)for(const p of g.teams.flat()){
 const set=ids.get(name(p.name));if(set?.size>1)p.ambiguous=true;p.profileId=set?.size===1?[...set][0]:'';if(ages.has(p.profileId))p.entryAge='U'+ages.get(p.profileId);
 }
}
// Use only a unique native draw. Never infer a new seed from a previous section.
function pendingFitpMarks(games,slot,owner,own,other){
 const phase=norm(slot.category).match(/\b(INIZIALE|INTERMEDIO|FINALE|UNICO)\b/)?.[1];
 const found=[];
 for(const g of games){
  if(!g.phaseId||!acceptsSlot(g.categoryCode,slot)||g.date&&g.date!==slot.date)continue;
  if(phase&&!norm([g.phase,g.shortPhase,g.roundLabel].join(' ')).split(' ').includes(phase))continue;
  for(const i of [0,1]){
   const p=g.teams[i][0];
   if(!p||g.teams[i].length!==1||p.ambiguous)continue;
   if(p.profileId&&owner.membershipCard?p.profileId!==String(owner.membershipCard):name(p.name)!==name(person(own).name))continue;
   const opp=g.teams[1-i];
   if(opp.length&&!fits(other,opp,games,g))continue;
   found.push({g,p});
  }
 }
 if(!found.length||new Set(found.map(({g})=>g.phaseId)).size!==1)return {};
 const unique=k=>{const values=new Set(found.map(({p})=>p[k]).filter(Boolean));return values.size===1?[...values][0]:null};
 return {playerSeed:unique('seed'),playerEntryType:unique('entry')||'',drawUrl:found[0].g.url};
}
export function pendingDrawRound(games,slot,owner){
 if(!slot.date || !owner.membershipCard || !/singolare/i.test(slot.category))return '';
 const matches=games.filter(g=>g.date===slot.date && /^S[MF]/.test(g.categoryCode) &&
   acceptsSlot(g.categoryCode,slot) && g.teams.some(team=>team.length===1 && !team[0].ambiguous &&
   String(team[0].profileId||team[0].drawCard||'')===String(owner.membershipCard)));
 return matches.length===1 ? matches[0].roundLabel || '' : '';
}
export function project(t,players,slots,games,onlyScheduled=false){
 const identities=new Map();
 for(const p of players){
  const k=p.membershipCard?'card:'+p.membershipCard:'id:'+p.id;
  if(!identities.has(k))identities.set(k,new Map());
  identities.get(k).set(p.id,p);
 }
 const aliases=new Map();
 players=[...identities.values()].map(group=>{
  const [first,...rest]=group.values();aliases.set(first.id,rest);
  return {...first,aliases:[...first.aliases||[],...rest.flatMap(p=>[p.name,...p.aliases||[]])]};
 });
 const out=new Map(),used=new Set();
 const emit=(g,slot)=>{
 const {a,b,category,...timing}=slot||{};
 for(const side of [0,1]){
 const team=sharePairSeed(g.teams[side]),opp=sharePairSeed(g.teams[1-side]);
 for(const p of team){
 if(p.ambiguous)continue;
 const found=players.filter(x=>p.profileId&&x.membershipCard?String(x.membershipCard)===p.profileId:[x.name,...x.aliases||[]].some(n=>name(n)===name(p.name)));if(found.length!==1)continue;
 const owner=found[0],id=['fitp',t.competitionId,g.phaseId,g.native||[g.round,...g.teams.map(key)].join('|')].join('_');
 const win=g.win>=0&&!!g.score?g.win===side:undefined,partners=team.filter(x=>x!==p);
 const row={fitpDrawMatch:g.native?g.phaseId+'|'+g.native:'',sides:g.teams.map(team=>team.map(({name,profileId,fitpRanking,entryAge})=>({name,...(entryAge?{entryAge}:{}),profileId:profileId||'',fitpRanking:fitpRanking||''}))),ownSide:side,roundLabel:g.roundLabel,opponentFitpRankings:opp.map(x=>x.fitpRanking||''),partnerFitpRankings:partners.map(x=>x.fitpRanking||''),opponentSourceIds:opp.map(x=>x.profileId||''),partnerSourceIds:partners.map(x=>x.profileId||''),fitpStart:t.startDate,fitpEnd:t.endDate,...timing,id,matchId:id,circuit:'fitp',source:'fitp_oop',competitionId:t.competitionId,playerId:owner.id,playerName:owner.name,tournamentName:t.name,date:slot?.date||g.date,drawUrl:g.url,event:g.categoryCode,draw:g.category,round:g.round,matchType:g.categoryCode.startsWith('D')?'doubles':'singles',opponent:opp.map(x=>x.name).join(' / '),partner:partners.map(x=>x.name).join(' / '),playerEntryType:p.entry,playerSeed:p.seed,opponentEntryTypes:opp.map(x=>x.entry),opponentSeeds:opp.map(x=>x.seed),partnerEntryTypes:partners.map(x=>x.entry),partnerSeeds:partners.map(x=>x.seed),retirementChecked:true,retired:g.retired===true,walkover:g.score==='W/O',status:g.score==='W/O'?'walkover':g.score?'completed':'scheduled',score:g.score,result:g.score,scorePerspective:'winner',won:win,advances:win,outcomeConfirmed:win!==undefined};
 out.set(owner.id+'|'+id,row);
 }
 }
 };
 for(const s of slots){
 const candidates=games.filter(g=>(!g.date||g.date===s.date)&&acceptsSlot(g.categoryCode,s)&&g.teams.every(t=>t.length&&!t.some(p=>/^(bye|q\d*)$/i.test(p.name)))&&[0,1].some(i=>fits(s.a,g.teams[i],games,g)&&fits(s.b,g.teams[1-i],games,g)));
 if(candidates.length===1){const g=candidates[0];used.add(g);emit(g,s);continue;}
 const future=locateFuture(s,games);
 for(const [own,other] of [[s.a,s.b],[s.b,s.a]]){
 const idx=future?.order.indexOf(own);
 const possible=alternatives(own).length>1;
 if(possible&&!future)continue;
 for(const option of (possible?future.sides[idx].map(p=>p.name):alternatives(own))){
 if(/^q\d*$/i.test(option))continue;
 const participant=future?.sides[idx]?.find(p=>name(p.name)===name(person(option).name));
 if(future&&(!participant||participant.ambiguous))continue;
 const found=players.filter(p=>participant?.profileId&&p.membershipCard?participant.profileId===String(p.membershipCard):[p.name,...p.aliases||[]].some(n=>name(n)===name(person(option).name)));
 if(found.length!==1)continue;
 const owner=found[0],id=['fitp_pending',t.competitionId,s.date,s.court,s.courtMatchNumber].join('_');
 const {a,b,category,...timing}=s;
 const winsNeeded=future?.branches[idx].find(v=>v.players.includes(participant))?.depth||0;
 const knownOther=future?.g.teams[1-idx];
 const liveOther=future?.branches[1-idx];
 const options=liveOther?liveOther.map(v=>v.players[0]?.name||'Q'):[...new Set(alternatives(other).map(x=>/^q$/i.test(x)?'Q':x))];
 const futureFields=future?{playerSeed:participant.seed||null,playerEntryType:participant.entry||'',
 opponentSeeds:liveOther.map(v=>v.players[0]?.seed||null),
 opponentEntryTypes:liveOther.map(v=>v.players[0]?.entry||(v.reserved?'Q':'')),fitpDrawMatch:future.g.native?future.g.phaseId+'|'+future.g.native:'',opponentSourceIds:liveOther.map(v=>v.players[0]?.profileId||''),opponentFitpRankings:liveOther.map(v=>v.players[0]?.fitpRanking||''),round:future.g.round,roundLabel:future.g.roundLabel,drawUrl:future.g.url,...(possible&&winsNeeded?{conditionalFitp:true,condition:winsNeeded===1?'In caso di vittoria nel turno precedente':'In caso di vittoria nei '+winsNeeded+' turni precedenti'}:{})}:{};
 const unresolved=!knownOther?.length&&/^(?:q\d*|bye)$/i.test(other);
 const open=/^q\d*$/i.test(other)?games.flatMap(g=>{
 if(!acceptsSlot(g.categoryCode,s)||g.date&&g.date!==s.date)return [];
 return [0,1].flatMap(i=>{
 const p=g.teams[i][0];
 if(!p||g.teams[i].length!==1||p.ambiguous||name(p.name)!==name(person(own).name)||p.profileId&&owner.membershipCard&&p.profileId!==String(owner.membershipCard))return [];
 if(!g.reserved?.[1-i]||g.teams[1-i].length)return [];
 return [{fitpDrawMatch:g.native?g.phaseId+"|"+g.native:"",round:g.round,roundLabel:g.roundLabel,drawUrl:g.url,playerSeed:p.seed,playerEntryType:p.entry,opponentEntryTypes:['Q']}];
 });
 }):[];
 const marks=!future&&!open.length&&/singolare/i.test(category)?pendingFitpMarks(games,s,owner,own,other):{};
 out.set(owner.id+'|'+id,{...timing,...marks,...(open.length===1?open[0]:{}),...futureFields,roundLabel:futureFields.roundLabel||(open.length===1?open[0].roundLabel:undefined)||(!future && !open.length ? pendingDrawRound(games,s,owner) : undefined),id,matchId:id,source:'fitp_oop',circuit:'fitp',competitionId:t.competitionId,tournamentName:t.name,playerId:owner.id,playerName:owner.name,event:category,draw:category,opponent:unresolved?'Avversario da definire':options.join(' oppure '),...(options.length>1?{opponentOptions:options}:{}),opponentPending:true,status:'scheduled',matchType:/doppio/i.test(category)?'doubles':'singles'});
 }
 }
 }
 if(!onlyScheduled)for(const g of games)if(!used.has(g)&&g.score&&g.teams.every(t=>t.length&&!t.some(p=>/^(bye|q\d*)$/i.test(p.name))))emit(g,null);
 return [...out.values()].flatMap(m=>[m,...(aliases.get(m.playerId)||[]).map(p=>({...m,playerId:p.id,playerName:p.name}))]);
}

export function liveCatalog(entries,today){
 const map=new Map();
 for(const t of entries){
  if(!scope(t,today))continue;
  const competitionId=clean(t.sourceCompetitionId||t.competitionId||t.guid).toUpperCase();
  if(!/^[A-F0-9]{8}-(?:[A-F0-9]{4}-){3}[A-F0-9]{12}$/.test(competitionId))throw Error('invalid FITP catalog ID');
  map.set(competitionId,{...t,competitionId});
 }
 return [...map.values()];
}
export function mergeSlot(slots,conflicts,s){
 const k=[s.date,s.court,s.courtMatchNumber].join('|'),prev=slots.get(k);
 if(conflicts.has(k))return false;
 if(prev&&['a','b','time','followedBy','notBefore','afterRest','category'].some(f=>norm(prev[f])!==norm(s[f]))){
  slots.delete(k);conflicts.add(k);return false;
 }
 slots.set(k,s);return true;
}

// Exact official no-play documents verified by native ID, filename and bytes.
// A replacement PDF must be parsed normally; unknown empty PDFs still fail.
export function excludedOopPdf(competitionId,file,sha256){
 const versions={
  'AE3025E8-4AB2-4E1C-81E3-5E4AA048EFAC':'0dd3eae1b675fcbf14d1fd5f1cfaf2b475e225790cd6f6734cd611c6d72ab2d4',
  '718EF2DE-C633-474C-B60C-4108D13A1061':'278aa3ac253a6ed605a2187609491c9863964536a05f7213a968fd07d59ea939',
  '45C4B175-59AF-49AF-8B6E-539D1B1E3EB6':'56a7131b084a05f020ceae1d08b370d6b514cb3a3f4fd32de107e9ed1912ea44'
 };
 const id=String(competitionId).toUpperCase();
 if(Object.hasOwn(versions,id)&&file==='orariodigioco_20270101.pdf'&&sha256===versions[id])return {date:'2027-01-01',reason:'official_no_play_holiday'};
 return null;
}

export function activeFiles(files,today){
 return [...new Set(files)].filter(file=>!day(file)||day(file)>=today).sort((a,b)=>day(a).localeCompare(day(b)));
}
export function reuseClosed(section,stamp,now){
 return section?.HasWinner===true&&stamp>0&&now>=stamp&&now-stamp<6*3600000;
}
export async function fullPass(queue,workers,acquire,halt){
 const pending=queue.slice(),retry=[],done=new Set(),failed=new Set(),attempted=new Set();
 async function drain(list,second){
  async function lane(i){
   while(list.length&&!halt()){
    const t=list.shift(),id=t.competitionId;
    attempted.add(id);
    const ok=await acquire(t,i,second);
    if(ok){done.add(id);failed.delete(id);}
    else{failed.add(id);if(!second)retry.push(t);}
   }
  }
  await Promise.all(Array.from({length:workers},(_,i)=>lane(i)));
 }
 await drain(pending,false);
 const retries=retry.length;
 await drain(retry,true);
 return {targets:queue.length,attempted:attempted.size,done:done.size,errors:failed.size,failed:[...failed],retried:retries-retry.length,deferred:pending.length,remaining:queue.length-done.size};
}

// Reserve one start at a time, even when several lanes finish together.
export function fitpGate({now=Date.now,wait=ms=>new Promise(r=>setTimeout(r,ms)),halt}){
 let next=0,interval=500,bad=0,tail=Promise.resolve(),reason='';
 function before(){
  const turn=tail.then(async()=>{
   if(reason||halt())throw Error(reason?'FITP paused':'budget');
   if(next>now())await wait(next-now());
   if(reason||halt())throw Error(reason?'FITP paused':'budget');
   next=now()+interval;
  });
  tail=turn.catch(()=>{});return turn;
 }
 function record(status,valid){
  if(status===403||status===429){reason='HTTP '+status;return;}
  if(valid){bad=0;return;}
  interval=Math.min(2000,interval*2);
  next=Math.max(next,now()+interval);
  if(++bad>=5)reason='repeated invalid responses';
 }
 return {before,record,reason:()=>reason};
}

export function splitLive(targets,state,n){
 const groups=Array.from({length:n},()=>[]),loads=groups.map(()=>0);
 const cost=t=>state[t.competitionId]?.cost||3;
 for(const t of [...targets].sort((a,b)=>cost(b)-cost(a)||a.competitionId.localeCompare(b.competitionId))){
  const i=loads.indexOf(Math.min(...loads));groups[i].push(t);loads[i]+=cost(t);
 }
 return groups;
}
export function acceptsSlot(code,slot){
 const cat=norm(slot.category),age=cat.match(/\bU(?:NDER)?\s*(\d+)/)?.[1];
 if(!/^[SD][MFX]\d*$/.test(code))return true;
 return (!/DOPPIO/.test(cat)||code[0]==='D')&&(!/SINGOLARE/.test(cat)||code[0]==='S')&&
 (!/FEMMIN/.test(cat)||code[1]==='F')&&(!/MASCH/.test(cat)||code[1]==='M')&&
 (!age||code.length===2||code.slice(2)===age);
}
export function updateSchedule(old,current,today){
 return [...old.filter(s=>s.date<today),...current.filter(s=>s.date>=today)];
}
