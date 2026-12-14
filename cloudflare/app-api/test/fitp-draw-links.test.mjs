import test from 'node:test';
import assert from 'node:assert/strict';
import {fitpCategoryCode,fitpDrawLinks,loadFitpDrawLinks} from '../lib/fitp-draw-links.mjs';
const id='A62D829E-687A-4DC8-A2F8-FBEFEB690167';
const p1='CFE780A3-8CF2-4684-A51D-B1B3B0EECA0C',p2='EDAC2D97-1957-4081-852F-3D490CF411A3';
const section=(code,name)=>({SectionCode:code,SectionDescription:name,CompetitionId:id});
const singles={TournamentId:111,Gender:'M',IsDoubleTournament:false,TournamentDescription:'Singolare Maschile Under 14',Sections:[section(p1,'TABELLONE INIZIALE'),section(p2,'TABELLONE INTERMEDIO')]};
const doubles={TournamentId:222,Gender:'F',IsDoubleTournament:true,TournamentDescription:'Doppio Femminile Under 14',Sections:[section(p1,'TABELLONE FINALE')]};
test('SM14 has phase suffixes; a category with one draw has only DF14',()=>{
 const rows=fitpDrawLinks({Tournaments:[singles,doubles]},id);
 assert.deepEqual(rows.map(r=>r.label),['SM14 INIZIALE','SM14 FINALE','DF14']);
 assert.match(rows[0].url,new RegExp('tournamentId=111&phaseId='+p1));assert.match(rows[1].url,new RegExp('phaseId='+p2));assert.match(rows[2].url,/tournamentId=222/);
 assert.equal(rows[2].phase,'TABELLONE FINALE');
});
test('age is never guessed from a list of admitted ages and official phase details remain',()=>{
 assert.equal(fitpCategoryCode({...doubles,TournamentDescription:'Doppio Femminile Open',CategoryAge:'U12,U14,U16'}),'DF');
 assert.equal(fitpCategoryCode({...doubles,TournamentDescription:'Doppio Femminile',CategoryAge:'U14'}),'DF14');
 const t=structuredClone(singles);t.Sections[0].SectionDescription='TABELLONE INIZIALE - 4 CATEGORIA';assert.equal(fitpDrawLinks({Tournaments:[t]},id)[0].label,'SM14 INIZIALE');
});
test('duplicates, foreign competition IDs, invalid phases and round robin are not mislinked',()=>{
 const t=structuredClone(singles);t.Sections.push(t.Sections[0],{...t.Sections[0],SectionCode:'invalid'},{...t.Sections[0],CompetitionId:p2},{...t.Sections[0],IsGroup:1});assert.equal(fitpDrawLinks({Tournaments:[t]},id).length,2);
});
test('one official detail request, validated identity and explicit upstream failure',async()=>{
 let calls=0;const data=await loadFitpDrawLinks(id,async(url,options)=>{calls++;assert.match(url,/competizione\/dettaglio$/);assert.deepEqual(JSON.parse(options.body),{competitionUid:id});return Response.json({CompetitionUid:id,Tournaments:[doubles]})});assert.equal(calls,1);assert.equal(data.draws[0].label,'DF14');
 await assert.rejects(loadFitpDrawLinks('invalid',()=>{throw Error('no network')}),{status:400});
 await assert.rejects(loadFitpDrawLinks(id,async()=>Response.json({CompetitionUid:p2,Tournaments:[]})),/mismatch/);
 await assert.rejects(loadFitpDrawLinks(id,async()=>new Response('',{status:503})),/unavailable/);
 assert.deepEqual((await loadFitpDrawLinks(id,async()=>Response.json({Tournaments:[]}))).draws,[]);
});

