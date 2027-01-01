import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../../v3.js',import.meta.url),'utf8');
test('personal header shows only foreign nationality and never adds a sex label',()=>{
 const context={nationalityHtml:country=>'flag:'+country,esc:value=>value};vm.createContext(context);
 vm.runInContext(
  source.slice(source.indexOf('function foreignPlayerCountry('),source.indexOf('function playerBirthLabel('))+
  source.slice(source.indexOf('function observedClubText('),source.indexOf('function renderPlayers('))+
  source.slice(source.indexOf('function opponentFitpClubText('),source.indexOf('function opponentAgeLabel(')),context);
 assert.equal(context.personalPlayerAffiliationHtml({membershipCard:'123456',nationality:'ITA',club:'Quanta Club',fitpClubCity:'Milano',fitpClubProvince:'MI',fitpClubRegion:'Lombardia'}),'Quanta Club (Milano, MI, LOMBARDIA)');
 for(const nationality of ['', 'ITA','IT','Italia','Italy'])assert.equal(context.personalNationalityHtml({nationality}),'');
 assert.equal(context.personalNationalityHtml({nationality:'fra'}),'flag:FRA');
 assert.equal(context.personalPlayerAffiliationHtml({nationality:'SUI'}),'flag:SUI');
 assert.equal(context.personalPlayerAffiliationHtml({name:'Pietro Sala',membershipCard:'4537099241',nationality:'ITA',club:'CT Decimomannu'}),'Ct Decimomannu ·flag:SUI');
 assert.equal(context.foreignPlayerCountry({name:'Pietro Sala',membershipCard:'999',nationality:'ITA'}),'');
 assert.ok(source.includes('[esc(playerBirthLabel(p)),personalPlayerAffiliationHtml(p)'));
 const hero=source.split('class="card profileHero"')[1].split('class="card profileTournamentList"')[0];
 assert.ok(!hero.includes('membershipCard'));
 assert.ok(hero.includes('playerRankingSummary(p)'));
 assert.equal(source.includes('</span></div>${personalNationalityHtml(p)}<p>'),false);
});
