import {createHash} from 'node:crypto';
import {discoverDraws} from './tennis-europe-draw-walkovers.mjs';
import {absoluteDrawLinks} from './tennis-europe-source-discovery.mjs';
import {CUTOFF,VERSION} from './tennis-europe-designation-archive.mjs';
const BASE='https://te.tournamentsoftware.com';
const hash=s=>createHash('sha256').update(s).digest('hex');
const clean=s=>String(s||'').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const attribute=(s,k)=>s.match(new RegExp('(?:^|\\s)'+k+'=["\\\']([^"\\\']*)','i'))?.[1]||'';
const norm=s=>clean(s).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const scope=s=>{const code=clean(s).match(/\b[BG][SD]\d{2}\b/i)?.[0]?.toUpperCase(),phase=/qualif/i.test(s)?'Q':/main draw/i.test(s)?'MD':'';return code&&phase?code+'|'+phase:'';};

// Read raw documents afresh; never count a stored designation as its own evidence.
export function reconcileDesignations(snapshot){
 const issues=[],expected=new Map(),totals={drawsExpected:0,drawsStored:0,participantsExpected:0,participantsStored:0,source:{Q:0,LL:0,WC:0,seed:0},stored:{Q:0,LL:0,WC:0,seed:0}};
 const add=(drawId,id,name,seed,entryType)=>{
  const key=drawId+'|'+id,old=expected.get(key);
  if(old&&(seed&&old.seed&&seed!==old.seed||entryType&&old.entryType&&entryType!==old.entryType))issues.push({reason:'source_designation_conflict',drawId,playerId:id});
  expected.set(key,{drawId,id,name,seed:seed||old?.seed||null,entryType:entryType||old?.entryType||''});
 };
 const documents=snapshot.documents||[],inventory=new Map();
 for(const doc of documents){
  if(doc.sha256!==hash(doc.html||''))issues.push({reason:'source_document_hash_mismatch',url:doc.url});
  if(/\/draws(?:\?|$)|\/draws\.aspx\?/i.test(doc.url))for(const d of discoverDraws(absoluteDrawLinks(doc.html,doc.url),snapshot.competitionId))inventory.set(d.number,d);
 }
 totals.drawsExpected=inventory.size;totals.drawsStored=snapshot.draws?.length||0;
 if(snapshot.status==='awaiting_publication'){
  const explicit=documents.some(d=>/no draws (?:available|found)|draws (?:are )?not (?:yet )?published|no draws have been/i.test(clean(d.html)));
  return {version:VERSION,status:explicit&&!inventory.size&&!issues.length?'awaiting_publication':'incomplete',counts:totals,issues:explicit&&!inventory.size?issues:[...issues,{reason:'unpublished_state_unverified'}]};
 }
 if(!inventory.size)issues.push({reason:'source_inventory_missing'});
 for(const [drawId,target] of inventory){
  const draw=(snapshot.draws||[]).find(d=>d.drawId===drawId);
  if(!draw){issues.push({reason:'draw_missing',drawId});continue;}
  if(!draw.pages?.length)issues.push({reason:'draw_source_pages_missing',drawId});
  for(const page of draw.pages||[]){
   if(page.sourceHash!==hash(page.sourceHtml||''))issues.push({reason:'draw_page_hash_mismatch',drawId});
   if(!documents.some(d=>d.url===page.sourceUrl&&d.sha256===page.sourceHash))issues.push({reason:'draw_page_without_source_document',drawId});
   const links=[...String(page.sourceHtml||'').matchAll(/<a\b[^>]*(?:data-player-id=["'][^"']+["']|href=["'][^"']*(?:player\.aspx|player-profile\/)[^"']*["'])[^>]*>[\s\S]*?<\/a>/gi)];
   for(const link of links){
    const opening=link[0].slice(0,link[0].indexOf('>')+1),href=attribute(opening,'href').replace(/&amp;/g,'&');
    let id=attribute(opening,'data-player-id');try{id ||=new URL(href,BASE).searchParams.get('player')||'';}catch{}
    if(!id){issues.push({reason:'source_participant_without_id',drawId});continue;}
    const markers=[...clean(link[0]).matchAll(/[\[(]\s*(\d{1,2}|Q|LL|WC)\s*[\])]/gi)].map(m=>m[1].toUpperCase());
    const seeds=[...new Set([...markers.filter(m=>/^\d+$/.test(m)).map(Number),Number(attribute(opening,'data-seed')||attribute(opening,'data-seeding'))].filter(n=>Number.isInteger(n)&&n>0))];
    const types=[...new Set([...markers.filter(m=>/^(Q|LL|WC)$/.test(m)),attribute(opening,'data-entry-type').toUpperCase(),attribute(opening,'data-entry').toUpperCase()].filter(v=>/^(Q|LL|WC)$/.test(v)))];
    if(seeds.length>1||types.length>1)issues.push({reason:'source_marker_conflict',drawId,playerId:id});
    const value=link[0].match(/<span\b[^>]*class=["'][^"']*nav-link__value[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1]||link[0];
    add(drawId,id,clean(value).replace(/\s*[\[(]\s*(?:\d{1,2}|Q|LL|WC)\s*[\])]/gi,'').trim(),seeds[0],types[0]);
   }
  }
  if(draw.event!==target.event)issues.push({reason:'draw_event_mismatch',drawId});
 }
 // Independently enumerate the official seed rows and require a unique draw/phase.
 for(const doc of documents.filter(d=>/\/seeds\.aspx\?/i.test(d.url))){
  for(const table of doc.html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)){
   let event='';
   for(const row of table[0].matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)){
    if(/<th\b/i.test(row[0])){event=clean(row[0]);continue;}
    const cells=[...row[0].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)],seed=Number(clean(cells[0]?.[1]));
    if(!Number.isInteger(seed)||seed<1||seed>99)continue;
    const targets=[...inventory.values()].filter(d=>scope(event)&&scope(d.event)===scope(event));
    if(targets.length!==1){issues.push({reason:'source_seed_scope_ambiguous',event,seed});continue;}
    const drawId=targets[0].number;
    for(const link of row[0].matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)){
     let id=attribute(link[0],'data-player-id');try{id ||=new URL(attribute(link[0],'href').replace(/&amp;/g,'&'),BASE).searchParams.get('player')||'';}catch{}
     const name=clean(link[0]),same=[...expected.values()].filter(p=>p.drawId===drawId&&(id?p.id===id:norm(p.name)===norm(name)));
     if(same.length!==1){issues.push({reason:'source_seed_participant_unresolved',drawId,name});continue;}
     add(drawId,same[0].id,same[0].name,seed,'');
    }
   }
  }
 }
 const stored=new Map();
 for(const draw of snapshot.draws||[])for(const p of draw.participants||[]){const key=draw.drawId+'|'+p.id;if(stored.has(key))issues.push({reason:'duplicate_stored_participant',drawId:draw.drawId,playerId:p.id});stored.set(key,p);}
 totals.participantsExpected=expected.size;totals.participantsStored=stored.size;
 for(const [key,p] of expected){
  if(p.seed)totals.source.seed++;if(p.entryType)totals.source[p.entryType]++;
  const actual=stored.get(key);
  if(!actual){issues.push({reason:'participant_missing',drawId:p.drawId,playerId:p.id});continue;}
  if(actual.seed!==p.seed||actual.entryType!==p.entryType)issues.push({reason:'designation_mismatch',drawId:p.drawId,playerId:p.id,expected:{seed:p.seed,entryType:p.entryType},stored:{seed:actual.seed,entryType:actual.entryType}});
 }
 for(const [key,p] of stored){if(p.seed)totals.stored.seed++;if(p.entryType)totals.stored[p.entryType]++;if(!expected.has(key))issues.push({reason:'participant_without_source',key});}
 if(snapshot.status!=='captured'||snapshot.issues?.length)issues.push({reason:'acquisition_not_complete',details:snapshot.issues||[]});
 return {version:VERSION,status:issues.length?'incomplete':'verified',counts:totals,issues};
}

export function summarizeDesignations({catalog,map,reports,today,now=new Date().toISOString()}){
 const issues=[],records=new Map(),present=new Set(),pending=[],missing=[],failed=[],stale=[];
 for(const report of reports){
  if(report.version!==VERSION||!Number.isInteger(report.shard)||report.shard<0||report.shard>15||present.has(report.shard)){issues.push({reason:'invalid_or_duplicate_shard',shard:report.shard});continue;}
  present.add(report.shard);
  for(const [id,t] of Object.entries(report.tournaments||{})){if(records.has(id))issues.push({reason:'duplicate_tournament',competitionId:id});records.set(id,t);}
 }
 for(let shard=0;shard<16;shard++)if(!present.has(shard))issues.push({reason:'shard_report_missing',shard});
 if(map.designationInventory!==true||map.status!=='tennis_europe_sharded_tournament_map_complete'||map.coverageFrom>CUTOFF||map.coverageUntil<'2099-12-31'||map.errors?.length)issues.push({reason:'full_range_official_inventory_not_verified',coverageFrom:map.coverageFrom});
 if(!map.generatedAt||Date.parse(now)-Date.parse(map.generatedAt)>24*3600000||!Number.isFinite(Date.parse(map.generatedAt)))issues.push({reason:'official_inventory_stale_or_undated'});
 const expected=new Map(Object.values(catalog).filter(t=>t.endDate>=CUTOFF).map(t=>[t.competitionId,t]));for(const t of map.tournaments||[])if(t.endDate>=CUTOFF)expected.set(t.competitionId,t);
 if(!expected.size)issues.push({reason:'empty_expected_inventory'});
 const counts={tournamentsExpected:expected.size,tournamentsVerified:0,awaitingPublication:0,notYetRead:0,incomplete:0,stale:0,source:{Q:0,LL:0,WC:0,seed:0},stored:{Q:0,LL:0,WC:0,seed:0},drawsExpected:0,drawsStored:0,participantsExpected:0,participantsStored:0};
 for(const [id,t] of expected){
  const record=records.get(id),audit=record?.reconciliation;
  if(!record){missing.push(id);continue;}
  if(t.endDate>=today&&(!Number.isFinite(Date.parse(record.checkedAt))||Date.parse(now)-Date.parse(record.checkedAt)>24*3600000)){stale.push(id);continue;}
  if(record.status==='awaiting_publication'&&audit?.status==='awaiting_publication'&&audit.version===VERSION&&!audit.issues?.length&&t.startDate>today){pending.push(id);continue;}
  if(audit?.status!=='verified'||audit.version!==VERSION||record.status!=='captured'||audit.issues?.length){failed.push({competitionId:id,issues:audit?.issues||record.issues||[{reason:'reconciliation_missing'}]});continue;}
  counts.tournamentsVerified++;
  for(const kind of ['source','stored'])for(const label of ['Q','LL','WC','seed'])counts[kind][label]+=audit.counts[kind][label];
  for(const key of ['drawsExpected','drawsStored','participantsExpected','participantsStored'])counts[key]+=audit.counts[key];
 }
 counts.awaitingPublication=pending.length;counts.notYetRead=missing.length;counts.incomplete=failed.length;counts.stale=stale.length;
 const complete=issues.length===0&&!missing.length&&!failed.length&&!stale.length&&counts.tournamentsVerified+pending.length===expected.size;
 return {version:VERSION,cutoff:CUTOFF,generatedAt:now,status:complete?'verified_published_sources':'incomplete',counts,issues,missing,failed,stale,awaitingPublication:pending,limitation:'Verifies published sources and supported layouts in the official discovered inventory; unpublished future draws remain pending, never counted as acquired.'};
}
