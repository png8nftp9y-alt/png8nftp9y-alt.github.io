import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8'),helper=source.slice(source.indexOf("let visibleSnapshotKey = '';"),source.indexOf('let durableProjectionFallback'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(hash='#agenda',group='main'){
 const calls=[],publications=[],profiles=[],pending=[];
 const state={data:{players:[{id:'p'}],tournaments:[],matches:[]},agenda:new Date(2026,11,20,12),month:new Date(2026,11,1,12),playerSelectionEpoch:0};
 const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 const ctx={APP_API:'/app/api/app-snapshot',PLAYER_GROUP:group,state,location:{hash},Date,Promise,activeProjectionController:null,activeLoadCompletion:Promise.resolve(),lastLoadedDocuments:{},addedPlayerRefreshes:new Map(),iso,
 monday:d=>{const out=new Date(d);out.setDate(out.getDate()-(out.getDay()+6)%7);return out},add:(d,n)=>{const out=new Date(d);out.setDate(out.getDate()+n);return out},console:{warn(){}},
 setInterval(){throw Error('polling forbidden')},fetchProjection:(url,timeout,list=group)=>{calls.push({url,timeout,group:list});return new Promise(resolve=>pending.push(resolve))},load:async data=>publications.push(data),refreshAfterPlayerAddition:async(epoch,list,id)=>profiles.push({epoch,group:list,id})};
 vm.createContext(ctx);vm.runInContext(helper,ctx);
 const reply=(index=0)=>pending[index]({group,players:state.data?.players||[{id:'p'}],tournaments:[],matches:[]});
 return{ctx,state,calls,publications,profiles,reply};
}
for(const group of ['main','others'])test(`${group}: opening Agenda requests its exact day once, not every history or rerender`,async()=>{
 const x=fixture('#agenda',group);x.ctx.refreshVisibleData();assert.equal(x.calls.length,1);assert.match(x.calls[0].url,/view=agenda&from=2026-12-20&until=2026-12-20/);assert.equal(x.calls[0].timeout,0);assert.equal(x.calls[0].group,group);
 x.ctx.refreshVisibleData();assert.equal(x.calls.length,1);x.reply();await tick();assert.equal(x.publications.length,1);
 x.state.agenda=new Date(2026,0,3,12);x.ctx.refreshVisibleData();assert.equal(x.calls.length,2);assert.match(x.calls[1].url,/from=2026-01-03&until=2026-01-03/);x.reply(1);await tick();assert.equal(x.publications.length,2);
});
test('opening Calendar requests the displayed six-week grid only',()=>{
 const x=fixture('#calendar');x.ctx.refreshVisibleData();assert.match(x.calls[0].url,/view=calendar&from=2026-11-30&until=2027-01-10/);
});
test('opening an observed player uses the existing exact scoped profile read',()=>{
 const x=fixture('#player/p','others');x.ctx.refreshVisibleData();x.ctx.refreshVisibleData();assert.deepEqual(x.profiles,[{epoch:0,group:'others',id:'p'}]);assert.equal(x.calls.length,0);
 x.ctx.location.hash='#players';x.ctx.refreshVisibleData();x.ctx.location.hash='#player/p';x.ctx.refreshVisibleData();assert.equal(x.profiles.length,2);
});
test('cold Agenda startup and subsequent render share the same focused read',async()=>{
 const x=fixture();x.state.data=null;const initial=x.ctx.apiProjection();assert.equal(x.calls.length,1);x.reply();const data=await initial;x.state.data=data;x.ctx.refreshVisibleData();assert.equal(x.calls.length,1);
});
test('a late response for the old day cannot replace the day now being viewed',async()=>{
 const x=fixture();x.ctx.refreshVisibleData();x.state.agenda=new Date(2026,11,21,12);x.ctx.refreshVisibleData();x.reply(0);await tick();assert.equal(x.publications.length,0);x.reply(1);await tick();assert.equal(x.publications.length,1);
});
test('navigating to a focused view cancels queued background work for the previous view',()=>{
 const x=fixture();let aborted=0;x.ctx.activeProjectionController={abort:()=>aborted++};x.ctx.refreshVisibleData();assert.equal(aborted,1);assert.equal(x.calls.length,1);
});

test('fresh scoped history is merged and rendered while unrelated players stay unchanged',async()=>{
 const brallo={playerId:'zanaga',circuit:'fitp',competitionId:'8E872D3D-3E4E-4014-9606-ACADE6000B3F',name:'Brallo',startDate:'2026-08-02',endDate:'2026-08-08',entryStatus:'iscritto'};
 const other={playerId:'other',circuit:'fitp',competitionId:'KEEP',name:'Other event'};
 let writes=0,renders=0;
 const ctx={PRIVATE_API:'/app/api',PLAYER_GROUP:'others',state:{data:{players:[{id:'zanaga'},{id:'other'}],tournaments:[other],matches:[]},playerSelectionEpoch:3},addedPlayerRefreshes:new Map(),removedCourtWatchPlayers:new Set(),confirmedCourtWatchPlayers:new Map(),
 fetchProjection:async(url,timeout,group)=>{assert.match(url,/playerId=zanaga/);assert.equal(group,'others');return {group,playerId:'zanaga',players:[{id:'zanaga'}],tournaments:[brallo],matches:[]}},
 iso:d=>d.toISOString().slice(0,10),verifiedItfTournament:()=>false,mergeVerifiedItfTournamentRows:rows=>rows,mergeKnownMatches:(a,b)=>[...a,...b],normalizeMatchProjection:x=>x,applyKnownResultUpdates:x=>x,location:{hash:'#player/zanaga'},renderIfDataChanged:()=>renders++,recordPlayerLoadTiming(){},saveCachedData:()=>writes++,Date,console};
 vm.createContext(ctx);const start=source.indexOf('async function refreshAfterPlayerAddition('),end=source.indexOf('async function addCourtWatchPlayerFromUi(',start);
 vm.runInContext(source.slice(start,end),ctx);await ctx.refreshAfterPlayerAddition(3,'others','zanaga',{membershipSync:true});
 assert(ctx.state.data.tournaments.some(t=>t.competitionId===brallo.competitionId));assert(ctx.state.data.tournaments.includes(other));assert.equal(renders,1);assert.equal(writes,1);
});

test('same focused request remains alive when revisiting a view while it is in flight',()=>{
 const x=fixture();let aborted=0;
 x.ctx.activeProjectionController={projectionUrl:'/app/api/app-snapshot?view=agenda&from=2026-12-20&until=2026-12-20',abort:()=>aborted++};
 x.ctx.refreshVisibleData();assert.equal(aborted,0);assert.equal(x.calls.length,1);
});
