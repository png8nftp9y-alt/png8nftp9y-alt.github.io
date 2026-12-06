import {createHash} from 'node:crypto';
import {discoverDraws} from './tennis-europe-draw-walkovers.mjs';
import {absoluteDrawLinks} from './tennis-europe-source-discovery.mjs';
import {loadDrawResultPages} from './tennis-europe-draw-results.mjs';

export const CUTOFF = '2025-12-18';
export const VERSION = 1;
const BASE = 'https://te.tournamentsoftware.com';
const hash = value => createHash('sha256').update(value).digest('hex');
const decode = value => String(value || '').replace(/&amp;/gi, '&').replace(/&nbsp;|&#160;/gi, ' ').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&#(x?[0-9a-f]+);/gi, (_, n) => String.fromCodePoint(n[0].toLowerCase() === 'x' ? parseInt(n.slice(1),16) : parseInt(n,10)));
const text = value => decode(String(value || '').replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const attr = (source, name) => decode(source.match(new RegExp('(?:^|\\s)' + name + '=["\\\']([^"\\\']*)', 'i'))?.[1] || '');
const nameKey = value => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// The archive never promotes a designation between draw IDs, phases or disciplines.
export function parseDesignationLink(link) {
  const open = link.slice(0, link.indexOf('>') + 1);
  const nameHtml = link.match(/<span\b[^>]*class=["'][^"']*nav-link__value[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] || link;
  const visible = text(link), markers = [...visible.matchAll(/[\[(]\s*(\d{1,2}|Q|LL|WC)\s*[\])]/gi)].map(m => m[1].toUpperCase());
  const seedAttr = attr(open, 'data-seed') || attr(open, 'data-seeding');
  const entryAttr = (attr(open, 'data-entry-type') || attr(open, 'data-entry')).toUpperCase();
  const seeds = [...new Set([...markers.filter(m => /^\d+$/.test(m)), ...(/^\d{1,2}$/.test(seedAttr) ? [seedAttr] : [])].map(Number))];
  const types = [...new Set([...markers.filter(m => /^(Q|LL|WC)$/.test(m)), ...(/^(Q|LL|WC)$/.test(entryAttr) ? [entryAttr] : [])])];
  const href = attr(open, 'href');
  let id = attr(open, 'data-player-id');
  if (!id && href) {try { id = new URL(href, BASE).searchParams.get('player') || ''; } catch {}}
  const name = text(nameHtml).replace(/\s*[\[(]\s*(?:\d{1,2}|Q|LL|WC)\s*[\])]/gi, '').trim();
  return {id, name, nationality:attr(open, 'data-nationality-id'), seed:seeds[0] || null, entryType:types[0] || '', conflict:seeds.length > 1 || types.length > 1, sourceText:visible};
}

export function parseDrawDesignations({html, competitionId, drawId, event, sourceUrl}) {
  const participants = new Map(), issues = [], observations = [];
  const links = [...String(html).matchAll(/<a\b[^>]*(?:data-player-id=["'][^"']+["']|href=["'][^"']*(?:player\.aspx|player-profile\/)[^"']*["'])[^>]*>[\s\S]*?<\/a>/gi)];
  for (const link of links) {
    const p = parseDesignationLink(link[0]);
    if (!p.id || !p.name) {issues.push({reason:'participant_identity_missing', sourceText:p.sourceText}); continue;}
    if (p.conflict) issues.push({reason:'conflicting_inline_designations', playerId:p.id});
    const key = String(p.id), previous = participants.get(key);
    if (previous && (previous.seed && p.seed && previous.seed !== p.seed || previous.entryType && p.entryType && previous.entryType !== p.entryType || nameKey(previous.name) !== nameKey(p.name))) issues.push({reason:'conflicting_draw_participant', playerId:p.id});
    const observation = {sourceUrl, sourceHash:hash(link[0]), sourceHtml:link[0], sourceText:p.sourceText};
    observations.push(observation);
    participants.set(key, {...p, seed:p.seed || previous?.seed || null, entryType:p.entryType || previous?.entryType || '', evidence:[...(previous?.evidence || []), observation]});
  }
  // Retain every document, including unsupported layouts; do not certify empty shells.
  const recognized = /\bjs-bracket\b|\bmatch__row\b|\bMonrad\b/i.test(html);
  if (!recognized) issues.push({reason:'unsupported_draw_layout'});
  if (!participants.size) issues.push({reason:'no_draw_participants'});
  const markerCount = [...text(html).matchAll(/[\[(]\s*(\d{1,2}|Q|LL|WC)\s*[\])]/gi)].length;
  const capturedMarkers = observations.reduce((n, o) => n + [...o.sourceText.matchAll(/[\[(]\s*(\d{1,2}|Q|LL|WC)\s*[\])]/gi)].length, 0);
  if (markerCount > capturedMarkers) issues.push({reason:'designation_markers_outside_player_links', markerCount, capturedMarkers});
  return {competitionId, drawId:String(drawId), event, status:issues.length ? 'incomplete' : 'captured', participants:[...participants.values()], issues, sourceUrl, sourceHash:hash(html), sourceHtml:html};
}

export function tournamentQueue(catalog, today, previous = {}, {mode='continuous', shard=0, total=16} = {}) {
  return Object.values(catalog).filter(t => /^\d{4}-\d{2}-\d{2}$/.test(t.endDate || '') && t.endDate >= CUTOFF).sort((a,b) => a.competitionId.localeCompare(b.competitionId)).filter(t => parseInt(hash(t.competitionId.toUpperCase()).slice(0,8),16) % total === shard).filter(t => {
    const old = previous[t.competitionId];
    // Historical failures are retried; completed historical reads are retained. Current/future events are always revisited.
    return mode === 'backfill' || t.endDate >= today || old?.version !== VERSION || old?.status !== 'captured' || old?.reconciliation?.status !== 'verified';
  }).sort((a,b) => String(previous[a.competitionId]?.checkedAt || '').localeCompare(String(previous[b.competitionId]?.checkedAt || '')) || a.competitionId.localeCompare(b.competitionId));
}


export function parseSeedLists(html, targets) {
  const lists = [], issues = [];
  const eventKey = value => {
    const v=text(value).toUpperCase(), code=v.match(/\b[BG][SD]\d{2}\b/)?.[0];
    const phase=/QUALIF/i.test(v)?'Q':/MAIN DRAW/i.test(v)?'MD':'';
    return code && phase ? code+'|'+phase : '';
  };
  for (const table of String(html).matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)) {
    let event='';
    for (const row of table[0].matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
      if (/<th\b/i.test(row[0])) {event=text(row[0]); continue;}
      const cells=[...row[0].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
      const seed=Number(text(cells[0]?.[1] || ''));
      if (!Number.isInteger(seed) || seed < 1 || seed > 99) continue;
      const players=[...row[0].matchAll(/<a\b[^>]*(?:data-player-id=["'][^"']+["']|href=["'][^"']*(?:player\.aspx|player-profile\/)[^"']*["'])[^>]*>[\s\S]*?<\/a>/gi)].map(m=>parseDesignationLink(m[0]));
      const key=eventKey(event), matching=key?targets.filter(t=>eventKey(t.event)===key):[];
      const entry={event, seed, players, drawIds:matching.map(t=>t.number), sourceHtml:row[0], sourceHash:hash(row[0])};
      lists.push(entry);
      if (!players.length || players.some(p=>!p.name) || matching.length !== 1) issues.push({reason:'seed_list_draw_scope_unresolved', event, seed});
    }
  }
  if(!lists.length && !/no seed(?:s|ed players)?(?: available| found| have been| published)?|seed(?:s|ing)? (?:are )?not (?:yet )?published/i.test(text(html)))issues.push({reason:'seed_list_layout_or_empty_state_unverified'});
  return {lists, issues};
}

export async function acquireTournamentDesignations(tournament, get, today) {
  const competitionId = tournament.competitionId, documents = [], draws = [], issues = [];
  const read = async (url, headers) => {const html = await get(url, headers); if (/name=["']CookiePurposes|Verify you are human|404\s*-\s*Page not found/i.test(html)) throw Error('official_document_unavailable'); documents.push({url, sha256:hash(html), html}); return html;};
  let listingUrl = `${BASE}/tournament/${competitionId}/draws`, listing = '';
  try {listing = await read(listingUrl);} catch { /* The legacy inventory is independently checked below. */ }
  let targets = discoverDraws(absoluteDrawLinks(listing, listingUrl), competitionId);
  if (!targets.length) {listingUrl = `${BASE}/sport/draws.aspx?id=${competitionId}`; listing = await read(listingUrl); targets = discoverDraws(absoluteDrawLinks(listing, listingUrl), competitionId);}
  if (!targets.length) {
    // Absence of links alone is not proof of an unpublished draw.
    const explicit = /no draws (?:available|found)|draws (?:are )?not (?:yet )?published|no draws have been/i.test(text(listing));
    return {version:VERSION, competitionId, tournamentName:tournament.tournamentName, startDate:tournament.startDate, endDate:tournament.endDate, checkedAt:new Date().toISOString(), status:explicit && tournament.startDate > today ? 'awaiting_publication' : 'incomplete', draws, documents, issues:explicit && tournament.startDate > today ? [] : [{reason:'draw_inventory_unverified'}]};
  }
  for (const target of targets) {
    try {
      const shell = await read(target.url), action = shell.match(/<form\b[^>]*action=["']([^"']*\/(?:GetDrawContent|GetMatchesContent)[^"']*)/i)?.[1];
      let pages = [{url:target.url, html:shell}];
      if (action) {
        const endpoint = new URL(decode(action), BASE), prefix = `/tournament/${competitionId}/draw/${target.number}/`.toLowerCase();
        if (endpoint.origin !== BASE || !['getdrawcontent','getmatchescontent'].some(name => endpoint.pathname.toLowerCase() === prefix + name)) throw Error('unexpected_draw_endpoint');
        const headers = {'x-requested-with':'XMLHttpRequest', referer:target.url};
        const html = await read(endpoint.href, headers);
        pages = /GetMatchesContent/i.test(action) ? await loadDrawResultPages({competitionId, drawId:target.number, get:read, initialHtml:html, initialUrl:endpoint.href}) : [{url:endpoint.href, html}];
      }
      const parsed = pages.map(page => parseDrawDesignations({...page, competitionId, drawId:target.number, event:target.event, sourceUrl:page.url}));
      const participants = new Map();
      for (const page of parsed) for (const p of page.participants) {
        const old = participants.get(p.id);
        if (old && (old.seed && p.seed && old.seed !== p.seed || old.entryType && p.entryType && old.entryType !== p.entryType)) issues.push({reason:'conflicting_paginated_designations', drawId:target.number, playerId:p.id});
        participants.set(p.id, {...p, seed:p.seed || old?.seed || null, entryType:p.entryType || old?.entryType || '', evidence:[...(old?.evidence || []), ...p.evidence]});
      }
      draws.push({drawId:target.number, event:target.event, sourceUrl:target.url, participants:[...participants.values()], pages:parsed.map(({participants,...page}) => page), status:parsed.every(p => p.status === 'captured') ? 'captured' : 'incomplete'});
      issues.push(...parsed.flatMap(page => page.issues.map(issue => ({...issue, drawId:target.number}))));
    } catch (error) {issues.push({reason:'draw_acquisition_failed', drawId:target.number, error:String(error.message)});}
  }
  // Supplemental pages are preserved as evidence, never assigned across draw IDs.
  let seedLists=[];
  for (const kind of ['seeds','acceptancelist']) {
    try {const html=await read(`${BASE}/sport/${kind}.aspx?id=${competitionId}`); if(kind==='seeds'){const parsed=parseSeedLists(html,targets);seedLists=parsed.lists;issues.push(...parsed.issues);}} catch (error) {issues.push({reason:kind+'_acquisition_failed', error:String(error.message)});}
  }
  for (const list of seedLists.filter(list=>list.drawIds.length===1)) {
    const draw=draws.find(draw=>draw.drawId===list.drawIds[0]);
    if(!draw)continue;
    for(const source of list.players){
      const candidates=draw.participants.filter(p=>source.id?p.id===source.id:nameKey(p.name)===nameKey(source.name));
      if(candidates.length!==1){issues.push({reason:'seed_list_participant_unresolved',drawId:draw.drawId,playerName:source.name});continue;}
      const p=candidates[0];
      if(p.seed && p.seed!==list.seed){issues.push({reason:'seed_list_conflict',drawId:draw.drawId,playerId:p.id});continue;}
      p.seed=list.seed;
      p.evidence.push({sourceUrl:`${BASE}/sport/seeds.aspx?id=${competitionId}`,sourceHash:list.sourceHash,sourceHtml:list.sourceHtml,event:list.event});
    }
  }
  return {version:VERSION, competitionId, tournamentName:tournament.tournamentName, startDate:tournament.startDate, endDate:tournament.endDate, checkedAt:new Date().toISOString(), status:issues.length || draws.length !== targets.length ? 'incomplete' : 'captured', expectedDraws:targets.length, draws, seedLists, documents, issues};
}
