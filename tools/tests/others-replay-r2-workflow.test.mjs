import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const workflow=readFileSync(new URL('../../.github/workflows/courtwatch-others-real-snapshot-browser.yml',import.meta.url),'utf8');
test('real snapshot browser passes all private R2 credentials at job scope',()=>{
 const env=workflow.match(/^    env:\n([\s\S]*?)^    steps:/m)?.[1];assert.ok(env);
 for(const key of ['R2_ACCOUNT_ID','R2_BUCKET','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY'])assert.ok(env.includes('      '+key+': ${{ secrets.'+key+' }}'),key+' must be available to the live replay');
});
test('missing R2 configuration fails before browser installation and cannot silently skip the replay',()=>{
 assert.ok(workflow.indexOf('Missing R2 configuration:')<workflow.indexOf('- run: npm install'));
 assert.match(workflow,/      - run: node tools\/replay-others-real-snapshot\.mjs/);
 assert.doesNotMatch(workflow,/continue-on-error:\s*true/);
});
