import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
function fixture(){
 const timers=new Map(),requests=[];let nextTimer=0,now=0;
 const data={group:'main',players:[{id:'p'}],tournaments:[{playerId:'p',competitionId:'LATEST'}],matches:[]};
 const ctx={PLAYER_GROUP:'main',activeProjectionController:null,AbortController,Map,Date,console,recordPlayerLoadTiming(){},privateApiOptions:(options,group)=>({...options,group}),
 setTimeout:(fn,delay)=>{const id=++nextTimer;timers.set(id,{fn,at:now+delay});return id},clearTimeout:id=>timers.delete(id),
 fetch:(url,options)=>new Promise((resolve,reject)=>{requests.push({url,options,resolve,reject});options.signal.addEventListener('abort',()=>{const error=Error('aborted');error.name='AbortError';reject(error)},{once:true})})};
 vm.createContext(ctx);const start=source.indexOf('async function fetchProjection('),end=source.indexOf('async function refreshPlayerMembership(',start);assert(start>=0&&end>start);vm.runInContext(source.slice(start,end),ctx);
 return {ctx,requests,timers,data,advance(ms){now+=ms;for(const [id,t]of [...timers])if(t.at<=now){timers.delete(id);t.fn()}},reply(index=0,body=data){requests[index].resolve({ok:true,status:200,headers:{get:()=>''},json:async()=>body})}};
}
test('one full snapshot survives 45 seconds and a longer server read, with no second request or retry',async()=>{
 const f=fixture(),first=f.ctx.fetchProjection('/app/api/app-snapshot',45000),second=f.ctx.fetchProjection('/app/api/app-snapshot',45000);
 assert.equal(f.requests.length,1);f.advance(45001);assert.equal(f.requests[0].options.signal.aborted,false);f.advance(120000);assert.equal(f.requests.length,1);assert.equal(f.timers.size,0);
 f.reply();const [a,b]=await Promise.all([first,second]);assert.equal(a.tournaments[0].competitionId,'LATEST');assert.equal(b.snapshotReadAt,a.snapshotReadAt);assert.equal(f.ctx.fetchProjection.requests.size,0);
});
test('changing group can still cancel the in-flight full request without automatically relaunching',async()=>{
 const f=fixture(),pending=f.ctx.fetchProjection('/app/api/app-snapshot',45000);
 f.ctx.activeProjectionController.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(f.requests.length,1);assert.equal(f.ctx.fetchProjection.requests.size,0);
});
test('real HTTP failures stop once rather than fabricating empty data or retrying',async()=>{
 const f=fixture(),pending=f.ctx.fetchProjection('/app/api/app-snapshot',45000);
 f.requests[0].resolve({ok:false,status:503,headers:{get:()=>''}});await assert.rejects(pending,/503/);assert.equal(f.requests.length,1);assert.equal(f.ctx.activeProjectionController,null);
});
test('a later explicit refresh reads new data instead of reusing a completed response',async()=>{
 const f=fixture(),first=f.ctx.fetchProjection('/app/api/app-snapshot',45000);f.reply();await first;
 const next=f.ctx.fetchProjection('/app/api/app-snapshot',45000);assert.equal(f.requests.length,2);f.reply(1,{...f.data,tournaments:[{competitionId:'NEWER'}]});assert.equal((await next).tournaments[0].competitionId,'NEWER');
});
test('scoped player requests retain their own bounded timeout and exact group',async()=>{
 const f=fixture(),pending=f.ctx.fetchProjection('/app/api/app-snapshot?playerId=p',45000,'others');assert.equal(f.requests[0].options.group,'others');f.advance(45000);await assert.rejects(pending,{name:'AbortError'});assert.equal(f.requests.length,1);
});
test('ranking-only tail stays bounded after the full snapshot has arrived',async()=>{
 const f=fixture();f.ctx.readProgressiveProjection=async(_response,_started,group,_controller,timeout)=>{assert.equal(group,'main');assert.equal(timeout,45000);return f.data};
 const pending=f.ctx.fetchProjection('/app/api/app-snapshot',45000);f.requests[0].resolve({ok:true,status:200,headers:{get:name=>name==='Content-Type'?'application/x-ndjson':''},body:{getReader(){}}});
 assert.equal((await pending).tournaments[0].competitionId,'LATEST');assert.equal(f.requests.length,1);
});

test('navigation cancellation is explicitly handed off, while ordinary abort remains an error',async()=>{
 const f=fixture(),pending=f.ctx.fetchProjection('/app/api/app-snapshot',0);
 const controller=f.ctx.activeProjectionController;assert.equal(controller.projectionUrl,'/app/api/app-snapshot');
 controller.viewSuperseded=true;controller.abort();await assert.rejects(pending,error=>error.name==='AbortError'&&error.viewSuperseded===true);
 assert.equal(f.ctx.fetchProjection.requests.size,0);
});
