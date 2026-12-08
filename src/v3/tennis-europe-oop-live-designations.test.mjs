import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {captureLiveDesignations,applyLiveDesignations} from './tennis-europe-oop-live-designations.mjs';
import {publishLiveDesignations} from './publish-tennis-europe-live-designations.mjs';
import {id,base,tournament,card,listing,network} from './tennis-europe-designation-fixture.mjs';
const today='2026-01-03';
async function snapshot(overrides={}){
 const n=network(overrides),days=['20260101','20260102','20260103'];
 return captureLiveDesignations(tournament,await n.get(base),await Promise.all(days.map(async date=>({date,html:await n.get(base+'/'+date)}))),today);
}
function matches(s){return s.pages.flatMap(p=>p.cards.map(c=>({competitionId:id,date:p.date,event:c.event,round:c.round,drawUrl:`https://te.tournamentsoftware.com/tournament/${id}/draw/${c.drawId}`,players:c.players.map(p=>({id:p.id,name:p.name,seed:99,entryType:'WC',designation:'99'}))})));}
const report=s=>({status:'green',sourcePolicy:'oop_only',evaluatedOn:today,tournaments:[s]});
function memory(){const files=new Map([['tennis-europe/oop-designations/v2/shards/0.json',Buffer.from('historical-index')]]),writes=[];return{files,writes,read:async key=>files.get(key)||null,write:async(key,body)=>{writes.push(key);files.set(key,body);}};}
test('already fetched OOP captures qualifying seed, main Q and shared doubles seed without network',async()=>{
 const s=await snapshot(),m=applyLiveDesignations(matches(s),s);
 assert.equal(s.reconciliation.status,'verified');assert.equal(s.documents.length,4);
 assert.deepEqual(m.map(x=>[x.players[0].seed,x.players[0].entryType]),[[3,''],[null,'Q'],[2,'']]);
 assert.equal(m[2].players[1].seed,2);assert(m.every(x=>x.designationEvidence.sourcePolicy==='oop_only'));
});
test('combined Q/LL/WC and seeds stay independent; no qualifying seed fallback into main',async()=>{
 for(const entry of ['Q','LL','WC']){const s=await snapshot({[base+'/20260102']:card(1,'BS14 - Boys Singles 14 Main Draw',`Mario Rossi [4, ${entry}]`)}),m=applyLiveDesignations(matches(s),s);assert.equal(m[1].players[0].seed,4);assert.equal(m[1].players[0].entryType,entry);assert.equal(m[0].players[0].entryType,'');}
});
test('published tomorrow OOP is captured immediately, missing raw day fails rather than silently dropping labels',async()=>{
 const s=await snapshot();assert.equal(s.pages.length,3);
 await assert.rejects(captureLiveDesignations(tournament,listing(['20260104']),[],today),/incomplete/);
 assert.equal(await captureLiveDesignations({...tournament,startDate:'2027-01-01'},'No matches found',[],today,{status:'not_published'}),null);
});
test('team competitions are excluded and draw-only labels never enter OOP capture',async()=>{
 assert.equal(await captureLiveDesignations({...tournament,teamCompetition:true},'',[],today),null);
 const s=await snapshot(),m=matches(s);m[0].drawUrl=`https://te.tournamentsoftware.com/tournament/${id}/draw/999`;
 applyLiveDesignations(m,s);assert.equal(m[0].players[0].seed,null);assert.equal(m[0].players[0].entryType,'');assert(!m[0].designationEvidence);
});
test('pending possible singles opponents keep their own labels and shared doubles labels do not leak',async()=>{
 const html=card(1,'BS14 - Boys Singles 14 Main Draw','Mario Rossi [WC]','Luigi Bianchi [1]').replace('Luigi Bianchi [1]</span></a>','Luigi Bianchi [1]</span></a><a data-player-id="10"><span class="nav-link__value">Marco Neri [2]</span></a>');
 const s=await snapshot({[base+'/20260102']:html}),m=matches(s);m[1].possibleOpponentPlayers=m[1].players.splice(1);applyLiveDesignations(m,s);
 assert.equal(m[1].players[0].entryType,'WC');assert.deepEqual(m[1].possibleOpponentPlayers.map(p=>p.seed),[1,2]);
});
test('durable readback preserves the historical shard, deduplicates unchanged evidence and keeps previous objects after changes',async()=>{
 const s=await snapshot(),store=memory();await publishLiveDesignations(report(s),store);
 const first=[...store.files.keys()].find(k=>k.includes('/objects/'));assert(first);
 assert.equal(store.files.get('tennis-europe/oop-designations/v2/shards/0.json').toString(),'historical-index');
 const before=store.writes.filter(k=>k.includes('/objects/')).length;await publishLiveDesignations(report({...s,checkedAt:'2026-01-03T12:00:00Z'}),store);
 assert.equal(store.writes.filter(k=>k.includes('/objects/')).length,before);
 const changed=await snapshot({[base+'/20260102']:card(1,'BS14 - Boys Singles 14 Main Draw','Mario Rossi [LL]')});await publishLiveDesignations(report(changed),store);assert(store.files.has(first));assert.equal(store.writes.filter(k=>k.includes('/objects/')).length,before+1);
});
test('corrupt object readback never advances pointer; invalid or red capture makes no writes',async()=>{
 const s=await snapshot(),store=memory(),read=store.read;store.read=async key=>key.includes('/objects/')?Buffer.from('corrupt'):read(key);
 await assert.rejects(publishLiveDesignations(report(s),store),/readback/);assert(!store.writes.some(k=>k.includes('/live/tournaments/')));
 for(const bad of [{...report(s),status:'red'},report({...s,pages:[]})]){const clean=memory();await assert.rejects(publishLiveDesignations(bad,clean));assert.equal(clean.writes.length,0);}
});
test('real OOP combined annotation retains seed 4 and does not invent Q from QA',async()=>{
 const f=JSON.parse(await fs.readFile(new URL('./fixtures/oop-real-cards/montenegro-0.json',import.meta.url),'utf8'));
 const t={competitionId:f.competitionId,startDate:'2026-01-01',endDate:'2026-12-31'};
 const s=await captureLiveDesignations(t,listing([f.date]),[{date:f.date,html:f.evidenceHtml}],today);
 const p=s.pages.flatMap(p=>p.cards).flatMap(c=>c.players).find(p=>p.name.includes('SEKULIC'));assert.equal(p.seed,4);assert.equal(p.entryType,'');
});
test('live workflow captures from existing OOP documents and persists independently of rolling live generations',async()=>{
 const source=await fs.readFile(new URL('./run-tennis-europe-oop-live.mjs',import.meta.url),'utf8'),workflow=await fs.readFile(new URL('../../.github/workflows/courtwatch-tennis-europe-oop-live.yml',import.meta.url),'utf8');
 assert(!source.includes('seeds.aspx'));assert(!source.includes('acceptancelist.aspx'));assert(!source.includes('applyTennisEuropeDesignations'));
 assert(source.includes("timeZone:'Europe/Rome'"));assert(workflow.includes('publish-tennis-europe-live-designations.mjs'));assert(workflow.includes('tennis_europe_oop_live_designations.json'));
});

test('OOP-only retirement cancels old runs only after successful live archive publication',async()=>{
 const source=await fs.readFile(new URL('../../.github/workflows/courtwatch-tennis-europe-designations.yml',import.meta.url),'utf8');
 assert(source.includes('workflow_run:'));assert(source.includes('Archive verified live OOP labels with readback'));assert(source.includes("if: steps.live.outputs.ready != '0'"));
 assert(!source.includes('schedule:'));assert(!source.includes('acquire-tennis-europe-designations.mjs'));
});
