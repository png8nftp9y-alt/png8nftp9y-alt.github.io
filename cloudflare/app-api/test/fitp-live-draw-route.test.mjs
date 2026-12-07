import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import worker from '../src/index.js';
const id='6844878B-20BB-4033-8511-0C27C81BFBFE',phase='B1840F49-A849-4212-B7CF-E227DFE51C93';
test('opening a tournament retrieves current official FITP links without reading R2',async()=>{
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async(url,init)=>{calls++;assert.match(url,/competizione\/dettaglio$/);assert.equal(JSON.parse(init.body).competitionUid,id);return Response.json({CompetitionUid:id,Tournaments:[{TournamentId:213466,TournamentDescription:'Singolare Maschile Under 14',Gender:'M',IsDoubleTournament:false,Sections:[{SectionCode:phase,CompetitionId:id,SectionDescription:'TABELLONE INIZIALE'}]}]});};
 try{
  const response=await worker.fetch(new Request('https://courtwatch.example/app/api/fitp-draw-links?competitionId='+id,{headers:{'Cf-Access-Authenticated-User-Email':'federico181099@gmail.com'}}),{DB:{prepare(){return{bind(){return this},async first(){return null}}}},ARCHIVE:{get(){throw Error('must not use R2 for FITP draw links')}}});
  assert.equal(response.status,200);assert.equal(calls,1);const data=await response.json();assert.equal(data.draws[0].phaseId,phase);assert.match(data.draws[0].url,/tournamentId=213466/);
 }finally{globalThis.fetch=original;}
});
test('the added archive acquisition workflow and runtime dependency are removed',async()=>{
 await assert.rejects(fs.access(new URL('../../../.github/workflows/courtwatch-fitp-draw-archive.yml',import.meta.url)),{code:'ENOENT'});
 const source=await fs.readFile(new URL('../src/index.js',import.meta.url),'utf8');assert.doesNotMatch(source,/readFitpDrawArchive|fitp-draw-archive\.mjs/);
});
