import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import{readFileSync}from'node:fs';
const s=readFileSync(new URL('../../v3.js',import.meta.url),'utf8'),helper=s.slice(s.indexOf('function agendaOopRows('),s.indexOf('function dedupeAgendaMatches('));
function run(rows){const c={circuit:m=>m.circuit,dedupeAgendaMatches:x=>x};vm.createContext(c);vm.runInContext(helper,c);return c.agendaOopRows(rows)}
const a={circuit:'itf',playerId:'p',playerName:'Evan Palumbo',competitionId:'T',date:'2026-12-10',round:'Quarter finals',event:'Boys Singles',opponent:'Diego Somoza',matchId:'draw'},b={...a,source:'itf_oop',matchId:'oop',time:'10:00'};
test('OOP owns Agenda despite distinct draw ID, regardless of ordering; inputs remain intact',()=>{for(const rows of [[a,b],[b,a]]){assert.deepEqual(run(rows),[b]);assert.equal(rows.length,2)}});
for(const [field,value]of [['playerId','other'],['competitionId','other'],['date','2026-12-11'],['opponent','Other Person'],['round','Semi finals'],['drawId','other']])test('distinct '+field+' stays visible',()=>{const x={...a,[field]:value},y=field==='drawId'?{...b,drawId:'original'}:b;assert.equal(run([x,y]).length,2)});
test('manual row and incomplete participant evidence are preserved',()=>{assert.equal(run([{...a,manual:true},b]).length,2);assert.equal(run([{...a,opponent:''},b]).length,2)});
