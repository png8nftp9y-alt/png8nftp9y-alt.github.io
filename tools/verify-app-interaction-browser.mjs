import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';

const assets=Object.fromEntries(await Promise.all(['v3.html','v3.js','v3.css'].map(async name=>[name,await readFile(new URL('../'+name,import.meta.url),'utf8')])));
const today=new Date().toISOString().slice(0,10),year=today.slice(0,4);
const players=[{id:'fixture',name:'Alex Fixture',userAdded:true}];
const tournament={playerId:'fixture',competitionId:'event',name:'Interaction fixture',circuit:'tennis-europe',startDate:year+'-01-01',endDate:year+'-12-31',location:'Fixture'};
const matches=Array.from({length:40},(_,i)=>({id:'m-'+i,matchId:'m-'+i,playerId:'fixture',playerName:'Alex Fixture',competitionId:'event',tournamentName:tournament.name,circuit:'tennis-europe',date:today,event:'BS14',matchType:'singles',playerNationality:'ITA',opponent:'Opponent '+i,opponentNationalities:['ESP'],opponentTeRankings:[200+i],score:'6-2 6-1',round:'Round of 32',advances:true}));
const packet={profile:{name:'Opponent Fixture',nationality:'ESP'},tournaments:[{...tournament,historyKind:'past',matches:matches.slice(0,6).map((m,i)=>({id:'h-'+i,date:today,event:'BS14',round:'Round of 32',score:m.score,won:true,status:'completed',opponents:[{name:'Rival '+i,profileId:'rival-'+i,nationality:'ITA',ranking:200+i}]}))}]};
const engine=process.env.COURTWATCH_MOBILE_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch({headless:true,...(engine===chromium&&process.env.COURTWATCH_TEST_CHROMIUM?{executablePath:process.env.COURTWATCH_TEST_CHROMIUM}:{})});
try{
 for(const group of ['main','others']){
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,timezoneId:'UTC'});
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(String(e)));
  let flagRequests=0;
  await page.addInitScript(()=>{window.setInterval=()=>0;});
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url()),name=u.pathname.split('/').pop();
   if(assets[name])return route.fulfill({body:assets[name],contentType:name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'application/javascript'});
   if(u.pathname.includes('/flags/')){flagRequests++;return route.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="12"><path fill="#176bbb" d="M0 0h18v12H0z"/></svg>',contentType:'image/svg+xml',headers:{'Cache-Control':'public,max-age=31536000'}});}
   if(u.pathname.endsWith('/app-snapshot'))return route.fulfill({json:{group,membershipIds:['fixture'],players,tournaments:[tournament],matches,agenda:matches}});
   if(u.pathname.endsWith('/opponent-profile'))return route.fulfill({json:packet});
   if(u.pathname.endsWith('/session'))return route.fulfill({json:{user:{displayName:'Interaction fixture',role:'admin'}}});
   return route.fulfill({json:{players:[],tournaments:[],matches:[],agenda:[],results:[],rankings:[]}});
  });
  await page.goto('http://courtwatch.test/v3.html?group='+group+'#player/fixture');
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.data?.matches?.length===40&&!loadRunning);
  await page.locator('.tournamentToggle[aria-expanded="false"]').first().click();
  await page.locator('#profileContent img.countryFlag').first().waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll('#profileContent img.countryFlag')].every(e=>e.complete&&e.naturalWidth>0));
  await page.evaluate(()=>{window.retainedFlags=[...document.querySelectorAll('#profileContent img.countryFlag')];state.data.matches[0].score='6-3 6-1';renderProfile('fixture');});
  assert.equal(await page.evaluate(()=>retainedFlags.every(e=>e.isConnected)),true,group+': player refresh retained flags');

  await page.evaluate(()=>{window.interactionTournamentKey=tournamentKey(groups(false)[0]);location.hash='tournament/'+encodeURIComponent(interactionTournamentKey);});
  await page.locator('.tournamentMatches img.countryFlag').first().waitFor();
  await page.evaluate(()=>{window.retainedFlags=[...document.querySelectorAll('#profileContent img.countryFlag')];state.data.matches[1].score='7-5 6-1';renderTournament(interactionTournamentKey);});
  assert.equal(await page.evaluate(()=>retainedFlags.every(e=>e.isConnected)),true,group+': tournament refresh retained flags');
  assert.equal(await page.locator('#profileContent [data-stable-match="m-1"] .result').textContent(),'7-5 6-1');

  await page.evaluate(()=>location.hash='opponent-profile/other/Opponent%20Fixture/-');
  await page.locator('#opponentTournamentHistory img.countryFlag').first().waitFor();
  await page.waitForFunction(()=>!opponentHistoryRequests.size);
  // Settle initial lazy flag loads before measuring a refresh of existing rows.
  await page.locator('#opponentTournamentHistory img.countryFlag').evaluateAll(async images=>{for(const image of images){image.loading='eager';await image.decode();}});
  await page.waitForFunction(()=>[...document.querySelectorAll('#profileContent img.countryFlag')].every(e=>e.complete&&e.naturalWidth>0));
  const beforeRequests=flagRequests;
  await page.evaluate(packet=>{
   window.retainedFlags=[...document.querySelectorAll('#profileContent img.countryFlag')];
   packet.tournaments[0].matches[0].score='6-4 6-2';renderOpponentHistory(packet);
   renderOpponentHistory({...packet,itfDocumentHistoryComplete:false});
   renderOpponentHistory({...packet,itfDocumentHistoryComplete:false});
  },structuredClone(packet));
  assert.equal(await page.evaluate(()=>retainedFlags.every(e=>e.isConnected)),true,group+': opponent summary/history refresh retained flags');
  assert.equal(await page.locator('.opponentHistoryIncomplete').count(),1);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(flagRequests,beforeRequests,group+': unchanged existing flags require no additional downloads');
  await page.evaluate(packet=>{
   window.retainedFlags=[...document.querySelectorAll('#profileContent img.countryFlag')];
   packet.tournaments[0].matches.unshift({...packet.tournaments[0].matches[0],id:'h-new',round:'Qualification round 1'});
   renderOpponentHistory(packet);
  },structuredClone(packet));
  assert.equal(await page.evaluate(()=>retainedFlags.every(e=>e.isConnected)),true,group+': inserted history does not replace existing flags');
  // A newly inserted row legitimately loads its own image; existing image identity must survive.
  await page.locator('#opponentTournamentHistory img.countryFlag').evaluateAll(async images=>{for(const image of images){image.loading='eager';await image.decode();}});
  assert.equal(await page.evaluate(()=>retainedFlags.every(e=>e.isConnected)),true);
  await page.evaluate(packet=>{packet.profile.nationality='FRA';renderOpponentHistory(packet);},structuredClone(packet));
  assert.match(await page.locator('#opponentProfileCurrentNationality img').getAttribute('src'),/fr\.svg$/);

  assert.deepEqual(errors,[],group+': no browser errors');
  console.log(engine.name()+': '+group+' stable flags, insertion and nationality changes passed');
  await context.close();
 }
}finally{await browser.close();}
