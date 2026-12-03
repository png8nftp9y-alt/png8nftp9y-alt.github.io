import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
const start=source.indexOf('function requestCalendarEventRemoval(');
const confirmation=source.slice(start,source.indexOf('async function removeCalendarEventFromPage(',start));
const listStart=source.indexOf("target.querySelectorAll('[data-delete-event]')");
const listBinding=source.slice(listStart,source.indexOf('\n    }catch(e)',listStart));

function fixture(){
 const buttons={'[data-removal-yes]':{disabled:false},'[data-removal-no]':{disabled:false,focus(){}}},error={hidden:true};
 let current=null,deletes=0,refreshes=0,removed=0,failDelete=false,release;
 const trigger={dataset:{deleteEvent:'event-1'},disabled:false,isConnected:true,focus(){},closest(){return{remove(){removed++}}}};
 const document={activeElement:trigger,getElementById(){return current},createElement(){return {setAttribute(){},querySelector(s){return s==='.playerRemovalError'?error:buttons[s]},showModal(){this.open=true},close(){this.open=false},remove(){current=null}}},body:{append(dialog){current=dialog}}};
 const target={querySelectorAll(){return [trigger]},querySelector(){return removed?null:trigger}};
 const sandbox={document,target,iso:()=> '2026-12-03',events:[{id:'event-1',name:'Raduno Under 10',startDate:'2026-12-01',endDate:'2026-12-03'}],busy:false,dialogGroup:'main',PLAYER_GROUP:'main',esc:s=>String(s).replaceAll('<','&lt;'),$:()=>({textContent:''}),fail(){},async refreshManualEvents(){refreshes++},async api(method){assert.equal(method,'DELETE');deletes++;if(release)await release.promise;if(failDelete)throw Error('Errore di rete');},async removeCalendarEventFromPage(){deletes++;return true}};
 vm.createContext(sandbox);vm.runInContext(confirmation+"\nconst removableEvents=events;\n"+listBinding,sandbox);
 return {sandbox,trigger,buttons,error,get dialog(){return current},get deletes(){return deletes},get refreshes(){return refreshes},get removed(){return removed},fail(){failDelete=true},pause(){let resolve;const promise=new Promise(r=>resolve=r);release={promise,resolve};return resolve}};
}
test('calendar removal first asks the same Yes/No question; No and Escape never delete',async()=>{
 const f=fixture();f.trigger.onclick();assert.equal(f.deletes,0);assert.match(f.dialog.innerHTML,/Sei davvero sicuro di voler rimuovere Raduno Under 10/);assert.equal(f.dialog.className,'playerRemovalDialog');
 f.buttons['[data-removal-no]'].onclick();assert.equal(f.dialog,null);assert.equal(f.deletes,0);
 f.trigger.onclick();f.dialog.oncancel({preventDefault(){}});assert.equal(f.dialog,null);assert.equal(f.deletes,0);
});
test('only Yes deletes once, updates the list and closes the confirmation',async()=>{
 const f=fixture();const release=f.pause();f.trigger.onclick();const yes=f.buttons['[data-removal-yes]'];const pending=yes.onclick();await yes.onclick();assert.equal(f.deletes,1);assert.equal(yes.disabled,true);assert.equal(f.removed,0);release();await pending;assert.equal(f.removed,1);assert.equal(f.refreshes,1);assert.equal(f.dialog,null);
});
test('failed deletion keeps the confirmation open with an error and re-enables buttons',async()=>{
 const f=fixture();f.fail();f.trigger.onclick();await f.buttons['[data-removal-yes]'].onclick();assert.ok(f.dialog);assert.equal(f.error.hidden,false);assert.match(f.error.textContent,/Errore di rete/);assert.equal(f.removed,0);assert.equal(f.buttons['[data-removal-yes]'].disabled,false);
});
test('switching player groups after opening cannot delete from the old group',async()=>{
 const f=fixture();f.trigger.onclick();f.sandbox.PLAYER_GROUP='others';await f.buttons['[data-removal-yes]'].onclick();assert.equal(f.deletes,0);assert.match(f.error.textContent,/sezione è cambiata/);
});
test('event-page removal keeps its original confirmed action; official events are refused',async()=>{
 const f=fixture();f.sandbox.requestCalendarEventRemoval({name:'Official',manualEvent:false});assert.equal(f.dialog,null);
 f.sandbox.requestCalendarEventRemoval({name:'Raduno',manualEvent:true});assert.equal(f.deletes,0);await f.buttons['[data-removal-yes]'].onclick();assert.equal(f.deletes,1);assert.equal(f.dialog,null);
});


test('minus lists only current/future events using their end date; one-day and multi-day events are handled',async()=>{
 const begin=source.indexOf('      const removableEvents=events.filter(');
 assert.ok(begin>=0);
 const block=source.slice(begin,source.indexOf("      target.querySelectorAll('[data-delete-event]')",begin));
 const events=[{id:'past',name:'Concluso',startDate:'2026-12-01',endDate:'2026-12-02'},{id:'one-past',name:'Giorno passato',startDate:'2026-12-02'},{id:'today',name:'Oggi',startDate:'2026-12-03'},{id:'ongoing',name:'In corso',startDate:'2026-12-01',endDate:'2026-12-03'},{id:'future',name:'Futuro',startDate:'2026-12-05'}];
 const target={};const context={events,target,Date,iso:()=> '2026-12-03',esc:s=>String(s),eventDateLabel:t=>t.startDate};vm.createContext(context);vm.runInContext('{'+block+'}',context);
 assert.doesNotMatch(target.innerHTML,/Concluso|Giorno passato/);for(const name of ['Oggi','In corso','Futuro'])assert.ok(target.innerHTML.includes(name));
 context.events=events.slice(0,2);vm.runInContext('{'+block+'}',context);assert.equal(target.innerHTML,'Nessun evento di oggi o futuro da rimuovere.');
});
test('an event expiring while confirmation is open cannot be removed through minus',async()=>{
 const f=fixture();f.trigger.onclick();f.sandbox.iso=()=> '2026-12-04';await f.buttons['[data-removal-yes]'].onclick();assert.equal(f.deletes,0);assert.match(f.error.textContent,/pagina del torneo/);
});
