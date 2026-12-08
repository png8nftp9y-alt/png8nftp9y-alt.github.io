import test from 'node:test';import assert from 'node:assert/strict';import worker,{inspectFitp,cases} from './fitp-upstream-probe.mjs';
test('probe preserves the actual original request contract and exposes no player data',async()=>{
 const result=await inspectFitp(cases.brescia,async(url,init)=>{assert.equal(new URL(url).hostname,'dp-myfit-test-function-v2.azurewebsites.net');assert.deepEqual(init.headers,{'Content-Type':'application/json',Accept:'application/json'});assert.deepEqual(JSON.parse(init.body),{competitionUid:cases.brescia});return Response.json({CompetitionUid:cases.brescia,Tournaments:[{Participants:[{Name:'PRIVATE_TEST_VALUE'}]}]});});
 assert.equal(result.status,200);assert.equal(result.validDetail,true);assert.equal(result.idMatches,true);assert.equal(result.tournaments,1);assert.doesNotMatch(JSON.stringify(result),/PRIVATE_TEST_VALUE/);
});
test('error evidence extracts only fixed markers, codes and selected response headers',async()=>{
 const result=await inspectFitp(cases.agrate,async()=>new Response('<html>IP Forbidden. Access denied. Azure. Error code: 403. secret@example.test</html>',{status:403,headers:{server:'Microsoft-IIS','set-cookie':'secret-cookie','authorization':'secret-token'}}));
 assert.equal(result.status,403);assert.equal(result.bodyCode,'403');assert.equal(result.markers.ipForbidden,true);assert.doesNotMatch(JSON.stringify(result),/secret|@/);
});
test('preview has no arbitrary fetch target or accepted tournament ID',async()=>{
 await assert.rejects(inspectFitp('INVALID',()=>{throw Error('network')}),/not_allowed/);
 assert.equal((await worker.fetch(new Request('https://probe.test/?case=unknown'))).status,400);
 assert.equal((await (await worker.fetch(new Request('https://probe.test/health'))).json()).probe,'fitp-upstream-v1');
});

test('403 excerpt is bounded and removes HTML, emails, addresses and long tokens',async()=>{
 const result=await inspectFitp(cases.agrate,async()=>new Response('<p>Forbidden a@example.test 192.0.2.1 '+ 'x'.repeat(50)+'</p>'+ 'z '.repeat(400),{status:403,headers:{'content-type':'text/html'}}));
 assert.ok(result.errorExcerpt.length<=400);assert.doesNotMatch(result.errorExcerpt,/@|192\.0\.2\.1|<p>|x{32}/);
});
