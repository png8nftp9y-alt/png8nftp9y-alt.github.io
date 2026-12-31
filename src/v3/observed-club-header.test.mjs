import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {enrichFitpMetadata} from '../../cloudflare/app-api/lib/fitp-player-metadata.mjs';
const source=readFileSync(new URL('../../v3.js',import.meta.url),'utf8');
const c=vm.createContext({esc:String,readableText:String,displayPlayerClub:v=>v,displayDate:String,fullMatchRoundLabel:()=> 'QF',opponentHistoryResultText:m=>m.score,opponentHistoryPersonHtml:p=>p.name});
for(const name of ['observedClubText','opponentFitpClubText','opponentHistoryMatchRowHtml']){
 const i=source.indexOf('function '+name+'(');vm.runInContext(source.slice(i,source.indexOf('\n}',i)+2),c);
}
test('observed FITP club uses the same municipality, province and region as opponent',async()=>{
 const p={membershipCard:'12345678'};
 await enrichFitpMetadata(null,[p],new Map([[p.membershipCard,{club:'Tennis Desio'}]]));
 assert.equal(c.observedClubText(p),'Tennis Desio (MB, LOMBARDIA)');
 assert.equal(c.observedClubText({...p,club:'TC Brianza'}),'TC Brianza (Desio, MB, LOMBARDIA)');
 assert.equal(c.observedClubText({club:'TC Nuovo'}),'TC Nuovo');
});
test('opponent match retains score and round without surface',()=>{
 const html=c.opponentHistoryMatchRowHtml({id:'m',circuit:'fitp',date:'2026-12-27',fitpConditions:{surface:'TERRA / SINTETICO'},surface:'SINTETICO',fitpEnvironment:'INDOOR',score:'6-2 6-1',opponents:[{name:'Test'}]});
 assert.match(html,/QF/);assert.match(html,/6-2 6-1/);assert.doesNotMatch(html,/SINTETICO|INDOOR/);
});
test('observed profile has a circuit caption only when badges are present',()=>{
 const i=source.indexOf('${activeCircuits?'),end=source.indexOf('<p>',i);
 const render=activeCircuits=>vm.runInNewContext('`'+source.slice(i,end)+'`',{activeCircuits});
 assert.equal(render(''),'');assert.match(render('FITP'),/Circuiti in cui è attivo.*FITP/);
});
