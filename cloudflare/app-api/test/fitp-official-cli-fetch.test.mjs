import test from 'node:test';import assert from 'node:assert/strict';
import {fitpOfficialCliFetch} from '../lib/fitp-official-cli-fetch.mjs';
import {loadFitpDrawLinks} from '../lib/fitp-draw-links.mjs';
const id='19022DB1-3EFF-416F-8939-695F3C1ED4E7',url='https://dp-myfit-test-function-v2.azurewebsites.net/api/v3/puc/competizione/dettaglio',init={method:'POST',headers:{'Content-Type':'application/json',Authorization:'private'},body:JSON.stringify({competitionUid:id})};
test('valid direct JSON needs no second request',async()=>{
 const f=fitpOfficialCliFetch({fetcher:async()=>Response.json({Tournaments:[]}),exec:()=>{throw Error('must not call')}});assert.deepEqual(await(await f(url,init)).json(),{Tournaments:[]});
});
test('empty native response falls back to bounded curl with identical ID and safe headers',async()=>{
 const metrics={};let calls=0;
 const f=fitpOfficialCliFetch({metrics,fetcher:async()=>new Response(null,{status:204}),exec:async(command,args,options)=>{
  calls++;assert.equal(command,'curl');assert.equal(args.at(-1),url);assert.equal(args[args.indexOf('--data-binary')+1],init.body);assert.doesNotMatch(args.join(' '),/Authorization|private/);assert.equal(options.timeout,17000);assert.equal(options.maxBuffer,4*1024*1024);return{stdout:JSON.stringify({CompetitionUid:id,Tournaments:[]})+'\n200'};
 }});
 const result=await loadFitpDrawLinks(id,f);assert.equal(calls,1);assert.deepEqual(result.draws,[]);assert.deepEqual(metrics,{fallbackAttempts:1,fallbackJsonResponses:1});
});
test('non-FITP requests, HTTP errors and valid wrong-schema JSON do not use curl',async()=>{
 for(const [u,response] of [['https://api.cloudflare.com/test',new Response('')],[url,new Response('',{status:403})],[url,Response.json({error:'upstream'})]]){
  const f=fitpOfficialCliFetch({fetcher:async()=>response,exec:()=>{throw Error('must not call')}});assert.equal(await f(u,init),response);
 }
});
test('both transports empty fail after bounded retries and retain precise error',async()=>{
 let calls=0;const f=fitpOfficialCliFetch({fetcher:async()=>new Response(''),exec:async()=>{calls++;return{stdout:'\n200'}}});
 await assert.rejects(loadFitpDrawLinks(id,f,{wait:async()=>{}}),/fitp_detail_empty_response/);assert.equal(calls,3);
});
test('curl failures leak no body or command and preserve original invalid-response error',async()=>{
 const f=fitpOfficialCliFetch({fetcher:async()=>new Response(''),exec:async()=>{throw Error('private command body')}});
 await assert.rejects(loadFitpDrawLinks(id,f,{wait:async()=>{}}),error=>error.message==='fitp_detail_empty_response');
});
test('fallback identity is validated and cannot replace another competition',async()=>{
 const f=fitpOfficialCliFetch({fetcher:async()=>new Response(''),exec:async()=>({stdout:JSON.stringify({CompetitionUid:'wrong',Tournaments:[]})+'\n200'})});
 await assert.rejects(loadFitpDrawLinks(id,f),/fitp_competition_mismatch/);
});
