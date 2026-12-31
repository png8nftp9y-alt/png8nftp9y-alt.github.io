import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const s=readFileSync(new URL('../../v3.js',import.meta.url),'utf8'),c=vm.createContext({});
vm.runInContext(s.slice(s.indexOf('function opponentAgeLabel('),s.indexOf('function opponentEuropeRankingText(')),c);
const label=data=>c.opponentSeasonAge(data,'2026-12-31');
test('Open FITP gives NOR or NOF when age is unknown',()=>{
 assert.equal(label({ageEntries:[{event:'Singolare Maschile Open'}]}),'NOR');
 assert.equal(label({ageEntries:[{subscriptionRegistrations:[{category:'Singolare Femminile Open'}]}]}),'NOF');
 assert.equal(label({profile:{sex:'F'}}),'NOF');
 assert.equal(label({profile:{gender:'M'}}),'NOR');
});
test('ambiguous and mixed events cannot decide sex',()=>{
 for(const event of ['Doppio Misto','SM/SF','Open',''])assert.equal(label({ageEntries:[{event}]}),'');
 assert.equal(label({ageEntries:[{event:'SM'},{event:'SF'}]}),'');
});
test('age takes precedence over fallback labels',()=>{
 const d={profile:{sex:'M'},ageEntries:[{event:'SM14',startDate:'2026-12-19'}]};
 assert.equal(label(d),'U14*');
 assert.equal(label({...d,fitpMetadata:{ageCategory:'U12'}}),'U12');
 assert.equal(label({...d,profile:{sex:'M',birthYear:2016}}),'U10');
});