test('compact uppercase phases remove embedded codes and number intermediate draws',()=>{
 const p3='431BF89A-ABB9-4A27-A510-8295F3549C22',p4='10A93D8F-13AD-4DAD-94B7-526FCA9F0ED7';
 const t={...singles,TournamentDescription:'Singolare Maschile Under 12',Sections:[section(p1,'smu12_tabellone iniziale_n.c. 4.1'),section(p2,'smu12_tabellone intermedio 4.1 3.5'),section(p3,'smu12_tabellone intermedio 3.4 2.8'),section(p4,'smu12_tabellone finale')]};
 const rows=fitpDrawLinks({Tournaments:[t]},id);
 assert.deepEqual(rows.map(r=>r.label),['SM12 INIZIALE','SM12 INTERMEDIO 1','SM12 INTERMEDIO 2','SM12 FINALE']);
 assert.deepEqual(rows.map(r=>new URL(r.url).searchParams.get('phaseId')),[p1,p2,p3,p4]);
 assert.equal(rows[0].phase,'smu12_tabellone iniziale_n.c. 4.1');
 assert.equal(fitpDrawLinks({Tournaments:[{...t,Sections:[t.Sections[2]]}]},id)[0].label,'SM12');
});
test('two draws always display INIZIALE and FINALE without changing phase IDs',()=>{
 const t={...singles,Sections:[section(p1,'TABELLONE INTERMEDIO - 4 CATEGORIA'),section(p2,'TABELLONE FINALE')]};
 const rows=fitpDrawLinks({Tournaments:[t]},id);
 assert.deepEqual(rows.map(r=>r.label),['SM14 INIZIALE','SM14 FINALE']);
 assert.deepEqual(rows.map(r=>r.phaseId),[p1,p2]);assert.equal(rows[0].phase,'TABELLONE INTERMEDIO - 4 CATEGORIA');
});
test('optional public phase participants include both doubles partners and cache successful phase reads',async()=>{
 const {fitpDrawParticipants}=await import('../lib/fitp-draw-links.mjs');
 const body={results:[{partite:[{Nome1:'First Player',NumeroTessera1:'100',Nome12:'Partner Player',NumeroTessera12:'200',Nome2:'Other Player',NumeroTessera2:'300',Nome22:'Other Partner',NumeroTessera22:'400'}]}]};
 assert.equal(fitpDrawParticipants(body).length,4);assert.equal(fitpDrawParticipants(JSON.stringify(body)).length,4);assert.equal(fitpDrawParticipants({error:'unavailable'}),null);
 let details=0,phases=0;const fetcher=async(url)=>{if(url.endsWith('/dettaglio')){details++;return Response.json({Tournaments:[doubles]});}phases++;assert.match(url,new RegExp('phaseId='+p1));return Response.json(body);};
 const result=await loadFitpDrawLinks(id,fetcher,{withParticipants:true});assert.equal(result.draws[0].participantsLoaded,true);assert.equal(result.draws[0].participants.length,4);
 await loadFitpDrawLinks(id,fetcher,{withParticipants:true});assert.equal(details,2);assert.equal(phases,1);
 await loadFitpDrawLinks(id,fetcher);assert.equal(phases,1,'catalogue-only requests must not acquire participants');
});
test('failed phase acquisition cannot certify an empty participant list',async()=>{
 const local={...singles,TournamentId:991234};const result=await loadFitpDrawLinks(id,async url=>url.endsWith('/dettaglio')?Response.json({Tournaments:[local]}):new Response('',{status:502}),{withParticipants:true});
 assert.ok(result.draws.every(row=>row.participantsLoaded!==true));
});
test('real Rungg public endpoint needs FITP origin and tolerates noncomparable public card values',async()=>{
 const {readFile}=await import('node:fs/promises'),fixture=JSON.parse(await readFile(new URL('./fixtures/fitp-rungg-draw-participants.json',import.meta.url),'utf8'));
 const fetcher=async(url,init={})=>{
  if(url.endsWith('/dettaglio'))return Response.json(fixture);
  assert.equal(init.headers.Origin,'https://www.fitp.it');assert.match(init.headers.Referer,/www.fitp.it\/Tornei/);assert.match(init.headers['User-Agent'],/CourtWatch/);
  return Response.json(fixture.phases[new URL(url).searchParams.get('phaseId')]);
 };
 const result=await loadFitpDrawLinks(fixture.competitionId,fetcher,{withParticipants:true});assert.equal(result.draws.length,9);assert.equal(result.participantsComplete,true);
 const phases=word=>result.draws.filter(row=>row.participants.some(p=>p.name.includes(word))).map(row=>row.phaseId);
 assert.deepEqual(phases('BRAMBILLA'),['B4AA3059-5EE9-44E3-BD0D-626FEDB724B4','43CF07BA-5F5A-439A-9657-1C03F67D4DA8']);assert.deepEqual(phases('GALBIATI'),['43CF07BA-5F5A-439A-9657-1C03F67D4DA8']);
 assert.ok(result.draws.flatMap(row=>row.participants).every(p=>p.membershipCardComparable===false));
 const {fitpDrawParticipants}=await import('../lib/fitp-draw-links.mjs');assert.equal(fitpDrawParticipants(fixture.unavailableBody),null);
 const ambiguous=fitpDrawParticipants({results:[{partite:[{Nome1:'Mario Rossi',NumeroTessera1:'1',Nome2:'Rossi Mario',NumeroTessera2:'2'}]}]});assert.ok(ambiguous.every(p=>p.nameAmbiguous));
});

