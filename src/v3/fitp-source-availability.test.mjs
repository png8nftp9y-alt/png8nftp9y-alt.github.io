import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fitpParticipantFailure,requireAvailableFitpDetail,FITP_DETAIL_UNAVAILABLE_MESSAGE} from './fitp-source-availability.mjs';
import {validateFitpParticipantResponse} from './fitp-history-continuity.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';

for(const value of [null,undefined,[]])test(`official empty detail is unavailable (${JSON.stringify(value)})`,async()=>{
 let error;try{requireAvailableFitpDetail(value)}catch(e){error=e;}
 const absent=await fitpParticipantFailure(error,'ABC');
 assert.equal(absent.reason,'official_detail_currently_unavailable');
 assert.equal(absent.officialMessage,FITP_DETAIL_UNAVAILABLE_MESSAGE);
});
for(const status of [404,410])test(`explicit source absence ${status} is recorded`,async()=>{
 const result=await fitpParticipantFailure(Object.assign(Error('source'),{status}),'ABC');
 assert.equal(result.httpStatus,status);
});
for(const status of [403,429,500,503])test(`HTTP ${status} remains an acquisition error`,async()=>{
 assert.equal(await fitpParticipantFailure(Object.assign(Error('source'),{status}),'ABC'),null);
});
for(const detail of [{},{CompetitionUid:'OTHER',Tournaments:[]},{CompetitionUid:'ABC',Tournaments:[{Participants:{}}]}])test(`malformed nonempty response remains an error (${JSON.stringify(detail)})`,async()=>{
 let error;try{validateFitpParticipantResponse(requireAvailableFitpDetail(detail),'ABC')}catch(e){error=e;}
 assert.equal(error.message,'fitp_participant_response_invalid');
 assert.equal(await fitpParticipantFailure(error,'ABC'),null);
});
test('timeouts remain acquisition errors',async()=>assert.equal(await fitpParticipantFailure(Error('timeout'),'ABC'),null));
test('a valid detail is returned unchanged',()=>{
 const detail={CompetitionUid:'ABC',Tournaments:[]};
 assert.equal(validateFitpParticipantResponse(requireAvailableFitpDetail(detail),'ABC'),detail);
});

for(const [retained,status] of [[false,404],[true,404],[false,204],[true,204],[true,200]])test(`discovery preserves cache and distinguishes failure (retained=${retained}, status=${status})`,async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'fitp-absence-'));
 try{
  await fs.mkdir(path.join(root,'src/v3'),{recursive:true});
  await fs.mkdir(path.join(root,'dist/v3'),{recursive:true});
  await fs.mkdir(path.join(root,'history'),{recursive:true});
  for(const name of ['discover-fitp.mjs','fitp-history-continuity.mjs','fitp-source-availability.mjs','fitp-subscription-dates.mjs'])await fs.copyFile(new URL(name,import.meta.url),path.join(root,'src/v3',name));
  const id='TEST-ABSENT',cached={};
  for(const fixed of ['25C6CC33-AE3A-447E-A55B-FBE66FBAFC80','B3110C9E-C6E4-4DE6-A9A3-BAB9B1341D47'])cached[fixed]={participants:[],fetchedAt:new Date().toISOString()};
  const old={participants:[{membershipCard:'123',full1:'Test Player',draw:'U12'}],fetchedAt:'2020-01-01',venueName:'Club',address:'Via',tournamentName:'Past evidence'};
  if(retained)cached[id]=old;
  await fs.writeFile(path.join(root,'players.json'),JSON.stringify({players:[{id:'p',name:'Test Player',circuits:['FITP'],membershipCard:'123'}]}));
  await fs.writeFile(path.join(root,'dist/v3/source_fitp_tournaments.json'),JSON.stringify({tournaments:[{circuit:'fitp',competitionId:id,sourceCode:'1',startDate:'2099-01-01',endDate:'2099-01-02'}]}));
  await fs.writeFile(path.join(root,'history/fitp_participant_cache.json.gz'),gzipSync(JSON.stringify({tournaments:cached})));
  await fs.writeFile(path.join(root,'mock.mjs'),`globalThis.fetch=async()=>({ok:${status<300},status:${status},text:async()=> ${status===204?"''":"'{}'"}});`);
  const result=spawnSync(process.execPath,['--import','./mock.mjs','src/v3/discover-fitp.mjs'],{cwd:root,env:{...process.env,FITP_MIN_CATALOG:'1'},encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  const out=JSON.parse(await fs.readFile(path.join(root,'dist/v3/source_fitp_entries.json'),'utf8'));
  assert.equal(out.errors.length,status===200?1:0);assert.equal(out.officiallyUnavailable,status===200?0:1);
  assert.equal(out.entries.length,retained?1:0);
  const saved=JSON.parse(gunzipSync(await fs.readFile(path.join(root,'history/fitp_participant_cache.json.gz'))));
  assert.deepEqual(saved.tournaments[id],retained?old:undefined);
  if(status===204){
   await fs.writeFile(path.join(root,'mock.mjs'),`globalThis.fetch=async()=>({ok:true,status:200,text:async()=>JSON.stringify({CompetitionUid:'TEST-ABSENT',Tournaments:[{Participants:[{MembershipCard:'123',Name:'Test',Surname:'Player'}]}]})});`);
   const recovered=spawnSync(process.execPath,['--import','./mock.mjs','src/v3/discover-fitp.mjs'],{cwd:root,env:{...process.env,FITP_MIN_CATALOG:'1'},encoding:'utf8'});
   assert.equal(recovered.status,0,recovered.stderr);
   const next=JSON.parse(await fs.readFile(path.join(root,'dist/v3/source_fitp_entries.json'),'utf8'));
   assert.equal(next.officiallyUnavailable,0);assert.equal(next.errors.length,0);assert.equal(next.entries.length,1);
  }

 }finally{await fs.rm(root,{recursive:true,force:true});}
});
