// Read-only coverage of the same personal projections used by the app.
const groups=['main','others'];
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function summarizeObservedCoverage(snapshots,{checkedAt=new Date().toISOString()}={}){
 const allPlayers=new Set(),allLoaded=new Set(),allPresences=new Set(),allTournaments=new Set(),byGroup={},byCircuit=new Map();
 let incomplete=false;
 for(const group of groups){
  const data=snapshots.find(s=>s?.group===group);
  if(!data||!Array.isArray(data.membershipIds)||!Array.isArray(data.players)||!Array.isArray(data.tournaments)||data.membershipIds.some(id=>typeof id!=='string'||!id))throw Error('observed_coverage_incomplete');
  const members=new Set(data.membershipIds),loaded=new Set(data.players.map(p=>p?.id).filter(id=>members.has(id))),presences=new Set(),tournaments=new Set();
  for(const id of members)allPlayers.add(id);
  for(const id of loaded)allLoaded.add(id);
  if(loaded.size!==members.size)incomplete=true;
  for(const row of data.tournaments){
   if(!row||!loaded.has(row.playerId))continue;
   const circuit=String(row.circuit||'other').toLowerCase();
   let native=String(row.competitionId||row.itfTournamentKey||row.teTournamentId||row.calendarEventId||row.id||'').trim();
   if(!native){incomplete=true;continue;}
   if(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(native))native=native.toUpperCase();
   const tournament=JSON.stringify([circuit,native]),presence=JSON.stringify([row.playerId,circuit,native]);
   presences.add(presence);tournaments.add(tournament);allPresences.add(presence);allTournaments.add(tournament);
   if(!byCircuit.has(circuit))byCircuit.set(circuit,{players:new Set(),presences:new Set(),tournaments:new Set()});
   const bucket=byCircuit.get(circuit);bucket.players.add(row.playerId);bucket.presences.add(presence);bucket.tournaments.add(tournament);
  }
  byGroup[group]={players:members.size,loadedPlayers:loaded.size,presences:presences.size,tournaments:tournaments.size};
 }
 return {status:incomplete?'incomplete':'complete',checkedAt,players:allPlayers.size,loadedPlayers:allLoaded.size,presences:allPresences.size,tournaments:allTournaments.size,groups:byGroup,circuits:Object.fromEntries([...byCircuit].map(([key,b])=>[key,{players:b.players.size,presences:b.presences.size,tournaments:b.tournaments.size}]))};
}

export async function loadObservedCoverage(loadGroup){
 const snapshots=await Promise.all(groups.map(async group=>{
  const data=await loadGroup(group);
  if(data?.group!==group)throw Error('observed_coverage_group_mismatch');
  return data;
 }));
 return summarizeObservedCoverage(snapshots);
}

export function renderObservedCoverage(data){
 const rows=groups.map(group=>{const x=data.groups[group];return `<tr><td>${group==='main'?'TCL':'Altri'}</td><td>${esc(x.players)}</td><td>${esc(x.presences)}</td><td>${esc(x.tournaments)}</td></tr>`}).join('');
 const stamp=new Date(data.checkedAt).toLocaleString('it-IT',{timeZone:'Europe/Rome'});
 return `<p>Giocatori osservati: <b>${esc(data.players)}</b></p><p>Presenze giocatore–torneo: <b>${esc(data.presences)}</b></p><p>Tornei distinti: <b>${esc(data.tournaments)}</b></p><table><thead><tr><th>Gruppo</th><th>Giocatori</th><th>Presenze</th><th>Tornei distinti</th></tr></thead><tbody>${rows}</tbody></table><p class="muted">Include TCL e Altri, con i giocatori attualmente osservati. Le presenze condivise fra i gruppi sono contate una volta nel totale. Lettura del ${esc(stamp)}.</p>${data.status==='complete'?'':`<p class="pill warn">Copertura parziale: profili disponibili ${esc(data.loadedPlayers)}/${esc(data.players)}. Alcuni dati non sono ancora disponibili.</p>`}`;
}

export function attachObservedCoverage(html){
 html=html.replace('Rimane questa versione fino al prossimo aggiornamento manuale. Stati e freschezza si riferiscono a questa lettura.','Workflow, stati e freschezza si riferiscono alla lettura salvata. Copertura viene aggiornata separatamente sui giocatori osservati.');
 const old=/<section class="card"><h2>Copertura<\/h2>[\s\S]*?<\/section>/;
 const previous=html.match(old)?.[0]||'';
 const period=previous.match(/<p>Dal:[\s\S]*?<\/p>/)?.[0]||'';
 const statusAt=previous.indexOf('<p>Stato complessivo:');
 const status=statusAt<0?'':previous.slice(statusAt).replace(/<\/section>$/,'');
 const panel='<section class="card" id="admin-observed-coverage"><h2>Copertura</h2>'+period+'<button type="button" id="admin-coverage-refresh">Aggiorna copertura</button><div id="admin-coverage-content" aria-live="polite"><p>Caricamento copertura corrente…</p></div>'+status+'</section>';
 if(html.includes('id="admin-observed-coverage"'))return html;
 return old.test(html)?html.replace(old,panel):html.replace('</nav>','</nav>'+panel);
}

export const OBSERVED_COVERAGE_CLIENT=`(()=>{
 const host=document.getElementById('admin-coverage-content'),button=document.getElementById('admin-coverage-refresh');
 if(!host||!button)return;
 let pending=false;
 async function load(){
  if(pending)return;pending=true;button.disabled=true;
  try{
   const response=await fetch('/admin/coverage',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(60000)});
   if(!response.ok)throw Error('coverage_unavailable');
   const body=await response.json();if(typeof body.html!=='string')throw Error('coverage_invalid');host.innerHTML=body.html;
  }catch{host.textContent='Copertura corrente non disponibile. Usa Aggiorna copertura per riprovare.';}
  finally{pending=false;button.disabled=false;}
 }
 button.addEventListener('click',load);
 window.addEventListener('pageshow',event=>{if(event.persisted)load();});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')load();});
 load();
})();`;