test('official detail sends the FITP origin and browser request contract',async()=>{
 let calls=0;
 const result=await loadFitpDrawLinks(id,async(url,init)=>{
  calls++;assert.match(url,/\/api\/v3\/puc\/competizione\/dettaglio$/);
  assert.equal(init.method,'POST');assert.equal(init.headers['Content-Type'],'application/json');assert.equal(init.headers.Accept,'application/json');assert.equal(init.headers.Origin,'https://www.fitp.it');assert.equal(init.headers.Referer,'https://www.fitp.it/Tornei/Ricerca-tornei');assert.match(init.headers['User-Agent'],/CourtWatch/);
  assert.deepEqual(JSON.parse(init.body),{competitionUid:id});
  return Response.json({CompetitionUid:id,Tournaments:[singles]});
 });
 assert.equal(calls,1);assert.equal(result.draws.length,2);
});
test('upstream HTTP status remains visible in diagnostics without changing the original request',async()=>{
 await assert.rejects(loadFitpDrawLinks(id,async()=>new Response('',{status:403})),/fitp_unavailable_http_403/);
});

test('empty 204 and malformed 200 retry at most twice before a valid detail',async()=>{
 let calls=0;const delays=[];
 const result=await loadFitpDrawLinks(id,async()=>{
  calls++;return calls===1?new Response(null,{status:204}):calls===2?new Response('<html>unavailable</html>'):Response.json({CompetitionUid:id,Tournaments:[singles]});
 },{wait:async ms=>delays.push(ms)});
 assert.equal(calls,3);assert.deepEqual(delays,[500,1000]);assert.equal(result.draws.length,2);
});
test('persistent invalid or empty official responses fail safely after three requests',async()=>{
 for(const body of ['   ','<html>private upstream body</html>','{']){
  let calls=0;await assert.rejects(loadFitpDrawLinks(id,async()=>{calls++;return new Response(body)},{wait:async()=>{}}),error=>{
   assert.equal(error.message,body.trim()?'fitp_detail_invalid_json':'fitp_detail_empty_response');assert.doesNotMatch(error.message,/private|html/);return true;
  });assert.equal(calls,3);
 }
});
test('authorization, wrong identity and wrong schema are not retried',async()=>{
 for(const response of [()=>new Response('',{status:403}),()=>Response.json({CompetitionUid:p2,Tournaments:[]}),()=>Response.json({error:'unavailable'})]){
  let calls=0;await assert.rejects(loadFitpDrawLinks(id,async()=>{calls++;return response()},{wait:async()=>{throw Error('must not wait')}}));assert.equal(calls,1);
 }
});


