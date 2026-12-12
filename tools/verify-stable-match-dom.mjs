import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {stableMatchDomCases} from './lib/stable-match-dom-cases.mjs';
const source=await readFile(new URL('../v3.js',import.meta.url),'utf8');
const helper=source.slice(source.indexOf('// STABLE_MATCH_DOM_START'),source.indexOf('// STABLE_MATCH_DOM_END'));
const bind=source.slice(source.indexOf('function bindParticipantNavigation('),source.indexOf('\nfunction incompleteCompletedScore',source.indexOf('function bindParticipantNavigation(')));
assert.ok(helper.includes('function updateMatchContent'));
assert.match(source,/updateMatchContent\(\$\("profileContent"\),/);
const engine=process.env.COURTWATCH_LAYOUT_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch({headless:true,...(engine===chromium&&process.env.COURTWATCH_TEST_CHROMIUM?{executablePath:process.env.COURTWATCH_TEST_CHROMIUM}:{})});
try {
 const page=await browser.newPage();await page.setContent('<!doctype html><html><body></body></html>');
 const result=await page.evaluate(({helper,bind,cases})=>{
  const counters={preloads:0,opens:0};
  const functions=new Function('document','IntersectionObserver','queueOpponentPreload','openCurrentOpponent','openProfile',helper+'\n'+bind+'\nreturn {update:updateMatchContent,bind:bindParticipantNavigation};')(document,undefined,()=>counters.preloads++,()=>counters.opens++,()=>{});
  return (0,eval)('('+cases+')')(document,functions.update,functions.bind,counters);
 },{helper,bind,cases:stableMatchDomCases.toString()});
 assert.equal(result.length,9);console.log(engine.name()+': '+result.length+' stable match DOM regressions passed');
} finally {await browser.close();}
