import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const js=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
const worker=readFileSync(new URL('../../cloudflare/app-api/scripts/fitp-oop.mjs',import.meta.url),'utf8');
const ctx={URL,esc:String,readableText:String,circuit:x=>x.circuit,agendaCircuitLabel:()=> 'FITP',state:{data:{matches:[]}}};
for(const [file,name] of [[js,'fitpObservedCategoryKey'],[js,'playerCircuitLinksHtml'],[js,'tournamentSurfaceLabel'],[js,'agendaCircuitBadges'],[worker,'fitpVenue']]){
 const start=file.indexOf('function '+name+'(');
 assert.ok(start>=0);
 vm.runInNewContext(file.slice(start,file.indexOf('\n}',start)+2),ctx);
}
test('Only the Europe profile link disappears in the U18 season',()=>{
 const links=['fitp','tennis-europe','itf'].map(circuit=>({circuit,url:'https://te.tournamentsoftware.com/player-profile/abc'}));
 const data={birthYear:2010,circuitProfiles:links,tournaments:[{circuit:'tennis-europe',matches:[{ranking:3646}]}]};
 const before=JSON.stringify(data);
 const html=year=>ctx.playerCircuitLinksHtml(links,data,year);
 assert.match(html(2026),/Tennis Europe/);
 assert.doesNotMatch(html(2027),/Tennis Europe/);
 assert.match(html(2027),/FITP/);assert.match(html(2027),/ITF/);
 assert.equal(JSON.stringify(data),before);
 assert.match(ctx.playerCircuitLinksHtml(links,{event:'SM18'},2027),/Tennis Europe/);
 assert.match(ctx.playerCircuitLinksHtml(links,{birthYear:2010,birthYearStatus:'conflict'},2027),/Tennis Europe/);
});
test('FITP venue uses published courts including mixed venues',()=>{
 const label=(...types)=>ctx.fitpVenue({Tournaments:types.map(TennisCourtType=>({TennisCourtType}))});
 assert.equal(label('Al coperto'),'INDOOR');
 assert.equal(label('All’aperto'),'OUTDOOR');
 assert.equal(label("Al coperto / All'aperto"),'INDOOR / OUTDOOR');
 assert.equal(label('Al coperto',"All'aperto"),'INDOOR / OUTDOOR');
 assert.equal(label('Al coperto',''),'');
 assert.equal(label(),'');
});
import {parseRules,attachFitpConditions} from '../../cloudflare/app-api/lib/fitp-conditions.mjs';
test('Regulations resolve actual event, sex and doubles rather than personal age',async()=>{
 const row=(left,right)=>left.padEnd(75)+right;
 const rules=parseRules(['su 4 campi al coperto',row(' Gara    Palla    N°Campi','Superficie'),row(' Singolare Femminile   2','Sintetico -'),row(' Under 10','Play-it'),row(' Singolare Maschile Under 14   2','Terra'),row('','rossa'),row(' Singolare Femminile Under 14   2','Sintetico'),row(' Doppio Maschile Under 14   2','Cemento'),'Criterio di selezione'].join('\n'));
 assert.equal(rules.seen,4);
 const bucket={get:async()=>({json:async()=>({TEMP:rules})})};
 const t={circuit:'fitp',competitionId:'temp'};
 const rows=['SF10','SM14','SF14','DM14'].map(event=>({...t,event}));
 await attachFitpConditions(bucket,[t],rows);
 assert.deepEqual(rows.map(x=>x.surface),['SINTETICO','TERRA ROSSA','SINTETICO','CEMENTO']);
 assert.equal(ctx.tournamentSurfaceLabel(t,true,rows[0]),'INDOOR · SINTETICO');
 assert.equal(ctx.tournamentSurfaceLabel(t,true,rows[1]),'INDOOR · TERRA ROSSA');
 assert.equal(ctx.tournamentSurfaceLabel({...t,subscriptionRegistrations:[{category:'Singolare Maschile Under 14'}]}),'INDOOR · TERRA ROSSA');
 assert.match(ctx.agendaCircuitBadges(rows[3],t),/INDOOR · CEMENTO/);
 assert.equal(ctx.tournamentSurfaceLabel({circuit:'fitp',competitionId:'other'}),'');
 assert.equal(ctx.tournamentSurfaceLabel({circuit:'itf',surface:'Clay',environment:'Indoor'}),'Clay · Indoor');
});
test('Wrapped years do not end a rules table and final draws are read',()=>{
 const row=(a,b)=>a.padEnd(75)+b;
 const data=parseRules([row('Gara   Campi','Superficie'),row('Singolare Maschile Under 10 (nati nel','Terra'),row('2016)','rossa'),row('Tabellone Finale Singolare Femminile','Terra'),row('Under 9','rossa'),row('Tabellone Finale Singolare Maschile',''),row('Under 8',''),'10) Note'].join('\n'));
 assert.equal(data.seen,3);assert.equal(data.unread,1);
 assert.equal(data.byEvent.SM10,'TERRA ROSSA');
 assert.equal(data.byEvent.SF9,'TERRA ROSSA');
 assert.equal(data.byEvent.SM8,undefined);
});