test('paced CLI reads seven phases sequentially beyond the ordinary twenty second budget',async t=>{
 let clock=1800000000000,active=0,peak=0,calls=0;
 t.mock.method(Date,'now',()=>clock);
 const sections=Array.from({length:7},(_,i)=>section('12345678-1234-4234-8234-'+String(i+1).padStart(12,'0'),'TABELLONE INTERMEDIO '+i));
 const result=await loadFitpDrawLinks(id,async url=>{
  if(url.endsWith('/dettaglio'))return Response.json({CompetitionUid:id,Tournaments:[{...singles,TournamentId:987654,Sections:sections}]});
  active++;peak=Math.max(peak,active);calls++;await Promise.resolve();clock+=10000;active--;
  return Response.json({Results:[]});
 },{withParticipants:true,participantConcurrency:1,participantBudgetMs:600000});
 assert.equal(calls,7);assert.equal(peak,1);assert.equal(result.participantsComplete,true);
});

test('reuse saved phases without refetching; legacy evidence gaps are explicit for new players',async()=>{
 const tournament={...singles,TournamentId:777555};
 const catalogue=fitpDrawLinks({Tournaments:[tournament]},id),card='1234567890';let phases=0;
 const fetcher=async url=>{if(url.endsWith('/dettaglio'))return Response.json({Tournaments:[tournament]});phases++;return Response.json({Results:[]});};
 const first=await loadFitpDrawLinks(id,fetcher,{withParticipants:true,knownDraws:[{...catalogue[0],playerCards:[card]}],selectedCards:[card]});
 assert.equal(phases,1);assert.equal(first.draws[0].participantsReused,true);assert.equal(first.participantsComplete,true);
 const second=await loadFitpDrawLinks(id,fetcher,{withParticipants:true,knownDraws:catalogue.map(row=>({...row,playerCards:[card]})),selectedCards:[card]});
 assert.equal(phases,1);assert.ok(second.draws.every(row=>row.participantsReused));
 const third=await loadFitpDrawLinks(id,fetcher,{withParticipants:true,knownDraws:catalogue.map(row=>({...row,playerCards:[card]})),selectedCards:[card,'9999999999']});
 assert.equal(phases,1);assert.equal(third.participantsComplete,false);assert.ok(third.draws.every(row=>row.legacyEvidenceMissing&&row.unresolvedCards.includes('9999999999')));
});
test('all phases beyond 48 are examined when time permits',async()=>{
 const Sections=Array.from({length:53},(_,i)=>section('abcdef12-1234-4234-8234-'+String(i).padStart(12,'0'),'Phase '+i));let phases=0;
 const result=await loadFitpDrawLinks(id,async url=>{if(url.endsWith('/dettaglio'))return Response.json({Tournaments:[{...singles,TournamentId:777666,Sections}]});phases++;return Response.json({Results:[]});},{withParticipants:true});
 assert.equal(phases,53);assert.equal(result.participantsComplete,true);
});

test('closed historical phase coverage avoids repeated negative searches but discovers new phases and new selected cards',async()=>{
 const known=fitpDrawLinks({Tournaments:[singles]},id),first=known[0],cards=['1234567890','9999999999'];let loads=0;
 const fetcher=async url=>url.endsWith('/dettaglio')?Response.json({Tournaments:[singles]}):(loads++,Response.json({Results:[]}));
 const result=await loadFitpDrawLinks(id,fetcher,{withParticipants:true,knownDraws:[{...first,playerCards:[cards[0]]}],checkedPhases:{[first.url]:cards},selectedCards:cards});
 assert.equal(loads,known.length-1);assert.equal(result.draws[0].participantsReused,true);assert.equal(result.participantsComplete,true);
 const next=await loadFitpDrawLinks(id,fetcher,{withParticipants:true,knownDraws:[{...first,playerCards:[cards[0]]}],checkedPhases:Object.fromEntries(known.map(row=>[row.url,cards])),selectedCards:[...cards,'5555555555']});
 assert.equal(loads,known.length-1);assert.equal(next.participantsComplete,false);assert.ok(next.draws.every(row=>row.unresolvedCards.includes('5555555555')));
});
