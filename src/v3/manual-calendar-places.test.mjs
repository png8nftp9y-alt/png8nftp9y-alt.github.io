import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
const lecco={id:'2ae1a892-57db-4d65-af57-9f91becbc221',name:'Tennis Club Lecco',address:'VIA GIOTTO 39',city:'LECCO',province:'LC',postcode:'23900',lat:45.847195,lon:9.408207};
function harness({places=[lecco],photon=[],catalogFail=false,photonFail=false,slowPhoton}={}){
 const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',dataset:{},innerHTML:'',textContent:'',addEventListener(){},querySelectorAll(){return this.buttons||[]}});return nodes.get(id)};
 const tasks=[],requests=[];
 const ctx={$:node,esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),AbortController,AbortSignal,setTimeout:fn=>{tasks.push(fn);return tasks.length},clearTimeout(){},fetch:async(url)=>{
  requests.push(url);
  if(url.startsWith('/places/')){if(catalogFail)throw Error('offline');return{ok:true,json:async()=>({version:1,places})};}
  if(photonFail)throw Error('offline');if(slowPhoton)await slowPhoton;
  return{ok:true,json:async()=>({features:photon})};
 }};
 vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('function wireCalendarEventLocation('),source.indexOf('function wireCalendarEvents(')),ctx);
 const wire=prefix=>{ctx.wireCalendarEventLocation(node(prefix+'Dialog'),prefix);return node(prefix+'Location')};
 const search=async(query,prefix='calendarEvent')=>{const input=node(prefix+'Location');input.value=query;input.oninput();await tasks.at(-1)()};
 return{ctx,node,wire,search,tasks,requests};
}
test('Lecco is found directly by club name, selected with original coordinates, and reused in editor without another catalogue download',async()=>{
 const x=harness();x.wire('calendarEvent');x.wire('calendarEdit');
 const button={dataset:{placeIndex:'0'}};x.node('calendarEventLocationResults').buttons=[button];
 await x.search('tennis club lecco');assert.match(x.node('calendarEventLocationResults').innerHTML,/Tennis Club Lecco.*GIOTTO 39/);
 button.onclick();const input=x.node('calendarEventLocation');assert.equal(input.dataset.venue,'Tennis Club Lecco');assert.equal(Number(input.dataset.lat),lecco.lat);assert.equal(Number(input.dataset.lon),lecco.lon);
 await x.search('lecco','calendarEdit');assert.match(x.node('calendarEditLocationResults').innerHTML,/Tennis Club Lecco/);assert.equal(x.requests.filter(x=>x.startsWith('/places/')).length,1);
 input.value='changed';input.oninput();assert.equal(input.dataset.lat,'');
});
test('Photon failure retains local choices; catalogue failure retains geographical search and explicitly reports incomplete search',async()=>{
 const x=harness({photonFail:true});x.wire('calendarEvent');await x.search('tennis lecco');assert.match(x.node('calendarEventLocationResults').innerHTML,/Tennis Club Lecco/);assert.match(x.node('calendarEventLocationStatus').textContent,/geografica non disponibile/);
 const y=harness({catalogFail:true,photon:[{properties:{name:'Luogo remoto',city:'Lecco'},geometry:{coordinates:[9.4,45.85]}}]});y.wire('calendarEvent');await y.search('lecco');assert.match(y.node('calendarEventLocationResults').innerHTML,/Luogo remoto/);assert.match(y.node('calendarEventLocationStatus').textContent,/Catalogo impianti non disponibile/);
});
test('late responses cannot overwrite a new query or a selected place; local results appear before slow Photon',async()=>{
 let resolve;const slowPhoton=new Promise(r=>resolve=r),x=harness({slowPhoton});x.wire('calendarEvent');const input=x.node('calendarEventLocation');input.value='lecco';input.oninput();const pending=x.tasks.at(-1)();await new Promise(r=>setImmediate(r));
 assert.match(x.node('calendarEventLocationResults').innerHTML,/Tennis Club Lecco/);
 input.value='roma';input.oninput();resolve();await pending;assert.equal(x.node('calendarEventLocationResults').innerHTML,'');assert.equal(input.value,'roma');
});
test('unsafe labels are escaped, nearby duplicate venue is removed, invalid coordinates never appear',async()=>{
 const x=harness({places:[lecco,{...lecco,name:'<img src=x onerror=alert(1)> Lecco'},{...lecco,name:'Bad Lecco',lat:999}],photon:[{properties:{name:'Tennis Club Lecco',city:'Lecco'},geometry:{coordinates:[lecco.lon,lecco.lat]}}]});x.wire('calendarEvent');await x.search('lecco');const html=x.node('calendarEventLocationResults').innerHTML;
 assert.equal((html.match(/>Tennis Club Lecco/g)||[]).length,1);assert.ok(!html.includes('<img'));assert.match(html,/&lt;img/);assert.ok(!html.includes('Bad Lecco'));
});

test('real distributed catalogue finds multiple Italian venues with their source coordinates',async()=>{
 const data=JSON.parse(readFileSync(new URL('../../places/overture-it.json',import.meta.url),'utf8'));
 assert.ok(data.places.length>20000);assert.equal(data.release,'2026-11-18.0');
 const x=harness({places:data.places});x.wire('calendarEvent');
 for(const [query,name] of [['tennis club lecco','Tennis Club Lecco'],['tennis club 88 valmadrera','Tennis Club 88'],['centro tennis ballabio','Centro Tennis Ballabio']]){
  await x.search(query);assert.ok(x.node('calendarEventLocationResults').innerHTML.includes(name),query);
 }
 const p=data.places.find(p=>p.name==='Tennis Club Lecco'&&p.city==='LECCO');assert.equal(p.lat,45.8471978);assert.equal(p.lon,9.4082076);
});
